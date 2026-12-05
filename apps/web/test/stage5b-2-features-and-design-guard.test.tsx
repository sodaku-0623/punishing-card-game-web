import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import {
  CardInstance,
  GameEvent,
  PublicGameState,
} from '@zhanshuang/shared';
import { OFFICIAL_STARTER_DECKS } from '@zhanshuang/game-rules';
import { GameEngine, MemoryCardDatabase, OFFICIAL_CARDS_DATA } from '@zhanshuang/game-engine';
import { formatCombatLogEvent } from '@/lib/combat-log';
import {
  getAssistActionCostAmount,
  getCardActivatedAbilityOptions,
  getUsableNonTacticsInstants,
  isOpponentBP03080Active,
  validateManualCostSelection,
} from '@/lib/battle-actions';
import {
  buildReplayTimeline,
  projectReplayBoardPerspective,
  resolveVisibleInspectedCard,
  type ReplayDataPayload,
} from '@/lib/replay-engine';
import { useGameStore } from '@/stores/game-store';
import {
  buildCostPaymentSubmitIds,
  CostPaymentModal,
} from '@/components/game/CostPaymentModal';
import { CostZoneModal } from '@/components/game/CostZoneModal';
import {
  buildRuleIssueSummary,
  ReportRuleIssueModal,
} from '@/components/game/ReportRuleIssueModal';
import { LandscapePromptOverlay } from '@/components/game/LandscapePromptOverlay';
import {
  resolveOrbClickDecision,
  SignalOrbQueueView,
} from '@/components/game/SignalOrbQueueView';
import tailwindConfig from '../tailwind.config';

const WEB_ROOT = path.resolve(__dirname, '..');

function collectSourceFiles(dir: string, exts = ['.ts', '.tsx', '.css']): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function makeCard(
  overrides: Partial<CardInstance> & { instanceId: string; cardNumber: string }
): CardInstance {
  return {
    cardId: `c-${overrides.cardNumber.toLowerCase()}`,
    ownerPlayerId: 'p1',
    controllerPlayerId: 'p1',
    zone: 'HAND',
    underneathCardIds: [],
    isFaceUp: true,
    isReady: true,
    turnEnteredZone: 1,
    ...overrides,
  };
}

function makeBaseState(overrides?: Partial<PublicGameState>): PublicGameState {
  return {
    gameId: 'game-5b2-test',
    roomId: 'room-5b2',
    status: 'PLAYING',
    isDraw: false,
    turnNumber: 3,
    activePlayerId: 'p1',
    nonActivePlayerId: 'p2',
    phase: 'MAIN_PHASE',
    priorityPlayerId: 'p1',
    players: {
      p1: {
        playerId: 'p1',
        seatOrder: 0,
        isFirstPlayer: true,
        erosionCount: 2,
        hasMulliganed: true,
        surrendered: false,
        totalCostCount: 4,
        openCostCount: 2,
        availableOpenCostCount: 2,
        exhaustedOpenCostCount: 0,
        hiddenCostCount: 2,
        turnAbilityUsage: {},
        gameAbilityUsage: {},
      },
      p2: {
        playerId: 'p2',
        seatOrder: 1,
        isFirstPlayer: false,
        erosionCount: 1,
        hasMulliganed: true,
        surrendered: false,
        totalCostCount: 3,
        openCostCount: 3,
        availableOpenCostCount: 3,
        exhaustedOpenCostCount: 0,
        hiddenCostCount: 0,
        turnAbilityUsage: {},
        gameAbilityUsage: {},
      },
    },
    battlefields: {
      p1: [0, 1, 2, 3, 4].map((slotIndex) => ({ slotIndex })),
      p2: [0, 1, 2, 3, 4].map((slotIndex) => ({ slotIndex })),
    },
    myHandCards: [],
    opponentHandCount: 5,
    myDeckCount: 35,
    opponentDeckCount: 36,
    publicCards: {},
    ...overrides,
  };
}

describe('Stage 5B-2 前端增值功能、真实回放与设计规范守卫', () => {
  afterEach(() => {
    vi.doUnmock('@/lib/route-id');
    vi.resetModules();
    useGameStore.getState().reset();
    useGameStore.getState().setMyUserId('');
    useGameStore.getState().setManualCostSelection(false);
  });

  describe('1. 设计规范静态守卫与 ESLint 防回潮检查', () => {
    it('apps/web/src/app 与 src/components 中无裸色值、无任意值 Tailwind 类与圆角违规', () => {
      const targetFiles = [
        ...collectSourceFiles(path.join(WEB_ROOT, 'src', 'app')),
        ...collectSourceFiles(path.join(WEB_ROOT, 'src', 'components')),
      ];
      expect(targetFiles.length).toBeGreaterThan(20);

      const violations: string[] = [];
      const hexRe = /#[0-9a-fA-F]{3,8}\b/;
      const rgbRe = /\brgba?\(/;
      const arbitraryRe = /(?:text|shadow|bg|border)-\[[^\]]+\]/;
      const forbiddenRadiusRe = /\brounded-(?:lg|xl|2xl)\b/;

      for (const file of targetFiles) {
        const rel = path.relative(WEB_ROOT, file);
        const lines = fs.readFileSync(file, 'utf8').split('\n');
        lines.forEach((line, idx) => {
          if (
            hexRe.test(line) ||
            rgbRe.test(line) ||
            arbitraryRe.test(line) ||
            forbiddenRadiusRe.test(line)
          ) {
            violations.push(`${rel}:${idx + 1}: ${line.trim()}`);
          }
        });
      }

      expect(violations).toEqual([]);
    });

    it('tailwind.config.ts 定义了扩展工具类与校色后的 orb-* 三色，且 .eslintrc.json 启用了防回潮规则', () => {
      const extend = tailwindConfig.theme?.extend as Record<string, any>;
      expect(extend.spacing['22']).toBe('5.5rem');
      expect(extend.spacing['26']).toBe('6.5rem');
      expect(extend.borderRadius.xs).toBe('0.125rem');
      expect(extend.borderRadius.card).toBe('2px');
      expect(extend.boxShadow.xs).toBeTruthy();

      expect(extend.colors.orb).toEqual({
        red: '#E94F51',
        blue: '#1A8BD2',
        yellow: '#AE7C07',
      });

      const eslintCfg = JSON.parse(
        fs.readFileSync(path.join(WEB_ROOT, '.eslintrc.json'), 'utf8')
      );
      expect(Array.isArray(eslintCfg.overrides)).toBe(true);
      const restrictedRule = eslintCfg.overrides[0]?.rules?.['no-restricted-syntax'];
      expect(Array.isArray(restrictedRule)).toBe(true);
      expect(JSON.stringify(restrictedRule)).toContain('text|shadow|bg|border');
    });
  });

  describe('2. combatLogs 全部 26 种 GameEvent 覆盖与 100 条截断', () => {
    it('formatCombatLogEvent 完整覆盖全部 26 种 GameEvent[' + "'type'" + '] 且 CARD_PLAYED 使用 1-based 卡位', () => {
      const events: GameEvent[] = [
        { type: 'GAME_STARTED', firstPlayerId: 'p1', seed: 12345 },
        { type: 'TURN_STARTED', turnNumber: 2, activePlayerId: 'p1' },
        { type: 'PHASE_CHANGED', fromPhase: 'DRAW_CHARGE_PHASE', toPhase: 'MAIN_PHASE' },
        { type: 'CARDS_DRAWN', playerId: 'p1', count: 2 },
        { type: 'MULLIGAN_COMPLETED', playerId: 'p2', bottomCount: 1, redrawCount: 1 },
        {
          type: 'CARD_MOVED',
          cardInstanceId: 'c1',
          fromZone: 'HAND',
          toZone: 'COST',
          isFaceUp: true,
          isReady: true,
        },
        { type: 'CARDS_SHUFFLED', playerId: 'p1', zone: 'DECK' },
        {
          type: 'COST_PAID',
          playerId: 'p1',
          openCostTappedIds: ['c1'],
          hiddenCostDiscardedIds: ['c2'],
        },
        {
          type: 'CARD_PLAYED',
          playerId: 'p1',
          cardInstanceId: 'ST01-004',
          slotIndex: 0,
          isAscension: false,
        },
        { type: 'CARD_ASCENDED', parentCardId: 'ST01-001', underneathCardIds: ['ST01-004'] },
        { type: 'CARD_EQUIPPED', equipmentCardId: 'BP01-022', roleCardId: 'BP01-014' },
        { type: 'ORBS_ELIMINATED', playerId: 'p1', orbCardIds: ['o1', 'o2', 'o3'], cardDrawnCount: 1 },
        {
          type: 'ATTACK_DECLARED',
          attackerCardId: 'ST01-004',
          targetType: 'PLAYER',
        },
        { type: 'BLOCK_DECLARED', blockerCardId: 'ST02-004', isBlocked: true },
        {
          type: 'ATTACK_CHARGE_PERFORMED',
          attackerCardId: 'ST01-004',
          chargeIndex: 1,
          revealedCardId: 'ST01-012',
          resultDestination: 'SIGNAL_ORB',
        },
        {
          type: 'DAMAGE_CHARGE_PERFORMED',
          defenderPlayerId: 'p2',
          revealedCardId: 'hidden-cost:p2:0',
          placedToCostFaceDown: true,
        },
        {
          type: 'EROSION_INCREASED',
          playerId: 'p2',
          previousValue: 0,
          newValue: 1,
          reason: 'DAMAGE',
        },
        {
          type: 'BATTLE_COMPARED',
          attackerCardId: 'ST01-004',
          attackerPP: 4000,
          defenderCardId: 'ST02-004',
          defenderPP: 3000,
          destroyedDefenderCardId: 'ST02-004',
        },
        { type: 'CARD_DESTROYED', cardInstanceId: 'ST02-004', reason: 'BATTLE' },
        { type: 'DECK_REFRESHED', playerId: 'p2', cardsShuffledCount: 15, newErosionCount: 2 },
        {
          type: 'CHOICE_REQUIRED',
          pendingChoice: {
            id: 'ch-1',
            playerId: 'p1',
            choiceType: 'SELECT_CARDS',
            prompt: '选择 1 张牌',
            options: [],
            effectType: 'TEST',
            minSelections: 1,
            maxSelections: 1,
          },
        },
        {
          type: 'ABILITY_ACTIVATED',
          playerId: 'p1',
          cardInstanceId: 'ST01-001',
          abilityName: '红莲之剑【起】',
          rulesText: '测试',
        },
        { type: 'CHOICE_RESOLVED', playerId: 'p1', pendingChoiceId: 'ch-1', selectedIds: ['x'] },
        { type: 'PLAYER_DISCONNECTED', playerId: 'p2', message: '连接断开' },
        { type: 'PLAYER_RECONNECTED', playerId: 'p2', message: '重新连接' },
        { type: 'GAME_OVER', winnerPlayerId: 'p1', isDraw: false, reason: '侵蚀达到 7 点' },
      ];

      expect(new Set(events.map((e) => e.type)).size).toBe(26);

      const formatted = events.map((evt) =>
        formatCombatLogEvent(evt, { myUserId: 'p1' })
      );
      expect(formatted).toHaveLength(26);
      for (const line of formatted) {
        expect(line.trim().length).toBeGreaterThan(4);
      }

      const cardPlayedLine = formatted[8]!;
      expect(cardPlayedLine).toContain('己方');
      expect(cardPlayedLine).toContain('卡位 1');
      expect(cardPlayedLine).not.toContain('卡位 0');
      expect(formatted[16]!).toContain('对方');
      expect(formatted[16]!).toContain('1/7');

      // useGameStore 最多保留 100 条日志
      const store = useGameStore.getState();
      store.setMyUserId('p1');
      store.updateGameState(makeBaseState());
      const bulk = Array.from({ length: 120 }, (_, i) => ({
        type: 'CARDS_DRAWN' as const,
        playerId: 'p1',
        count: i + 1,
      }));
      store.appendEvents(bulk);
      const logs = useGameStore.getState().combatLogs;
      expect(logs).toHaveLength(100);
      expect(logs[0]).toContain('21 张牌');
      expect(logs[99]).toContain('120 张牌');
    });
  });

  describe('3. costCardInstanceIds 手选费用 UI、costAmount 解析与 BP03-080 校验', () => {
    it('精确解析 ActivatedAbilityOption 与 NonTacticsInstantOption 的 costAmount（动态代价保留 undefined）', () => {
      const bp03002 = makeCard({ instanceId: 'c-bp03002', cardNumber: 'BP03-002', zone: 'HAND' });
      const bp04077 = makeCard({ instanceId: 'c-bp04077', cardNumber: 'BP04-077', zone: 'HAND' });
      const bp04053Gy = makeCard({ instanceId: 'c-bp04053', cardNumber: 'BP04-053', zone: 'GRAVEYARD' });
      const bp03045Cost = makeCard({ instanceId: 'c-bp03045', cardNumber: 'BP03-045', zone: 'COST', isFaceUp: true });
      const bp04077Under = makeCard({ instanceId: 'c-bp04077-u', cardNumber: 'BP04-077', zone: 'BATTLEFIELD' });
      const hostJiulong = makeCard({
        instanceId: 'c-host',
        cardNumber: 'BP04-076',
        zone: 'BATTLEFIELD',
        effectiveTraits: ['九龙商会'],
        underneathCardIds: ['c-bp04077-u'],
      });
      const bp01070Field = makeCard({ instanceId: 'c-bp01070', cardNumber: 'BP01-070', zone: 'BATTLEFIELD' });
      const bp04004Under = makeCard({ instanceId: 'c-bp04004', cardNumber: 'BP04-004', zone: 'BATTLEFIELD' });
      const lunaHost = makeCard({
        instanceId: 'c-luna',
        cardNumber: 'BP04-001',
        zone: 'BATTLEFIELD',
        underneathCardIds: ['c-bp04004'],
      });

      const state = makeBaseState({
        battlefields: {
          p1: [
            { slotIndex: 0, roleCardId: 'c-host' },
            { slotIndex: 1, roleCardId: 'c-bp01070' },
            { slotIndex: 2, roleCardId: 'c-luna' },
            { slotIndex: 3 },
            { slotIndex: 4 },
          ],
          p2: [0, 1, 2, 3, 4].map((slotIndex) => ({ slotIndex })),
        },
        myHandCards: [bp03002, bp04077],
        publicCards: {
          [bp04053Gy.instanceId]: bp04053Gy,
          [bp03045Cost.instanceId]: bp03045Cost,
          [bp04077Under.instanceId]: bp04077Under,
          [hostJiulong.instanceId]: hostJiulong,
          [bp01070Field.instanceId]: bp01070Field,
          [bp04004Under.instanceId]: bp04004Under,
          [lunaHost.instanceId]: lunaHost,
        },
      });

      expect(getCardActivatedAbilityOptions(state, 'p1', bp03002, 'HAND')[0]?.costAmount).toBe(5);
      expect(getCardActivatedAbilityOptions(state, 'p1', bp04077, 'HAND')[0]?.costAmount).toBeUndefined();
      expect(getCardActivatedAbilityOptions(state, 'p1', bp04053Gy, 'GRAVEYARD')[0]?.costAmount).toBe(4);
      expect(getCardActivatedAbilityOptions(state, 'p1', bp03045Cost, 'COST')[0]?.costAmount).toBe(5);
      expect(
        getCardActivatedAbilityOptions(state, 'p1', bp04077Under, 'UNDERNEATH', hostJiulong)[0]?.costAmount
      ).toBe(2);
      expect(getCardActivatedAbilityOptions(state, 'p1', bp01070Field, 'BATTLEFIELD')[0]?.costAmount).toBe(1);

      // 瞬时窗口下非战术【瞬时】费用解析
      const instantState = makeBaseState({
        ...state,
        activePlayerId: 'p2',
        phase: 'COMBAT_FREE_TIMING',
        timingWindow: {
          kind: 'FREE_TIMING',
          priorityPlayerId: 'p1',
          consecutivePasses: 0,
        },
      });
      const instants = getUsableNonTacticsInstants(instantState, 'p1');
      expect(instants.find((i) => i.card.cardNumber === 'BP04-004')?.costAmount).toBe(3);

      // 协战费用解析
      const st06Host = makeCard({ instanceId: 'c-st06', cardNumber: 'ST06-001', zone: 'BATTLEFIELD' });
      const handPartner = makeCard({ instanceId: 'c-ceci', cardNumber: 'ST06-002', zone: 'HAND' });
      expect(getAssistActionCostAmount(state, st06Host, handPartner)).toBe(2);
      expect(getAssistActionCostAmount(state, st06Host, handPartner, ['o1', 'o2'])).toBe(0);
    });

    it('BP03-080 校验暗费优先支付与手选弹窗/费用区弹窗 SSR 渲染完整无障碍属性', () => {
      const bp03080 = makeCard({
        instanceId: 'opp-bp03080',
        cardNumber: 'BP03-080',
        ownerPlayerId: 'p2',
        controllerPlayerId: 'p2',
        zone: 'BATTLEFIELD',
      });
      const stateWithBp03080 = makeBaseState({
        activePlayerId: 'p1',
        battlefields: {
          p1: [0, 1, 2, 3, 4].map((slotIndex) => ({ slotIndex })),
          p2: [{ slotIndex: 0, roleCardId: 'opp-bp03080' }, 1, 2, 3, 4].map((x) =>
            typeof x === 'number' ? { slotIndex: x } : x
          ),
        },
        publicCards: {
          [bp03080.instanceId]: bp03080,
        },
      });

      expect(isOpponentBP03080Active(stateWithBp03080, 'p1')).toBe(true);

      // 若 BP03-080 被失能则不再强制暗费优先
      const disabledState = makeBaseState({
        ...stateWithBp03080,
        publicCards: {
          [bp03080.instanceId]: {
            ...bp03080,
            modifiers: [{ loseAbilities: true, timestamp: 1 }],
          },
        },
      });
      expect(isOpponentBP03080Active(disabledState, 'p1')).toBe(false);

      const open1 = makeCard({ instanceId: 'cost-open-1', cardNumber: 'ST01-004', zone: 'COST', isFaceUp: true, isReady: true });
      const open2 = makeCard({ instanceId: 'cost-open-2', cardNumber: 'ST01-005', zone: 'COST', isFaceUp: true, isReady: true });
      const openExhausted = makeCard({ instanceId: 'cost-open-tapped', cardNumber: 'ST01-006', zone: 'COST', isFaceUp: true, isReady: false });
      const hidden1 = makeCard({ instanceId: 'cost-hid-1', cardNumber: 'ST01-007', zone: 'COST', isFaceUp: false, isReady: true });
      const costCards = [open1, open2, openExhausted, hidden1];

      // 需付 2 费且存在 1 张暗费 + BP03-080 生效：选 2 张明费必须被拦截
      const failOpenOnly = validateManualCostSelection(costCards, 2, ['cost-open-1', 'cost-open-2'], true);
      expect(failOpenOnly.valid).toBe(false);
      expect(failOpenOnly.minHiddenRequired).toBe(1);
      expect(failOpenOnly.reason).toContain('BP03-080');

      // 选 1 暗费 + 1 明费通过校验
      const passMixed = validateManualCostSelection(costCards, 2, ['cost-hid-1', 'cost-open-1'], true);
      expect(passMixed.valid).toBe(true);

      // 不可选择已横置明费
      const failExhausted = validateManualCostSelection(costCards, 2, ['cost-hid-1', 'cost-open-tapped'], true);
      expect(failExhausted.valid).toBe(false);

      // SSR 验证 CostPaymentModal 与 CostZoneModal
      const paymentHtml = renderToString(
        React.createElement(CostPaymentModal, {
          isOpen: true,
          actionSummary: '召唤登场《露西亚·黎明》',
          requiredCost: 2,
          hasOptionalDiscount: true,
          optionalDiscountLabel: '可弃手牌减费',
          costCards,
          initialSelectedIds: ['cost-hid-1'],
          mustPayHiddenFirst: true,
          onConfirm: vi.fn(),
          onAutoPay: vi.fn(),
          onClose: vi.fn(),
        })
      );
      expect(paymentHtml).toContain('role="dialog"');
      expect(paymentHtml).toContain('aria-modal="true"');
      expect(paymentHtml).toContain('BP03-080');
      expect(paymentHtml).toContain('由系统自动支付');
      expect(paymentHtml).toContain('火');
      expect(paymentHtml).toContain('受 BP03-080 约束，将优先消耗所选暗费');
      expect(paymentHtml).not.toContain('保留暗费优先权时请先选明费');

      // BP03-080 + hasOptionalDiscount 提交顺序重排为暗费排前、同组保序
      expect(
        buildCostPaymentSubmitIds(
          ['cost-open-1', 'cost-open-2', 'cost-hid-1'],
          costCards,
          true,
          true
        )
      ).toEqual(['cost-hid-1', 'cost-open-1', 'cost-open-2']);

      // 无 BP03-080 且存在可选减费时保留顺序提示与原始选择顺序
      const discountOnlyHtml = renderToString(
        React.createElement(CostPaymentModal, {
          isOpen: true,
          actionSummary: '使用角色《露西亚》',
          requiredCost: 2,
          hasOptionalDiscount: true,
          costCards,
          initialSelectedIds: ['cost-open-1', 'cost-hid-1'],
          mustPayHiddenFirst: false,
          onConfirm: vi.fn(),
          onAutoPay: vi.fn(),
          onClose: vi.fn(),
        })
      );
      expect(discountOnlyHtml).toContain('保留暗费优先权时请先选明费');
      expect(
        buildCostPaymentSubmitIds(
          ['cost-open-1', 'cost-open-2', 'cost-hid-1'],
          costCards,
          false,
          true
        )
      ).toEqual(['cost-open-1', 'cost-open-2', 'cost-hid-1']);

      // 无 BP03-080 且无可选减费时不出现误导性优先权/截取提示
      const plainHtml = renderToString(
        React.createElement(CostPaymentModal, {
          isOpen: true,
          actionSummary: '普通出牌',
          requiredCost: 2,
          hasOptionalDiscount: false,
          costCards,
          initialSelectedIds: ['cost-open-1', 'cost-open-2'],
          mustPayHiddenFirst: false,
          onConfirm: vi.fn(),
          onAutoPay: vi.fn(),
          onClose: vi.fn(),
        })
      );
      expect(plainHtml).not.toContain('保留暗费优先权时请先选明费');
      expect(plainHtml).not.toContain('受 BP03-080 约束');

      const zoneModalHtml = renderToString(
        React.createElement(CostZoneModal, {
          isOpen: true,
          onClose: vi.fn(),
          cards: costCards,
          availableCount: 2,
          totalCount: 4,
          hiddenCount: 1,
          manualCostSelection: true,
          selectedCostCardIds: ['cost-hid-1'],
          mustPayHiddenFirst: true,
          onToggleManualCostSelection: vi.fn(),
          onToggleSelectCostCard: vi.fn(),
          onClearCostSelection: vi.fn(),
        })
      );
      const normalizedZoneHtml = zoneModalHtml.replace(/<!-- -->/g, '');
      expect(normalizedZoneHtml).toContain('手选费用支付：开启');
      expect(normalizedZoneHtml).toContain('已预选 1 张');
      expect(normalizedZoneHtml).toContain('BP03-080');
    });

    it('自选费用 costCardInstanceIds 传入 GameEngine 时精确扣除指定暗费与明费', () => {
      const deck1 = OFFICIAL_STARTER_DECKS[0]!.cards.flatMap((c) => Array(c.count).fill(c.cardNumber));
      const deck2 = OFFICIAL_STARTER_DECKS[1]!.cards.flatMap((c) => Array(c.count).fill(c.cardNumber));
      const db = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);
      const engine = new GameEngine(
        'g-cost-ui',
        { playerId: 'p1', deckCardNumbers: deck1 },
        { playerId: 'p2', deckCardNumbers: deck2 },
        9901,
        db,
        { skipMulligan: true }
      );
      const state = engine.getState();
      const firstId = state.activePlayerId;
      // 跳过 DRAW_CHARGE_PHASE 进入 MAIN_PHASE
      expect(engine.dispatchAction({ type: 'CHARGE_COST_FROM_HAND', playerId: firstId }).success).toBe(true);
      const curState = engine.getState();
      const playRole = Object.values(curState.cards).find((c) => {
        const def = db.getCard(c.cardNumber);
        return (
          c.controllerPlayerId === firstId &&
          (c.zone === 'HAND' || c.zone === 'DECK') &&
          def?.cardType === 'ROLE' &&
          def.cost === 2
        );
      });
      expect(playRole).toBeDefined();
      const playRoleAttr = db.getCard(playRole!.cardNumber)!.attribute;
      if (playRole!.zone !== 'HAND') {
        expect(
          engine.zoneMgr.moveCard(playRole!.instanceId, 'HAND', { isFaceUp: true })
        ).toBe(true);
      }

      // 确保费用区存在与目标角色同属性的竖直明费（满足 8.6.2.a.1）、另 1 张不选中的明费以及 1 张暗费
      let openCost = Object.values(engine.getState().cards).find(
        (c) =>
          c.controllerPlayerId === firstId &&
          c.zone === 'COST' &&
          c.isFaceUp &&
          c.isReady &&
          db.getCard(c.cardNumber)?.attribute === playRoleAttr
      );
      if (!openCost) {
        const attrSource = Object.values(engine.getState().cards).find(
          (c) =>
            c.controllerPlayerId === firstId &&
            (c.zone === 'DECK' || c.zone === 'HAND') &&
            c.instanceId !== playRole!.instanceId &&
            db.getCard(c.cardNumber)?.attribute === playRoleAttr
        );
        expect(attrSource).toBeDefined();
        expect(
          engine.zoneMgr.moveCard(attrSource!.instanceId, 'COST', {
            isFaceUp: true,
            isReady: true,
          })
        ).toBe(true);
        openCost = engine.getState().cards[attrSource!.instanceId];
      }

      let hiddenCost = Object.values(engine.getState().cards).find(
        (c) => c.controllerPlayerId === firstId && c.zone === 'COST' && !c.isFaceUp
      );
      if (!hiddenCost) {
        const deckSource = Object.values(engine.getState().cards).find(
          (c) =>
            c.controllerPlayerId === firstId &&
            c.zone === 'DECK' &&
            c.instanceId !== playRole!.instanceId &&
            c.instanceId !== openCost!.instanceId
        );
        expect(deckSource).toBeDefined();
        expect(
          engine.zoneMgr.moveCard(deckSource!.instanceId, 'COST', {
            isFaceUp: false,
            isReady: true,
          })
        ).toBe(true);
        hiddenCost = engine.getState().cards[deckSource!.instanceId];
      }

      const untappedOpenCost = Object.values(engine.getState().cards).find(
        (c) =>
          c.controllerPlayerId === firstId &&
          c.zone === 'COST' &&
          c.isFaceUp &&
          c.isReady &&
          c.instanceId !== openCost!.instanceId
      );

      expect(openCost).toBeDefined();
      expect(hiddenCost).toBeDefined();
      expect(untappedOpenCost).toBeDefined();

      const res = engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: firstId,
        cardInstanceId: playRole!.instanceId,
        targetSlotIndex: 0,
        costCardInstanceIds: [openCost!.instanceId, hiddenCost!.instanceId],
      });
      expect(res.success).toBe(true);
      const afterState = engine.getState();
      expect(afterState.cards[playRole!.instanceId]?.zone).toBe('BATTLEFIELD');
      expect(afterState.cards[openCost!.instanceId]?.isReady).toBe(false);
      expect(afterState.cards[hiddenCost!.instanceId]?.zone).toBe('GRAVEYARD');
      expect(afterState.cards[untappedOpenCost!.instanceId]?.isReady).toBe(true);
    });
  });

  describe('4. 报告规则问题、竖屏横屏提示与信号球色弱标记', () => {
    it('buildRuleIssueSummary 与 ReportRuleIssueModal 仅输出脱敏公开信息并隐藏对手暗费占位', () => {
      const hiddenOppCost = makeCard({
        instanceId: 'hidden-cost:p2:0',
        cardNumber: 'HIDDEN_COST',
        ownerPlayerId: 'p2',
        controllerPlayerId: 'p2',
        zone: 'COST',
        isFaceUp: false,
      });
      const state = makeBaseState({
        timingWindow: {
          kind: 'END_PHASE',
          priorityPlayerId: 'p1',
          consecutivePasses: 0,
        },
        currentPendingChoice: {
          id: 'ch-report',
          playerId: 'p1',
          choiceType: 'SELECT_CARDS',
          prompt: '请选择目标',
          options: [],
          effectType: 'DSL_TEST',
          minSelections: 1,
          maxSelections: 1,
        },
      });

      const summary = buildRuleIssueSummary({
        gameState: state,
        category: '时机/优先权异常',
        userNotes: '结束阶段瞬时窗顺序异常',
        inspectedCard: hiddenOppCost,
        combatLogs: Array.from({ length: 25 }, (_, i) => `日志 #${i + 1}`),
      });

      expect(summary).toContain('game-5b2-test');
      expect(summary).toContain('时机/优先权异常');
      expect(summary).toContain('END_PHASE');
      expect(summary).toContain('DSL_TEST');
      expect(summary).toContain('共 20 条');
      expect(summary).not.toContain('日志 #1\n');
      expect(summary).not.toContain('HIDDEN_COST');

      const modalHtml = renderToString(
        React.createElement(ReportRuleIssueModal, {
          isOpen: true,
          onClose: vi.fn(),
          gameState: state,
          inspectedCard: null,
          combatLogs: ['[阶段] 进入结束阶段'],
        })
      );
      expect(modalHtml).toContain('role="dialog"');
      expect(modalHtml).toContain('aria-modal="true"');
      expect(modalHtml).toContain('报告规则问题');
      expect(modalHtml).toContain('复制诊断信息');
    });

    it('LandscapePromptOverlay 与 SignalOrbQueueView 色弱标记 SSR 渲染正常', () => {
      const overlayHtml = renderToString(React.createElement(LandscapePromptOverlay));
      expect(overlayHtml).toContain('role="status"');
      expect(overlayHtml).toContain('aria-label="横屏游玩建议"');
      expect(overlayHtml).toContain('继续竖屏查看');
      expect(overlayHtml).toContain('667×375');
      expect(overlayHtml).toContain('portrait:flex');

      const orbs: CardInstance[] = [
        makeCard({ instanceId: 'orb-r', cardNumber: 'ST01-012', zone: 'SIGNAL_ORB' }),
        makeCard({ instanceId: 'orb-b', cardNumber: 'ST01-013', zone: 'SIGNAL_ORB' }),
        makeCard({ instanceId: 'orb-y', cardNumber: 'ST01-014', zone: 'SIGNAL_ORB' }),
      ];
      const orbHtml = renderToString(
        React.createElement(SignalOrbQueueView, {
          orbs,
          selectedOrbIds: [],
          compact: true,
        })
      );
      expect(orbHtml).toContain('aria-label="红球 1 个"');
      expect(orbHtml).toContain('aria-label="蓝球 1 个"');
      expect(orbHtml).toContain('aria-label="黄球 1 个"');
      expect(orbHtml).toContain('>R<');
      expect(orbHtml).toContain('>B<');
      expect(orbHtml).toContain('>Y<');

      // 只读回放场景（无 onToggleSelectOrb、有 onInspectCard）正面己方信号球可点击检视，背面不可点
      const hiddenOrb = makeCard({
        instanceId: 'orb-hidden',
        cardNumber: 'HIDDEN_ORB',
        zone: 'SIGNAL_ORB',
        isFaceUp: false,
      });
      expect(
        resolveOrbClickDecision(
          { instanceId: 'orb-r', isEliminatable: true, isFaceUp: true },
          orbs[0],
          { isOpponent: false, canToggleSelect: false }
        )
      ).toEqual({ kind: 'INSPECT', card: orbs[0] });
      expect(
        resolveOrbClickDecision(
          { instanceId: 'orb-hidden', isEliminatable: false, isFaceUp: false },
          hiddenOrb,
          { isOpponent: false, canToggleSelect: false }
        )
      ).toEqual({ kind: 'NONE' });
      expect(
        resolveOrbClickDecision(
          { instanceId: 'orb-r', isEliminatable: true, isFaceUp: true },
          orbs[0],
          { isOpponent: false, canToggleSelect: true }
        )
      ).toEqual({ kind: 'TOGGLE_SELECT', orbId: 'orb-r' });

      const replayOrbHtml = renderToString(
        React.createElement(SignalOrbQueueView, {
          orbs: [orbs[0]!, hiddenOrb],
          selectedOrbIds: [],
          isOpponent: false,
          compact: true,
          onInspectCard: vi.fn(),
        })
      );
      const buttonTags = replayOrbHtml.match(/<button\b[^>]*>/g) ?? [];
      const firstOrbButtonTag = buttonTags.find((tag) => tag.includes('title="第 1 球:'));
      const secondOrbButtonTag = buttonTags.find((tag) =>
        tag.includes('title="第 2 位: 背面信号球（不可消除）"')
      );
      const stripQuotedAttrValues = (tag: string) =>
        tag.replace(/([a-zA-Z0-9:-]+)="[^"]*"/g, '$1');
      expect(firstOrbButtonTag).toBeDefined();
      expect(stripQuotedAttrValues(firstOrbButtonTag!)).not.toMatch(/\sdisabled(?=\s|>)/);
      expect(secondOrbButtonTag).toBeDefined();
      expect(stripQuotedAttrValues(secondOrbButtonTag!)).toMatch(/\sdisabled(?=\s|>)/);
      expect(secondOrbButtonTag).toMatch(/\sdisabled=""(?=\s|>)/);
    });
  });

  describe('5. 真实 GameEngine 确定性回放引擎与 ReplayClient SSR', () => {
    it('buildReplayTimeline 根据种子+双方卡组+行动真实重建每步快照，并按视角脱敏', async () => {
      const p1Deck = OFFICIAL_STARTER_DECKS[0]!.cards.flatMap((c) => Array(c.count).fill(c.cardNumber));
      const p2Deck = OFFICIAL_STARTER_DECKS[1]!.cards.flatMap((c) => Array(c.count).fill(c.cardNumber));
      const db = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);
      const seed = 778899;
      const engine = new GameEngine(
        'game-replay-real',
        { playerId: 'cmd_alpha', deckCardNumbers: p1Deck },
        { playerId: 'cmd_beta', deckCardNumbers: p2Deck },
        seed,
        db,
        { skipMulligan: false }
      );

      const actions: ReplayDataPayload['actions'] = [];
      const firstActions = [
        { type: 'RESOLVE_MULLIGAN' as const, playerId: 'cmd_alpha', cardInstanceIdsToBottom: [] },
        { type: 'RESOLVE_MULLIGAN' as const, playerId: 'cmd_beta', cardInstanceIdsToBottom: [] },
      ];
      firstActions.forEach((act, idx) => {
        const res = engine.dispatchAction(act);
        expect(res.success).toBe(true);
        actions.push({
          seq: idx + 1,
          playerId: act.playerId,
          actionType: act.type,
          payload: act,
          timestamp: new Date().toISOString(),
        });
      });

      const activeId = engine.getState().activePlayerId;
      const chargeAct = { type: 'CHARGE_COST_FROM_HAND' as const, playerId: activeId };
      expect(engine.dispatchAction(chargeAct).success).toBe(true);
      actions.push({
        seq: 3,
        playerId: activeId,
        actionType: chargeAct.type,
        payload: chargeAct,
        timestamp: new Date().toISOString(),
      });

      const replayPayload: ReplayDataPayload = {
        game: {
          id: 'game-replay-real',
          roomId: 'room-replay',
          rngSeed: String(seed),
          winnerUserId: 'cmd_alpha',
          isDraw: false,
          finishReason: '测试完成',
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
        },
        players: [
          { userId: 'cmd_alpha', deckId: 'custom-a', seatOrder: 0, deckCardNumbers: p1Deck },
          { userId: 'cmd_beta', deckId: 'custom-b', seatOrder: 1, deckCardNumbers: p2Deck },
        ],
        actions,
        events: [],
      };

      const timeline = await buildReplayTimeline(replayPayload);
      expect(timeline.mode).toBe('ENGINE_SIMULATED');
      expect(timeline.steps).toHaveLength(actions.length + 1);

      const finalStep = timeline.steps[timeline.steps.length - 1]!;
      expect(finalStep.rawState.phase).toBe('MAIN_PHASE');

      // P0 视角下对手手牌必须被隐藏脱敏，而上帝视角双方手牌可见
      const p0View = projectReplayBoardPerspective(
        finalStep.rawState,
        'P0',
        timeline.p1Id,
        timeline.p2Id,
        timeline.sanitizeStateForPlayer
      );
      expect(p0View.bottomSide.isHandVisible).toBe(true);
      expect(p0View.topSide.isHandVisible).toBe(false);
      expect(p0View.topSide.handCards).toEqual([]);

      const godView = projectReplayBoardPerspective(
        finalStep.rawState,
        'GOD',
        timeline.p1Id,
        timeline.p2Id,
        timeline.sanitizeStateForPlayer
      );
      expect(godView.bottomSide.isHandVisible).toBe(true);
      expect(godView.topSide.isHandVisible).toBe(true);
      expect(godView.topSide.handCards.length).toBeGreaterThan(0);

      // POV 跨视角检视防护：在 GOD 下选中 P2 手牌后，切换至 P0 视角绝不能残留泄露 P2 隐藏手牌
      const p2SecretHand = godView.topSide.handCards[0]!;
      expect(resolveVisibleInspectedCard(p2SecretHand, godView, 'GOD')?.instanceId).toBe(
        p2SecretHand.instanceId
      );
      expect(resolveVisibleInspectedCard(p2SecretHand, p0View, 'P0')).toBeNull();
      // P1 己方手牌在 P0 视角仍可正常检视
      const p1HandCard = p0View.bottomSide.handCards[0]!;
      expect(resolveVisibleInspectedCard(p1HandCard, p0View, 'P0')?.instanceId).toBe(
        p1HandCard.instanceId
      );

      // 缺少 deckCardNumbers 的旧自定义卡组回退为真实事件时间线，绝不伪造棋盘
      const legacyPayload: ReplayDataPayload = {
        ...replayPayload,
        players: [
          { userId: 'cmd_alpha', deckId: 'legacy-custom-1', seatOrder: 0 },
          { userId: 'cmd_beta', deckId: 'legacy-custom-2', seatOrder: 1 },
        ],
      };
      const fallback = await buildReplayTimeline(legacyPayload);
      expect(fallback.mode).toBe('EVENT_LOG_ONLY');
      expect(fallback.fallbackReason).toContain('deckCardNumbers');
    });

    it('ReplayClient SSR 正常渲染且完全不含假沙盘占位文本', async () => {
      vi.resetModules();
      vi.doMock('next/navigation', () => ({
        usePathname: () => '/replay/game-replay-ssr',
        useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
        useSearchParams: () => new URLSearchParams(),
      }));
      vi.doMock('@/lib/auth-context', () => ({
        useAuth: () => ({
          user: null,
          token: null,
          isLoading: false,
          isAdmin: false,
          isLoggedIn: false,
          socketEpoch: 0,
          login: vi.fn(),
          register: vi.fn(),
          logout: vi.fn(),
          updateNickname: vi.fn(),
          authFetch: vi.fn(),
        }),
      }));
      vi.doMock('@/lib/route-id', () => ({
        useRouteId: () => 'game-replay-ssr',
      }));
      const replaySrc = fs.readFileSync(
        path.join(WEB_ROOT, 'src', 'app', 'replay', '[id]', 'ReplayClient.tsx'),
        'utf8'
      );
      expect(replaySrc).not.toContain('simulatedEvents');
      expect(replaySrc).not.toContain("'alice'");
      expect(replaySrc).not.toContain("'bob'");
      expect(replaySrc).not.toContain('/ 10');
      expect(replaySrc).toContain('resolveVisibleInspectedCard');
      expect(replaySrc).toContain('setInspectedCard(null)');

      const { default: GameReplayPage } = await import('@/app/replay/[id]/ReplayClient');
      const html = renderToString(React.createElement(GameReplayPage)).replace(/<!-- -->/g, '');
      expect(html).toContain('正在加载真实引擎回放推演');
    });
  });
});
