import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import {
  BattlefieldSlot,
  CardInstance,
  GameState,
  PlayerState,
  PublicGameState,
} from '@zhanshuang/shared';
import { GameEngine, MemoryCardDatabase, OFFICIAL_CARDS_DATA } from '@zhanshuang/game-engine';
import { OFFICIAL_STARTER_DECKS } from '@zhanshuang/game-rules';
import {
  resolveFrontlinePrompt,
  resolvePrimaryAction,
  resolveSlotDropHint,
} from '@/lib/action-prompt';
import { getHandCardPlayabilityDetail } from '@/lib/battle-actions';
import { parseCombatLogLine } from '@/lib/combat-log';
import { getTimingStatus } from '@/lib/timing';
import {
  buildReplayTimeline,
  projectReplayBoardPerspective,
  type ReplayDataPayload,
  type ReplayStepEntry,
} from '@/lib/replay-engine';
import {
  computeReplayDiff,
  extractReplayKeyMoments,
  formatReplayActionHeadline,
  groupReplayTurns,
} from '@/lib/replay-analysis';
import { CardRulesText } from '@/components/game/CardRulesText';
import { PrimaryActionAnchor } from '@/components/game/PrimaryActionAnchor';
import { CombatLogPanel } from '@/components/game/CombatLogPanel';
import { TacticalHudSidebar } from '@/components/game/TacticalHudSidebar';
import { ReplayTopBar } from '@/components/replay/ReplayTopBar';
import { ReplayStepSpotlight } from '@/components/replay/ReplayStepSpotlight';
import { ReplayArenaBoard } from '@/components/replay/ReplayArenaBoard';
import { ReplayTransportBar } from '@/components/replay/ReplayTransportBar';
import { ReplayAnalysisDock } from '@/components/replay/ReplayAnalysisDock';
import { ReplayEventLogWorkspace } from '@/components/replay/ReplayEventLogWorkspace';

const WEB_ROOT = path.resolve(__dirname, '..');

function makeCard(
  overrides: Partial<CardInstance> & { instanceId: string; cardNumber: string }
): CardInstance {
  return {
    cardId: overrides.cardNumber,
    ownerPlayerId: 'p1',
    controllerPlayerId: 'p1',
    zone: 'BATTLEFIELD',
    underneathCardIds: [],
    isFaceUp: true,
    isReady: true,
    turnEnteredZone: 1,
    ...overrides,
  };
}

function emptySlots(): BattlefieldSlot[] {
  return [0, 1, 2, 3, 4].map((slotIndex) => ({ slotIndex }));
}

function makePlayerState(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    playerId: 'p1',
    seatOrder: 0,
    isFirstPlayer: true,
    erosionCount: 0,
    hasMulliganed: true,
    surrendered: false,
    openCostCount: 4,
    availableOpenCostCount: 4,
    exhaustedOpenCostCount: 0,
    totalCostCount: 4,
    hiddenCostCount: 0,
    turnAbilityUsage: {},
    gameAbilityUsage: {},
    turnCardPlayedCountByName: {},
    ...overrides,
  };
}

function makePublicGameState(overrides: Partial<PublicGameState> = {}): PublicGameState {
  return {
    gameId: 'game-ux-test',
    roomId: 'room-ux-test',
    status: 'PLAYING',
    isDraw: false,
    turnNumber: 2,
    activePlayerId: 'p1',
    nonActivePlayerId: 'p2',
    phase: 'MAIN_PHASE',
    priorityPlayerId: 'p1',
    players: {
      p1: makePlayerState({ playerId: 'p1', seatOrder: 0, isFirstPlayer: true }),
      p2: makePlayerState({ playerId: 'p2', seatOrder: 1, isFirstPlayer: false }),
    },
    battlefields: {
      p1: emptySlots(),
      p2: emptySlots(),
    },
    myHandCards: [],
    opponentHandCount: 4,
    myDeckCount: 35,
    opponentDeckCount: 36,
    publicCards: {},
    ...overrides,
  };
}

describe('前端 2.0 交互逻辑、日志解析与回放分析', () => {
  it('resolvePrimaryAction / resolveFrontlinePrompt / resolveSlotDropHint 准确推导主按钮、前沿与卡位提示', () => {
    const p1CostOpen = makeCard({ instanceId: 'c1', cardNumber: 'ST01-001', zone: 'COST' });
    const handRole = makeCard({ instanceId: 'h-role', cardNumber: 'ST01-001', zone: 'HAND' });
    const handTactics = makeCard({ instanceId: 'h-tac', cardNumber: 'ST01-011', zone: 'HAND' });
    const oppRole = makeCard({
      instanceId: 'opp-r',
      cardNumber: 'ST02-001',
      ownerPlayerId: 'p2',
      controllerPlayerId: 'p2',
      zone: 'BATTLEFIELD',
      slotIndex: 0,
      isReady: false,
    });
    const myAttacker = makeCard({
      instanceId: 'my-r',
      cardNumber: 'ST01-001',
      zone: 'BATTLEFIELD',
      slotIndex: 1,
      turnEnteredZone: 1,
    });

    const chargeState = makePublicGameState({ phase: 'DRAW_CHARGE_PHASE', myHandCards: [handRole] });
    const skipChargeSpec = resolvePrimaryAction(chargeState, 'p1', getTimingStatus(chargeState, 'p1'), false);
    expect(skipChargeSpec.kind).toBe('SKIP_CHARGE');
    expect(skipChargeSpec.disabled).toBe(false);
    expect(skipChargeSpec.hotkey).toBe('Space');

    const pendingSpec = resolvePrimaryAction(chargeState, 'p1', null, true);
    expect(pendingSpec.kind).toBe('OPEN_CHOICE');
    expect(pendingSpec.tone).toBe('gold');

    const oppTurnState = makePublicGameState({ activePlayerId: 'p2', priorityPlayerId: 'p2' });
    const waitingSpec = resolvePrimaryAction(oppTurnState, 'p1', getTimingStatus(oppTurnState, 'p1'), false);
    expect(waitingSpec.kind).toBe('WAITING');
    expect(waitingSpec.disabled).toBe(true);

    const mainState = makePublicGameState({
      turnNumber: 3,
      phase: 'MAIN_PHASE',
      players: {
        p1: makePlayerState({
          playerId: 'p1',
          openCostCount: 6,
          availableOpenCostCount: 6,
          totalCostCount: 6,
        }),
        p2: makePlayerState({ playerId: 'p2', seatOrder: 1, isFirstPlayer: false }),
      },
      myHandCards: [handRole, handTactics],
      publicCards: { c1: p1CostOpen, 'opp-r': oppRole, 'my-r': myAttacker },
      battlefields: {
        p1: [{ slotIndex: 0 }, { slotIndex: 1, roleCardId: 'my-r' }, { slotIndex: 2 }, { slotIndex: 3 }, { slotIndex: 4 }],
        p2: [{ slotIndex: 0, roleCardId: 'opp-r' }, { slotIndex: 1 }, { slotIndex: 2 }, { slotIndex: 3 }, { slotIndex: 4 }],
      },
    });

    const centerDropPrompt = resolveFrontlinePrompt(mainState, 'p1', {
      activeDragIntent: { kind: 'HAND_CARD', cardId: 'h-tac' },
      timing: getTimingStatus(mainState, 'p1'),
    });
    expect(centerDropPrompt.canCenterDropTactics).toBe(true);
    expect(centerDropPrompt.headline).toContain('《');

    const emptySlotHint = resolveSlotDropHint(mainState, 'p1', 0, false, {
      kind: 'HAND_CARD',
      cardId: 'h-role',
    });
    expect(emptySlotHint.kind).toBe('PLAY_ROLE');
    expect(emptySlotHint.tone).toBe('teal');

    const attackSlotHint = resolveSlotDropHint(mainState, 'p1', 0, true, {
      kind: 'ATTACKER',
      cardId: 'my-r',
    });
    expect(attackSlotHint.kind).toBe('ATTACK');
    expect(attackSlotHint.tone).toBe('crimson');
  });

  it('getHandCardPlayabilityDetail 准确判定费用不足/无空位等禁用原因，parseCombatLogLine 分类日志', () => {
    const lowCostState = makePublicGameState({
      phase: 'MAIN_PHASE',
      players: {
        p1: makePlayerState({
          playerId: 'p1',
          openCostCount: 0,
          availableOpenCostCount: 0,
          totalCostCount: 0,
        }),
        p2: makePlayerState({ playerId: 'p2' }),
      },
    });
    const roleCard = makeCard({ instanceId: 'h-r1', cardNumber: 'ST01-001', zone: 'HAND' });
    const detail = getHandCardPlayabilityDetail(lowCostState, 'p1', roleCard);
    expect(detail.canPlayNormal).toBe(false);
    expect(detail.normalReason).toContain('缺少同属性明费');

    const combatLog = parseCombatLogLine('[攻击] 《露西亚·红莲》 宣告对 对方玩家 发动进攻');
    expect(combatLog.category).toBe('COMBAT');
    expect(combatLog.tag).toBe('攻击');

    const orbLog = parseCombatLogLine('[信号球] 己方 消除了 3 张信号球，抽 1 张牌');
    expect(orbLog.category).toBe('ORB');
    expect(orbLog.isSelf).toBe(true);
  });

  it('replay-analysis 与 processingCards 在真实引擎回放帧上提取关键转折、回合总结与增量差异', async () => {
    const p1Deck = OFFICIAL_STARTER_DECKS[0]!.cards.flatMap((c) => Array(c.count).fill(c.cardNumber));
    const p2Deck = OFFICIAL_STARTER_DECKS[1]!.cards.flatMap((c) => Array(c.count).fill(c.cardNumber));
    const db = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);
    const seed = 135791;
    const engine = new GameEngine(
      'game-replay-analysis',
      { playerId: 'p1_user', deckCardNumbers: p1Deck },
      { playerId: 'p2_user', deckCardNumbers: p2Deck },
      seed,
      db,
      { skipMulligan: false }
    );

    const actions: ReplayDataPayload['actions'] = [];
    [
      { type: 'RESOLVE_MULLIGAN' as const, playerId: 'p1_user', cardInstanceIdsToBottom: [] },
      { type: 'RESOLVE_MULLIGAN' as const, playerId: 'p2_user', cardInstanceIdsToBottom: [] },
    ].forEach((act, idx) => {
      expect(engine.dispatchAction(act).success).toBe(true);
      actions.push({
        seq: idx + 1,
        playerId: act.playerId,
        actionType: act.type,
        payload: act,
        timestamp: new Date().toISOString(),
      });
    });

    const activeId = engine.getState().activePlayerId;
    const activeHandCard = Object.values(engine.getState().cards).find(
      (c) => c.controllerPlayerId === activeId && c.zone === 'HAND'
    );
    expect(activeHandCard).toBeDefined();
    const chargeAct = {
      type: 'CHARGE_COST_FROM_HAND' as const,
      playerId: activeId,
      cardInstanceId: activeHandCard!.instanceId,
    };
    expect(engine.dispatchAction(chargeAct).success).toBe(true);
    actions.push({
      seq: 3,
      playerId: activeId,
      actionType: chargeAct.type,
      payload: chargeAct,
      timestamp: new Date().toISOString(),
    });

    const timeline = await buildReplayTimeline({
      game: {
        id: 'game-replay-analysis',
        roomId: 'room-qa',
        rngSeed: String(seed),
        winnerUserId: 'p1_user',
        isDraw: false,
        finishReason: '分析测试',
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      },
      players: [
        { userId: 'p1_user', deckId: 'st01', seatOrder: 0, deckCardNumbers: p1Deck },
        { userId: 'p2_user', deckId: 'st02', seatOrder: 1, deckCardNumbers: p2Deck },
      ],
      actions,
      events: [],
    });

    expect(timeline.mode).toBe('ENGINE_SIMULATED');
    const turns = groupReplayTurns(timeline.steps);
    expect(turns.length).toBeGreaterThanOrEqual(1);
    const diff = computeReplayDiff(timeline.steps[2], timeline.steps[3]);
    expect(Object.values(diff.costCountDeltas)).toContain(1);
    expect(formatReplayActionHeadline(timeline.steps[3]!)).toContain('填充明费');

    // 验证 projectReplayBoardPerspective 包含 processingCards（含浮空卡/处理区卡）
    const lastState = timeline.steps[timeline.steps.length - 1]!.rawState as GameState;
    const firstCard = Object.values(lastState.cards).find((c) => c.controllerPlayerId === 'p1_user');
    if (firstCard) {
      firstCard.zone = 'PROCESSING';
      firstCard.isAirborne = true;
    }
    const board = projectReplayBoardPerspective(lastState, 'GOD', timeline.p1Id, timeline.p2Id);
    expect(Array.isArray(board.bottomSide.processingCards)).toBe(true);
    if (firstCard) {
      expect(board.bottomSide.processingCards.some((c) => c.instanceId === firstCard.instanceId)).toBe(true);
    }

    // 验证关键节点识别（侵蚀、三消、终局）
    const syntheticStep: ReplayStepEntry = {
      ...timeline.steps[3]!,
      step: 4,
      events: [
        {
          type: 'EROSION_INCREASED',
          playerId: 'p2_user',
          previousValue: 0,
          newValue: 2,
          reason: 'DAMAGE',
        },
      ],
    };
    const moments = extractReplayKeyMoments([...timeline.steps, syntheticStep], {
      p1_user: 'CommanderA',
      p2_user: 'CommanderB',
    });
    expect(moments.some((m) => m.kind === 'EROSION' && m.label.includes('CommanderB'))).toBe(true);
  });

  it('新增对局 HUD 与回放工作室子组件完成 SSR 渲染且无异常', async () => {
    const card = makeCard({ instanceId: 'ssr-c1', cardNumber: 'ST01-001', zone: 'BATTLEFIELD' });
    const state = makePublicGameState({
      publicCards: { 'ssr-c1': card },
      battlefields: {
        p1: [{ slotIndex: 0, roleCardId: 'ssr-c1' }, { slotIndex: 1 }, { slotIndex: 2 }, { slotIndex: 3 }, { slotIndex: 4 }],
        p2: emptySlots(),
      },
    });

    const rulesHtml = renderToString(<CardRulesText text={'【出】抽 1 张牌。\n【永】PP+1000。'} />);
    expect(rulesHtml).toContain('【出】');
    expect(rulesHtml).toContain('【永】');

    const anchorHtml = renderToString(
      <PrimaryActionAnchor
        spec={{
          kind: 'SKIP_CHARGE',
          label: '跳过充能填充',
          subLabel: '进入主要阶段',
          hotkey: 'Space',
          tone: 'gold',
          disabled: false,
        }}
        onAction={() => {}}
      />
    );
    expect(anchorHtml).toContain('跳过充能填充');
    expect(anchorHtml).toContain('Space');

    const logHtml = renderToString(
      <CombatLogPanel
        combatLogs={[
          '[出牌] 己方 使用了 《露西亚·红莲》至卡位 1',
          '[信号球] 己方 消除了 3 张信号球，抽 1 张牌',
        ]}
      />
    );
    expect(logHtml).toContain('战局事件流');
    expect(logHtml).toContain('露西亚·红莲');

    const hudHtml = renderToString(
      <TacticalHudSidebar
        isOpen={true}
        turnNumber={2}
        phase="MAIN_PHASE"
        isMyTurn={true}
        timing={getTimingStatus(state, 'p1')}
        inspectedCard={card}
        publicCards={state.publicCards}
        combatLogs={['[回合] 第 2 回合开始']}
        manualCostSelection={false}
        onClose={() => {}}
        onOpenDetailModal={() => {}}
        onPassTiming={() => {}}
        onToggleManualCostSelection={() => {}}
        onOpenReportIssueModal={() => {}}
      />
    );
    expect(hudHtml).toContain('COMMAND HUD');
    expect(hudHtml).toContain('卡牌详情');

    const topBarHtml = renderToString(
      <ReplayTopBar
        gameId="game-ssr-01"
        rngSeed="12345"
        isSimulated={true}
        pov="GOD"
        onChangePov={() => {}}
      />
    );
    expect(topBarHtml).toContain('战术回放工作室');

    const sideA = {
      playerId: 'p1',
      seatOrder: 0,
      playerState: makePlayerState({ playerId: 'p1' }),
      slots: state.battlefields.p1,
      handCards: [],
      handCount: 3,
      isHandVisible: true,
      deckCount: 32,
      costCards: [],
      orbCards: [],
      graveyardCards: [],
      processingCards: [card],
    };
    const sideB = {
      ...sideA,
      playerId: 'p2',
      seatOrder: 1,
      playerState: makePlayerState({ playerId: 'p2' }),
      slots: emptySlots(),
      processingCards: [],
    };
    const stepStub: ReplayStepEntry = {
      step: 0,
      action: null,
      events: [],
      rawState: {
        ...state,
        cards: { 'ssr-c1': card },
      } as unknown as GameState,
    };

    const spotlightHtml = renderToString(
      <ReplayStepSpotlight
        prevStep={null}
        currStep={stepStub}
        stepEventsSummary={['[开局] 对局开始']}
        playerNamesMap={{ p1: 'P1', p2: 'P2' }}
      />
    );
    expect(spotlightHtml).toContain('开局初始桌面状态');

    const arenaBoardHtml = renderToString(
      <ReplayArenaBoard
        boardPerspective={{
          pov: 'GOD',
          topSide: sideB,
          bottomSide: sideA,
          publicState: state,
        }}
        simState={state}
        pov="GOD"
        prevStep={null}
        currStep={stepStub}
        stepEventsSummary={[]}
        playerNamesMap={{ p1: 'P1', p2: 'P2' }}
        onSelectCard={() => {}}
      />
    );
    expect(arenaBoardHtml).toContain('处理区/浮空');

    const transportHtml = renderToString(
      <ReplayTransportBar
        currentStep={0}
        totalSteps={3}
        isPlaying={false}
        playSpeed={1}
        keyMoments={[{ kind: 'COMBAT', stepIndex: 1, turnNumber: 2, label: '交战', tone: 'crimson' }]}
        canTurnPrev={false}
        canTurnNext={true}
        onSeekStep={() => {}}
        onReset={() => {}}
        onStepBack={() => {}}
        onStepForward={() => {}}
        onTurnPrev={() => {}}
        onTurnNext={() => {}}
        onTogglePlay={() => {}}
        onSetSpeed={() => {}}
      />
    );
    expect(transportHtml).toContain('STEP');

    const dockHtml = renderToString(
      <ReplayAnalysisDock
        isSimulated={true}
        inspectedCard={card}
        publicCards={state.publicCards}
        steps={[stepStub]}
        events={[]}
        keyMoments={[]}
        turnSummaries={[]}
        currentStep={0}
        playerNamesMap={{ p1: 'P1', p2: 'P2' }}
        cardNameLookup={() => '露西亚·红莲'}
        onSelectStep={() => {}}
      />
    );
    expect(dockHtml).toContain('关键节奏');

    const logWorkspaceHtml = renderToString(
      <ReplayEventLogWorkspace
        isSimulated={true}
        steps={[stepStub]}
        events={[]}
        currentStep={0}
        playerNamesMap={{ p1: 'P1', p2: 'P2' }}
        cardNameLookup={() => '露西亚·红莲'}
        onSelectStep={() => {}}
      />
    );
    expect(logWorkspaceHtml).toContain('REPLAY TIMELINE');

    vi.resetModules();
    vi.doMock('next/navigation', () => ({
      usePathname: () => '/history',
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
    const { default: HistoryPage } = await import('@/app/history/page');
    const historyHtml = renderToString(<HistoryPage />).replace(/<!-- -->/g, '');
    expect(historyHtml).toContain('对局历史与回放归档');
    expect(historyHtml).not.toContain('alice');
    expect(historyHtml).not.toContain('bob');
  });

  it('静态设计守卫：全部新增对局 HUD 与回放组件符合 2.0 Design Tokens', () => {
    const files = [
      'src/lib/action-prompt.ts',
      'src/lib/replay-analysis.ts',
      'src/hooks/useReplayHotkeys.ts',
      'src/components/game/CardRulesText.tsx',
      'src/components/game/PrimaryActionAnchor.tsx',
      'src/components/game/CombatLogPanel.tsx',
      'src/components/game/TacticalHudSidebar.tsx',
      'src/components/replay/ReplayTopBar.tsx',
      'src/components/replay/ReplayStepSpotlight.tsx',
      'src/components/replay/ReplayArenaBoard.tsx',
      'src/components/replay/ReplayTransportBar.tsx',
      'src/components/replay/ReplayAnalysisDock.tsx',
      'src/components/replay/ReplayEventLogWorkspace.tsx',
      'src/app/history/page.tsx',
      'src/app/replay/[id]/ReplayClient.tsx',
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(WEB_ROOT, rel), 'utf8');
      expect(content, `${rel} 不得含裸 hex`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(content, `${rel} 不得含 rgb/rgba`).not.toMatch(/\brgba?\(/);
      expect(content, `${rel} 不得含 arbitrary 类`).not.toMatch(/(?:text|shadow|bg|border)-\[[^\]]+\]/);
      expect(content, `${rel} 不得含 rounded-lg/xl/2xl/md`).not.toMatch(/rounded-(?:md|lg|xl|2xl)/);
    }
  });
});
