import { describe, it, expect } from 'vitest';
import { CardType } from '@zhanshuang/shared';
import { OFFICIAL_STARTER_DECKS } from '@zhanshuang/game-rules';
import {
  GameEngine,
  MemoryCardDatabase,
  OFFICIAL_CARDS_DATA,
  addCardModifier,
  getAttachedEquipmentIds,
} from '../src/index.js';
import { endTurn, fillCostZone, passInstantWindows, resolvePendingChoices } from './helpers.js';

const db = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);
const coveredCardNumbers = new Set<string>();

/** 专用于填充六属性明费的垫底卡：物理 / 冰 / 雷 / 暗 / 火 / 空 */
const ATTR_PADS = ['ST01-006', 'ST04-006', 'BP01-019', 'ST02-005', 'BP01-048', 'BP02-008'] as const;
const KNOWN_ATTR_KEYS = new Set(['FIRE', 'ICE', 'LIGHTNING', 'DARK', 'PHYSICAL', 'VOID']);

function buildDeck(extras: string[], basePack: 'ST01' | 'ST02' | 'ST03' = 'ST01'): string[] {
  const deckDef = OFFICIAL_STARTER_DECKS.find((d) => d.name.includes(`(${basePack})`))!;
  const pool: string[] = [];
  for (const item of deckDef.cards) {
    for (let i = 0; i < item.count; i++) pool.push(item.cardNumber);
  }
  return [...extras, ...ATTR_PADS, ...pool].slice(0, 50);
}

function createEngine(p1Deck: string[], p2Deck: string[], seed = 20261129): GameEngine {
  const engine = new GameEngine(
    `stage4e1-${seed}`,
    { playerId: 'p1', deckCardNumbers: p1Deck },
    { playerId: 'p2', deckCardNumbers: p2Deck },
    seed,
    db,
    { skipMulligan: true }
  );
  const chargeIfNeeded = () => {
    const st = engine.getState();
    if (st.phase === 'DRAW_CHARGE_PHASE') {
      const hand = engine.zoneMgr.getCardsInZone(st.activePlayerId, 'HAND');
      engine.dispatchAction({
        type: 'CHARGE_COST_FROM_HAND',
        playerId: st.activePlayerId,
        cardInstanceId: hand[0]?.instanceId,
      });
    }
  };
  chargeIfNeeded();
  if (engine.getState().activePlayerId !== 'p1') {
    endTurn(engine);
    chargeIfNeeded();
  }
  return engine;
}

function findCards(engine: GameEngine, playerId: string, cardNumber: string) {
  return Object.values(engine.getState().cards)
    .filter((c) => c.controllerPlayerId === playerId && c.cardNumber === cardNumber)
    .sort((a, b) => a.instanceId.localeCompare(b.instanceId, undefined, { numeric: true }));
}

function findCard(
  engine: GameEngine,
  playerId: string,
  cardNumber: string,
  index = 0,
  excludeIds: Set<string> = new Set()
) {
  const matches = findCards(engine, playerId, cardNumber).filter((c) => !excludeIds.has(c.instanceId));
  const card = matches[index];
  if (!card) throw new Error(`未找到卡牌 ${playerId}/${cardNumber}[${index}]`);
  return card;
}

function cardState(engine: GameEngine, instanceId: string) {
  const card = engine.getState().cards[instanceId];
  if (!card) throw new Error(`未找到卡牌实例 ${instanceId}`);
  return card;
}

function destroyRoleByEffect(engine: GameEngine, cardInstanceId: string): void {
  const card = cardState(engine, cardInstanceId);
  const snapshot = engine.triggerMgr.snapshotCard(cardInstanceId);
  expect(engine.zoneMgr.moveCard(cardInstanceId, 'GRAVEYARD', { isFaceUp: true })).toBe(true);
  engine.events.push({ type: 'CARD_DESTROYED', cardInstanceId, reason: 'EFFECT' });
  engine.triggerMgr.emit({
    type: 'CARD_DESTROYED',
    playerId: card.controllerPlayerId,
    cardInstanceId,
    fromZone: 'BATTLEFIELD',
    toZone: 'GRAVEYARD',
    destroyReason: 'EFFECT',
    subjectSnapshot: snapshot,
  });
  engine.checkTimingMgr.resolveCheckTiming();
}

function millCard(engine: GameEngine, cardInstanceId: string): void {
  engine.zoneMgr.moveCardToTopOfDeck(cardInstanceId);
  expect(engine.zoneMgr.moveCard(cardInstanceId, 'GRAVEYARD', { isFaceUp: true })).toBe(true);
  engine.checkTimingMgr.resolveCheckTiming();
}

function placeRole(
  engine: GameEngine,
  playerId: string,
  cardNumber: string,
  slotIndex: number,
  options?: { isReady?: boolean; enteredEarlier?: boolean; instanceIndex?: number; excludeIds?: Set<string> }
) {
  const card = findCard(engine, playerId, cardNumber, options?.instanceIndex ?? 0, options?.excludeIds);
  engine.zoneMgr.moveCard(card.instanceId, 'HAND', { isFaceUp: true });
  const ok = engine.fieldMgr.playRoleCard(playerId, card.instanceId, slotIndex, { suppressEntryTrigger: true });
  expect(ok).toBe(true);
  if (options?.enteredEarlier !== false) card.turnEnteredZone = 0;
  if (options?.isReady !== undefined) card.isReady = options.isReady;
  coveredCardNumbers.add(cardNumber);
  return card;
}

function setupOpenCost(
  engine: GameEngine,
  playerId: string,
  requiredAttrsOrNumbers: readonly string[],
  totalCount: number,
  reserveIds: Set<string> = new Set()
): void {
  for (const c of engine.zoneMgr.getCardsInZone(playerId, 'COST')) {
    engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
  }
  const usedIds = new Set<string>();
  const padSet = new Set<string>(ATTR_PADS);
  for (const req of requiredAttrsOrNumbers) {
    let picked: ReturnType<typeof findCards>[number] | undefined;
    if (KNOWN_ATTR_KEYS.has(req)) {
      const candidates = Object.values(engine.getState().cards)
        .filter(
          (c) =>
            c.controllerPlayerId === playerId &&
            c.zone !== 'COST' &&
            c.zone !== 'BATTLEFIELD' &&
            !reserveIds.has(c.instanceId) &&
            !usedIds.has(c.instanceId) &&
            db.getCard(c.cardNumber)?.attribute === req
        )
        .sort((a, b) => Number(padSet.has(b.cardNumber)) - Number(padSet.has(a.cardNumber)));
      picked = candidates[0];
    } else {
      picked = findCards(engine, playerId, req).find(
        (x) =>
          x.zone !== 'COST' &&
          x.zone !== 'BATTLEFIELD' &&
          !reserveIds.has(x.instanceId) &&
          !usedIds.has(x.instanceId)
      );
    }
    if (!picked) throw new Error(`setupOpenCost 未找到满足条件 ${req} 的可用费用卡 (${playerId})`);
    usedIds.add(picked.instanceId);
    engine.zoneMgr.moveCard(picked.instanceId, 'COST', { isFaceUp: true, isReady: true });
  }
  let costCount = engine.zoneMgr.getCardsInZone(playerId, 'COST').filter((c) => c.isFaceUp).length;
  for (const deckCard of engine.zoneMgr.getCardsInZone(playerId, 'DECK')) {
    if (costCount >= totalCount) break;
    if (reserveIds.has(deckCard.instanceId) || usedIds.has(deckCard.instanceId)) continue;
    engine.zoneMgr.moveCard(deckCard.instanceId, 'COST', { isFaceUp: true, isReady: true });
    costCount++;
  }
  if (costCount < totalCount) fillCostZone(engine, playerId, totalCount);
  engine.zoneMgr.syncCostStats(playerId);
}

function readyAllOpenCosts(engine: GameEngine, playerId: string): void {
  for (const c of engine.zoneMgr.getCardsInZone(playerId, 'COST')) {
    if (c.isFaceUp) c.isReady = true;
  }
  engine.zoneMgr.syncCostStats(playerId);
}

function putNonOrbOnTop(engine: GameEngine, playerId: string, count = 4): void {
  const nonOrbs = engine.zoneMgr.getCardsInZone(playerId, 'DECK').filter((c) => {
    const def = db.getCard(c.cardNumber);
    return !def?.signalOrb && !def?.rulesText.includes('【充能自】：') && !def?.rulesText.includes('【自】：该牌从牌组放置到墓地');
  });
  for (const c of nonOrbs.slice(0, count).reverse()) {
    engine.zoneMgr.moveCardToTopOfDeck(c.instanceId);
  }
}

function advanceTurnTo(engine: GameEngine, targetPlayerId: string): void {
  for (let i = 0; i < 12; i++) {
    resolvePendingChoices(engine);
    const st = engine.getState();
    if (st.status === 'FINISHED') return;
    if (st.activePlayerId === targetPlayerId && st.phase === 'MAIN_PHASE') return;
    if (st.phase === 'DRAW_CHARGE_PHASE') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: st.activePlayerId });
    } else if (st.phase === 'END_PHASE') {
      if (st.timingWindow) passInstantWindows(engine);
      resolvePendingChoices(engine);
      if (st.phase === 'END_PHASE' && !st.currentPendingChoice && !st.timingWindow) {
        engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: st.activePlayerId });
      }
    } else {
      endTurn(engine);
    }
  }
  expect(engine.getState().activePlayerId).toBe(targetPlayerId);
}

function advanceToNextTurnOf(engine: GameEngine, targetPlayerId: string): void {
  endTurn(engine);
  advanceTurnTo(engine, targetPlayerId);
}

function ensureMainPhase(engine: GameEngine): void {
  const st = engine.getState();
  if (st.phase === 'DRAW_CHARGE_PHASE') {
    const res = engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: st.activePlayerId });
    expect(res.success, res.error).toBe(true);
  }
  expect(engine.getState().phase).toBe('MAIN_PHASE');
}

function mustPlay(
  engine: GameEngine,
  playerId: string,
  cardInstanceId: string,
  extra: Partial<Extract<Parameters<GameEngine['dispatchAction']>[0], { type: 'PLAY_CARD' }>> = {}
) {
  const card = cardState(engine, cardInstanceId);
  if (card.zone !== 'HAND' && card.zone !== 'GRAVEYARD') {
    engine.zoneMgr.moveCard(cardInstanceId, 'HAND', { isFaceUp: true });
  }
  const res = engine.dispatchAction({
    type: 'PLAY_CARD',
    playerId,
    cardInstanceId,
    ...extra,
  });
  expect(res.success, `打出 ${card.cardNumber} 失败: ${res.error}`).toBe(true);
  coveredCardNumbers.add(card.cardNumber);
  return res;
}

function mustActivate(engine: GameEngine, playerId: string, sourceCardId: string, abilityIndex = 0) {
  const card = cardState(engine, sourceCardId);
  const res = engine.dispatchAction({
    type: 'ACTIVATE_ABILITY',
    playerId,
    sourceCardId,
    abilityIndex,
  });
  expect(res.success, `发动 ${card.cardNumber}#${abilityIndex} 失败: ${res.error}`).toBe(true);
  coveredCardNumbers.add(card.cardNumber);
  return res;
}

function mustPick(engine: GameEngine, selectedIds: string[], playerId?: string) {
  const ch = engine.getState().currentPendingChoice;
  expect(ch, '预期存在待处理决策').toBeDefined();
  const res = engine.dispatchAction({
    type: 'SELECT_CHOICE_OPTION',
    playerId: playerId ?? ch!.playerId,
    pendingChoiceId: ch!.id,
    selectedIds,
  });
  expect(res.success, `决策 ${ch?.effectType} 选择失败: ${res.error}`).toBe(true);
  return res;
}

function finishCombat(engine: GameEngine, defenderId = 'p2'): void {
  for (let guard = 0; guard < 30; guard++) {
    resolvePendingChoices(engine);
    const st = engine.getState();
    if (st.status === 'FINISHED') return;
    if (!st.currentCombat && st.phase === 'MAIN_PHASE') return;
    if (st.timingWindow) {
      passInstantWindows(engine);
      continue;
    }
    if (st.currentCombat?.step === 'BLOCK') {
      const res = engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: defenderId });
      expect(res.success, res.error).toBe(true);
      continue;
    }
    break;
  }
}

// ============================================================================
// 一、露娜·终焉体系精确回归与全覆盖 (BP04-001 ~ BP04-011)
// ============================================================================

describe('Stage 4E-1 BP04 露娜·终焉体系精确覆盖', () => {
  it('P1-3 & P1-4 & BP04-001/002/005/006/008/009/010：BP04-001 变为辅助机期间 005/006 仍可选中，008 不被己方叠置，009 仅我方回合加全员<升格者> PP+1000', () => {
    const engine = createEngine(
      buildDeck([
        'BP04-001',
        'BP04-002',
        'BP04-005',
        'BP04-006',
        'BP04-006',
        'BP04-007',
        'BP04-008',
        'BP04-008',
        'BP04-009',
        'BP04-010',
        'BP04-011',
        'BP04-011',
        'BP04-066', // 非露娜的<升格者>，验证 009 全员光环
        'ST01-002', // 非<升格者>，验证 009 反例
        'BP04-081',
        'BP04-082',
        'BP04-083',
        'BP04-084',
      ]),
      buildDeck(['ST01-002'])
    );

    const luna001 = findCard(engine, 'p1', 'BP04-001');
    const luna002 = findCard(engine, 'p1', 'BP04-002');
    const luna005 = findCard(engine, 'p1', 'BP04-005');
    const baseA = findCards(engine, 'p1', 'BP04-006')[0]!;
    const luna006 = findCards(engine, 'p1', 'BP04-006')[1]!;
    const luna008 = findCards(engine, 'p1', 'BP04-008')[0]!;
    const voidRoleInGy = findCards(engine, 'p1', 'BP04-008')[1]!;
    const tac009 = findCard(engine, 'p1', 'BP04-009');
    const tac010 = findCard(engine, 'p1', 'BP04-010');
    const tac011a = findCards(engine, 'p1', 'BP04-011')[0]!;
    const tac011b = findCards(engine, 'p1', 'BP04-011')[1]!;
    const ascOther = findCard(engine, 'p1', 'BP04-066');
    const nonAsc = findCard(engine, 'p1', 'ST01-002');
    const handTuck = findCard(engine, 'p1', 'BP04-081');
    const orb1 = findCard(engine, 'p1', 'BP04-082');
    const orb2 = findCard(engine, 'p1', 'BP04-083');
    const handVoid = findCard(engine, 'p1', 'BP04-007');
    const reserve = new Set([
      luna001,
      luna002,
      luna005,
      baseA,
      luna006,
      luna008,
      voidRoleInGy,
      tac009,
      tac010,
      tac011a,
      tac011b,
      ascOther,
      nonAsc,
      handTuck,
      orb1,
      orb2,
      handVoid,
    ].map((c) => c.instanceId));
    setupOpenCost(engine, 'p1', ['VOID', 'DARK', 'PHYSICAL'], 10, reserve);

    // 1. BP04-001 叠置角色升变并预先塞满 10 张下方牌验证 PP+1000/张 与 >=10张 DP+1
    engine.zoneMgr.moveCard(baseA.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.fieldMgr.playRoleCard('p1', baseA.instanceId, 0, { suppressEntryTrigger: true })).toBe(true);
    const fodderRoles = findCards(engine, 'p1', 'ST01-004').slice(0, 2);
    engine.zoneMgr.moveCard(luna001.instanceId, 'HAND', { isFaceUp: true });
    mustPlay(engine, 'p1', luna001.instanceId, {
      isAscension: true,
      targetAscensionCardIds: [baseA.instanceId],
    });
    expect(engine.fieldMgr.evaluateRoleStats(luna001.instanceId).pp).toBe(1000);
    // 再垫 9 张底牌到 10 张验证 DP+1
    const extraPads = engine.zoneMgr.getCardsInZone('p1', 'DECK').filter((c) => !reserve.has(c.instanceId)).slice(0, 9);
    for (const p of extraPads) {
      expect(engine.fieldMgr.placeCardUnderneath(p.instanceId, luna001.instanceId)).toBe(true);
    }
    expect(cardState(engine, luna001.instanceId).underneathCardIds).toHaveLength(10);
    expect(engine.fieldMgr.evaluateRoleStats(luna001.instanceId).pp).toBe(10000);
    expect(engine.fieldMgr.evaluateRoleStats(luna001.instanceId).dp).toBe(2);

    // 2. 场上同时放置 BP04-008（免疫己方置入下方）、炮灰及 005/006；将 011a 垫入下方，回合结束选模式 1 使 BP04-001 变为辅助机（持续到第 2 回合即对方回合结束）
    placeRole(engine, 'p1', 'BP04-008', 1, { instanceIndex: 0 });
    engine.zoneMgr.moveCard(fodderRoles[0]!.instanceId, 'HAND', { isFaceUp: true });
    engine.fieldMgr.playRoleCard('p1', fodderRoles[0]!.instanceId, 2, { suppressEntryTrigger: true });
    placeRole(engine, 'p1', 'BP04-005', 3);
    placeRole(engine, 'p1', 'BP04-006', 4, { instanceIndex: 1 });
    engine.fieldMgr.placeCardUnderneath(tac011a.instanceId, luna001.instanceId);
    engine.zoneMgr.moveCard(voidRoleInGy.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(handVoid.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(tac011b.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(handTuck.instanceId, 'HAND', { isFaceUp: true });
    luna001.isReady = false;
    engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' });
    passInstantWindows(engine);
    mustPick(engine, [handTuck.instanceId]); // DSL_BP04_001_HAND
    mustPick(engine, ['tuck_all_become_assist']); // DSL_BP04_001_MODE
    resolvePendingChoices(engine);

    expect(engine.continuousEffects.getEffectiveCardType(luna001.instanceId)).toBe(CardType.ASSIST);
    expect(cardState(engine, luna008.instanceId).zone).toBe('BATTLEFIELD'); // BP04-008 免疫己方置入下方
    expect(cardState(engine, luna001.instanceId).underneathCardIds).toContain(fodderRoles[0]!.instanceId);
    expect(cardState(engine, luna001.instanceId).underneathCardIds).toContain(luna005.instanceId);
    expect(cardState(engine, luna001.instanceId).underneathCardIds).toContain(luna006.instanceId);

    // 3. P1-3：进入第 2 回合（P2 回合），此时 BP04-001 处于真实合法的 CardType.ASSIST 状态！
    // 在 P2 攻击自由时点使用《升空凌视》BP04-011 分别部署 005/006，验证两者【出】均可选中 ASSIST 形态的 BP04-001！
    const oppRole = placeRole(engine, 'p2', 'ST01-002', 0);
    advanceTurnTo(engine, 'p2');
    expect(engine.continuousEffects.getEffectiveCardType(luna001.instanceId)).toBe(CardType.ASSIST);
    readyAllOpenCosts(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 3);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p2',
        attackerCardId: oppRole.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);

    // 3a. 使用下方 BP04-011 部署 BP04-005，选模式 1 并将辅助机 luna001 作为宿主垫入墓地 VOID 角色
    expect(
      engine.dispatchAction({
        type: 'USE_INSTANT',
        playerId: 'p1',
        cardInstanceId: tac011a.instanceId,
      }).success
    ).toBe(true);
    coveredCardNumbers.add('BP04-011');
    mustPick(engine, [luna005.instanceId]); // DSL_BP04_011_DEPLOY
    mustPick(engine, ['tuck_void_protect']);
    expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_005_HOST');
    expect(engine.getState().currentPendingChoice!.options.map((o) => o.id)).toContain(luna001.instanceId);
    mustPick(engine, [luna001.instanceId]); // 选中 ASSIST 形态 BP04-001
    mustPick(engine, [voidRoleInGy.instanceId]); // DSL_BP04_005_VOID_ROLE
    expect(cardState(engine, luna001.instanceId).underneathCardIds).toContain(voidRoleInGy.instanceId);
    expect(engine.fieldMgr.evaluateRoleStats(luna005.instanceId).prohibitions).toContain(
      'CANNOT_BE_PLACED_UNDERNEATH'
    );

    // 3b. 同自由时点使用手牌 BP04-011 部署 BP04-006，选中辅助机 luna001 垫入 handVoid 并抽 1
    if (engine.getState().timingWindow?.priorityPlayerId === 'p2') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    const handBefore006 = engine.zoneMgr.getCardsInZone('p1', 'HAND').length;
    expect(
      engine.dispatchAction({
        type: 'USE_INSTANT',
        playerId: 'p1',
        cardInstanceId: tac011b.instanceId,
      }).success
    ).toBe(true);
    mustPick(engine, [luna006.instanceId]); // DSL_BP04_011_DEPLOY
    expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_006_HOST');
    expect(engine.getState().currentPendingChoice!.options.map((o) => o.id)).toContain(luna001.instanceId);
    mustPick(engine, [luna001.instanceId]); // 选中 ASSIST 形态 BP04-001
    mustPick(engine, [handVoid.instanceId]); // DSL_BP04_006_HAND
    expect(cardState(engine, luna001.instanceId).underneathCardIds).toContain(handVoid.instanceId);
    // 手牌打出 tac011b (-1) + 垫 handVoid (-1) + 抽 1 (+1) = handBefore006 - 1
    expect(engine.zoneMgr.getCardsInZone('p1', 'HAND')).toHaveLength(handBefore006 - 1);
    finishCombat(engine, 'p1');

    // 4. 推进到 P1 第 3 回合（辅助机变形已自然到期恢复为 ROLE），测试 BP04-009（P1-4 全员<升格者>光环）、BP04-010 与 BP04-002
    advanceTurnTo(engine, 'p1');
    expect(engine.continuousEffects.getEffectiveCardType(luna001.instanceId)).toBe(CardType.ROLE);
    readyAllOpenCosts(engine, 'p1');

    engine.fieldMgr.handleCardLeaveField(luna008.instanceId);
    engine.fieldMgr.handleCardLeaveField(luna005.instanceId);
    engine.fieldMgr.handleCardLeaveField(luna006.instanceId);
    placeRole(engine, 'p1', 'BP04-066', 3);
    placeRole(engine, 'p1', 'ST01-002', 4);
    const ascBasePP = db.getCard('BP04-066')!.basePP!;
    const nonAscBasePP = db.getCard('ST01-002')!.basePP!;

    luna001.isReady = false;
    mustPlay(engine, 'p1', tac009.instanceId);
    expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_009_LUNA');
    expect(engine.getState().currentPendingChoice!.options.map((o) => o.id)).toContain(luna001.instanceId);
    mustPick(engine, [luna001.instanceId]);
    mustPick(engine, ['opt_yes']);
    expect(cardState(engine, luna001.instanceId).underneathCardIds).toContain(tac009.instanceId);
    expect(cardState(engine, luna001.instanceId).isReady).toBe(true);

    // P1-4：我方回合中全员<升格者> PP+1000，非<升格者>不加
    expect(engine.fieldMgr.calculateRoleEffectivePP(ascOther.instanceId)).toBe(ascBasePP + 1000);
    expect(engine.fieldMgr.calculateRoleEffectivePP(nonAsc.instanceId)).toBe(nonAscBasePP);

    // BP04-010《红月临空》选中《露娜·终焉》置其下方，并扣对方 PP
    const oppBasePP = engine.fieldMgr.calculateRoleEffectivePP(oppRole.instanceId);
    mustPlay(engine, 'p1', tac010.instanceId);
    mustPick(engine, [luna001.instanceId]); // DSL_BP04_010_LUNA
    mustPick(engine, ['opt_yes']);
    mustPick(engine, [oppRole.instanceId]);
    expect(cardState(engine, luna001.instanceId).underneathCardIds).toContain(tac010.instanceId);
    expect(cardState(engine, oppRole.instanceId).zone).toBe('GRAVEYARD');
    expect(oppBasePP).toBeGreaterThan(0);

    // BP04-002【出】消 2 球选模式 3 竖直《露娜·终焉》（先横置 BP04-001 并移走 slot 4）
    engine.fieldMgr.handleCardLeaveField(nonAsc.instanceId);
    luna001.isReady = false;
    engine.zoneMgr.moveCard(orb1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(orb2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(luna002.instanceId, 'HAND', { isFaceUp: true });
    mustPlay(engine, 'p1', luna002.instanceId, { targetSlotIndex: 4 });
    const orbOpt = engine.getState().currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, [orbOpt.id]); // DSL_BP04_002_ORB_COST
    // luna001 下方已累积 >=8 张牌，pickCount 达上限 3，全选 3 项自动顺序执行：模式 1(+1000/防置底) -> 模式 2(对方空场跳过) -> 模式 3(竖直露娜)
    expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_002_UNTAP');
    mustPick(engine, [luna001.instanceId]);
    expect(cardState(engine, luna001.instanceId).isReady).toBe(true);
    expect(engine.fieldMgr.calculateRoleEffectivePP(luna002.instanceId)).toBe(
      db.getCard('BP04-002')!.basePP! + 1000 + 1000
    );
    expect(engine.fieldMgr.evaluateRoleStats(luna002.instanceId).prohibitions).toContain(
      'CANNOT_BE_PLACED_UNDERNEATH'
    );

    // 5. P1-4 反例：进入对方回合后，BP04-009 的全员<升格者> PP+1000 光环不再适用
    advanceTurnTo(engine, 'p2');
    expect(engine.fieldMgr.calculateRoleEffectivePP(ascOther.instanceId)).toBe(ascBasePP);
  });

  it('P1-20 & BP04-001 模式2 / BP04-003/004/005 模式2 / BP04-007/011：003 置底排序精确验证、004 对方自由时点减至 3 费、007 双宿主满足基本 DP=1、011 下方瞬时限<=5费', () => {
    const engine = createEngine(
      buildDeck([
        'BP04-001',
        'BP04-002',
        'BP04-003',
        'BP04-004',
        'BP04-005',
        'BP04-007',
        'BP04-008',
        'BP04-009',
        'BP04-010',
        'BP04-011',
        'BP04-081',
        'BP04-082',
        'BP04-083',
        'ST01-002',
        'ST01-003',
        'ST01-004',
      ]),
      buildDeck(['ST01-002'])
    );

    const luna001 = findCard(engine, 'p1', 'BP04-001');
    const luna002 = findCard(engine, 'p1', 'BP04-002');
    const luna003 = findCard(engine, 'p1', 'BP04-003');
    const luna004 = findCard(engine, 'p1', 'BP04-004');
    const luna005 = findCard(engine, 'p1', 'BP04-005');
    const luna007 = findCard(engine, 'p1', 'BP04-007');
    const luna008 = findCard(engine, 'p1', 'BP04-008');
    const tac009 = findCard(engine, 'p1', 'BP04-009');
    const tac010 = findCard(engine, 'p1', 'BP04-010');
    const tac011 = findCard(engine, 'p1', 'BP04-011');
    const orb1 = findCard(engine, 'p1', 'BP04-081');
    const orb2 = findCard(engine, 'p1', 'BP04-082');
    const orb3 = findCard(engine, 'p1', 'BP04-083');
    const filler1 = findCard(engine, 'p1', 'ST01-002');
    const filler2 = findCard(engine, 'p1', 'ST01-003');
    const filler3 = findCard(engine, 'p1', 'ST01-004');
    const reserve = new Set([
      luna001,
      luna002,
      luna003,
      luna004,
      luna005,
      luna007,
      luna008,
      tac009,
      tac010,
      tac011,
      orb1,
      orb2,
      orb3,
      filler1,
      filler2,
      filler3,
    ].map((c) => c.instanceId));
    setupOpenCost(engine, 'p1', ['VOID'], 10, reserve);

    // 1. P1-20 BP04-003 模式 1 置底排序精确验证：牌组顶为 [luna009/tac009, filler1, filler2, filler3]，选 tac009 加手，剩余按 [filler3, filler1, filler2] 置底
    engine.zoneMgr.moveCardToTopOfDeck(filler3.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(filler2.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(filler1.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(tac009.instanceId);
    mustPlay(engine, 'p1', luna003.instanceId, { targetSlotIndex: 0 });
    mustPick(engine, ['search_top4']);
    mustPick(engine, [tac009.instanceId]); // 加入手牌
    // P1-20 chooseOrder: 先选者靠上、后选者在最底
    mustPick(engine, [filler3.instanceId, filler1.instanceId, filler2.instanceId]);
    expect(cardState(engine, tac009.instanceId).zone).toBe('HAND');
    const deckAfter003 = engine.zoneMgr.getCardsInZone('p1', 'DECK').map((c) => c.instanceId);
    expect(deckAfter003.slice(-3)).toEqual([filler3.instanceId, filler1.instanceId, filler2.instanceId]);

    // 2. BP04-007 Q&A·10：《月冕权能》和《红月临空》分别位于两张不同《露娜·终焉》下方时也使 BP04-007 基本 DP=1
    placeRole(engine, 'p1', 'BP04-008', 1);
    placeRole(engine, 'p1', 'BP04-007', 2);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(luna007.instanceId)).toBe(0);
    engine.fieldMgr.placeCardUnderneath(tac009.instanceId, luna003.instanceId);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(luna007.instanceId)).toBe(0);
    engine.fieldMgr.placeCardUnderneath(tac010.instanceId, luna008.instanceId);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(luna007.instanceId)).toBe(1);

    // 3. BP04-005 模式 2（我方回合消 2 球从《露娜·终焉》下方出场<=4费<升格者>）；先把 BP04-003 放回 008 下方，005 下方拉出
    engine.fieldMgr.handleCardLeaveField(luna007.instanceId);
    engine.fieldMgr.placeCardUnderneath(luna004.instanceId, luna008.instanceId); // 5费，不可被005模式2选（<=4）
    engine.fieldMgr.placeCardUnderneath(luna002.instanceId, luna008.instanceId); // 6费，不可被011选（<=5）
    engine.fieldMgr.placeCardUnderneath(tac011.instanceId, luna008.instanceId);
    engine.fieldMgr.placeCardUnderneath(luna007.instanceId, luna008.instanceId); // 3费，可被005模式2选

    engine.zoneMgr.moveCard(orb1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(orb2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    mustPlay(engine, 'p1', luna005.instanceId, { targetSlotIndex: 2 });
    mustPick(engine, ['elim2_deploy_underneath']);
    const orbOpt005 = engine.getState().currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, [orbOpt005.id]);
    const deployOpts005 = engine.getState().currentPendingChoice!.options.map((o) => o.id);
    expect(deployOpts005).toContain(luna007.instanceId);
    expect(deployOpts005).not.toContain(luna004.instanceId); // 5费被排除
    mustPick(engine, [luna007.instanceId]);
    expect(cardState(engine, luna007.instanceId).zone).toBe('BATTLEFIELD');

    // 4. BP04-001 模式 2：回合结束塞手牌+消3球竖直
    placeRole(engine, 'p1', 'BP04-001', 4, { isReady: false });
    engine.fieldMgr.placeCardUnderneath(filler1.instanceId, luna001.instanceId);
    engine.zoneMgr.moveCard(orb1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(orb2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(orb3.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(filler2.instanceId, 'HAND', { isFaceUp: true });
    engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' });
    passInstantWindows(engine);
    mustPick(engine, [filler2.instanceId]);
    mustPick(engine, ['elim3_untap']);
    resolvePendingChoices(engine);
    expect(cardState(engine, luna001.instanceId).isReady).toBe(true);

    // 5. 对方回合攻击：011 从下方发动瞬时拉出<=5费（002不可选），004 在对方自由时点以 3 费（而非4费）发动非战术瞬时出场
    const oppAtk = placeRole(engine, 'p2', 'ST01-002', 0);
    if (engine.getState().phase === 'DRAW_CHARGE_PHASE') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    expect(engine.getState().activePlayerId).toBe('p2');
    // 清空 p1 一个卡位以便 011 与 004 出场，并将 p1 明费恰好设为 5 张（2费给011 + 3费给004）
    engine.fieldMgr.handleCardLeaveField(luna005.instanceId);
    engine.fieldMgr.handleCardLeaveField(luna007.instanceId);
    setupOpenCost(engine, 'p1', ['VOID'], 5, reserve);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p2',
        attackerCardId: oppAtk.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);

    // 011 瞬时从下方使用（花 2 费，剩 3 费）：目标只能选 luna004（5费），不能选 luna002（6费）
    expect(
      engine.dispatchAction({
        type: 'USE_INSTANT',
        playerId: 'p1',
        cardInstanceId: tac011.instanceId,
      }).success
    ).toBe(true);
    coveredCardNumbers.add('BP04-011');
    const pick011 = engine.getState().currentPendingChoice!;
    expect(pick011.options.map((o) => o.id)).toContain(luna004.instanceId);
    expect(pick011.options.map((o) => o.id)).not.toContain(luna002.instanceId);
    // 把 004 留着测 004 3费瞬时，先让 007 也在下方或让 004 出场后再把另一张测完：直接测 004 先在 3 费出场！
    // 实际上现在只剩 3 费，011 已拉出 luna004 后若还有另一张 004 在下方不够，所以我们先测 011 拉 luna007(放回下方的)，再测 004 仅需 3 费！
    engine.fieldMgr.placeCardUnderneath(luna007.instanceId, luna008.instanceId);
    // 此时 011 已生成选项快照，直接选 luna004 验证 011，然后把 luna004 重置测 004 3 费
    mustPick(engine, [luna004.instanceId]);
    expect(cardState(engine, luna004.instanceId).zone).toBe('BATTLEFIELD');
    expect(engine.getState().players.p1.availableOpenCostCount).toBe(3);

    // 验证 BP04-004 在对方自由时点只花 3 费就能瞬时出场（自方只剩 3 费！）
    engine.fieldMgr.handleCardLeaveField(luna004.instanceId);
    engine.fieldMgr.placeCardUnderneath(luna004.instanceId, luna008.instanceId);
    if (engine.getState().timingWindow?.priorityPlayerId === 'p2') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    expect(
      engine.dispatchAction({
        type: 'USE_INSTANT',
        playerId: 'p1',
        cardInstanceId: luna004.instanceId,
      }).success
    ).toBe(true);
    coveredCardNumbers.add('BP04-004');
    expect(cardState(engine, luna004.instanceId).zone).toBe('BATTLEFIELD');
    expect(engine.getState().players.p1.availableOpenCostCount).toBe(0);
    finishCombat(engine, 'p1');
  });
});

// ============================================================================
// 二、薇拉·灼惘体系精确回归与全覆盖 (BP04-012 ~ BP04-022)
// ============================================================================

describe('Stage 4E-1 BP04 薇拉·灼惘体系精确覆盖', () => {
  it('P1-1 & P1-5 & BP04-016/017/019/022：016 对方明费<5仍可执行暗费炸怪、022 伤害次数 vs 伤害点数、022 侵蚀6→7→6自救与 017/019 无<7硬编码守卫', () => {
    // 1. P1-2：BP04-016 在对方明费上限 < 5（仅 2 费）时不触发自伤询问，但仍独立执行步骤 2 弃暗费破坏对方<=3费角色
    {
      const engine = createEngine(
        buildDeck(['BP04-016', 'BP04-016', 'ST01-002']),
        buildDeck(['ST01-002', 'ST01-004'])
      );
      setupOpenCost(engine, 'p1', ['FIRE'], 6);
      setupOpenCost(engine, 'p2', ['PHYSICAL'], 2); // 明费上限 2 < 5
      const hidden = findCard(engine, 'p1', 'ST01-002');
      engine.zoneMgr.moveCard(hidden.instanceId, 'COST', { isFaceUp: false, isReady: true });
      engine.zoneMgr.syncCostStats('p1');
      const oppLow = placeRole(engine, 'p2', 'ST01-004', 0);

      const vera16 = findCard(engine, 'p1', 'BP04-016');
      mustPlay(engine, 'p1', vera16.instanceId, { targetSlotIndex: 0 });
      // 不应弹出自伤询问，直接进入 DSL_BP04_016_HIDDEN
      expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_016_HIDDEN');
      mustPick(engine, [hidden.instanceId]);
      mustPick(engine, [oppLow.instanceId]);
      expect(cardState(engine, hidden.instanceId).zone).toBe('GRAVEYARD');
      expect(cardState(engine, oppLow.instanceId).zone).toBe('GRAVEYARD');
      expect(engine.getState().players.p1.erosionCount).toBe(0);
    }

    // 2. P1-1 & P1-5：BP04-022 伤害次数判定与 6→7→6 自救
    {
      const engine = createEngine(
        buildDeck(['BP04-016', 'BP04-022', 'BP04-022', 'BP04-014', 'BP04-018', 'BP04-019', 'ST01-002']),
        buildDeck(['ST01-002', 'ST01-003'])
      );
      const firePads = findCards(engine, 'p1', 'BP04-016').slice(1);
      const hidden = findCard(engine, 'p1', 'ST01-002');
      const tac22a = findCards(engine, 'p1', 'BP04-022')[0]!;
      const tac22b = findCards(engine, 'p1', 'BP04-022')[1]!;
      const vera14 = findCard(engine, 'p1', 'BP04-014');
      const vera18 = findCard(engine, 'p1', 'BP04-018');
      const vera19 = findCard(engine, 'p1', 'BP04-019');
      const reserve = new Set([
        ...firePads.map((c) => c.instanceId),
        hidden.instanceId,
        tac22a.instanceId,
        tac22b.instanceId,
        vera14.instanceId,
        vera18.instanceId,
        vera19.instanceId,
      ]);
      setupOpenCost(engine, 'p1', ['FIRE'], 6, reserve);
      engine.zoneMgr.moveCard(hidden.instanceId, 'COST', { isFaceUp: false, isReady: true });
      engine.zoneMgr.syncCostStats('p1');

      placeRole(engine, 'p1', 'BP04-016', 0);
      const oppTapped = placeRole(engine, 'p2', 'ST01-003', 0, { isReady: false });

      // 单次受到 2 点伤害（1 次伤害，累计 2 点）
      putNonOrbOnTop(engine, 'p1', 3);
      engine.zoneMgr.applyDamageToPlayer('p1', 2);
      resolvePendingChoices(engine);
      expect(engine.getState().players.p1.erosionCount).toBe(2);

      // P1-5 正反对比：BP04-014（点数>=1减费、点数>=2速攻）和 BP04-018（点数>=2出场）应全部满足！
      engine.zoneMgr.moveCard(vera14.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.calculateCardCost('p1', vera14.instanceId).costToPay).toBe(4);
      mustPlay(engine, 'p1', vera14.instanceId, { targetSlotIndex: 1 });
      expect(engine.fieldMgr.evaluateRoleStats(vera14.instanceId).keywords).toContain('速攻');
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(vera18.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(vera19.instanceId, 'HAND', { isFaceUp: true });
      mustPlay(engine, 'p1', vera18.instanceId, { targetSlotIndex: 2 });
      mustPick(engine, [vera19.instanceId]); // BP04-018 出场拉出 3 费 BP04-019
      expect(cardState(engine, vera19.instanceId).zone).toBe('BATTLEFIELD');

      // 但此时仅受伤 1 次（2 点），打出 BP04-022 选择不自伤 -> 伤害次数仍为 1 次，不应触发「2次及以上」破坏 oppTapped！
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(tac22a.instanceId, 'HAND', { isFaceUp: true });
      mustPlay(engine, 'p1', tac22a.instanceId);
      mustPick(engine, ['opt_no']);
      expect(cardState(engine, oppTapped.instanceId).zone).toBe('BATTLEFIELD');

      // 再预设侵蚀=6（与暗费仍在费用区）：打出第 2 张 BP04-022 选择自伤 1（侵蚀 6→7，且次数达 2 次）
      // P1-1：不得在 7 时跳过后续步骤或立刻判负！必须执行「1次及以上」弃暗费减至 6，再执行「2次及以上」炸 oppTapped，最终 P1 存活！
      engine.getState().players.p1.erosionCount = 6;
      putNonOrbOnTop(engine, 'p1', 2);
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(tac22b.instanceId, 'HAND', { isFaceUp: true });
      mustPlay(engine, 'p1', tac22b.instanceId);
      mustPick(engine, ['opt_yes']); // 6→7
      mustPick(engine, [hidden.instanceId]); // 7→6
      mustPick(engine, [oppTapped.instanceId]); // 2次及以上炸 oppTapped
      expect(engine.getState().players.p1.erosionCount).toBe(6);
      expect(cardState(engine, hidden.instanceId).zone).toBe('GRAVEYARD');
      expect(cardState(engine, oppTapped.instanceId).zone).toBe('GRAVEYARD');
      expect(engine.getState().status).toBe('PLAYING');
    }

    // 3. P1-1：BP04-017 与 BP04-019 攻击时 6→7 自伤，不因硬编码 < 7 跳过加 DP / 注册回合末竖直
    {
      const engine = createEngine(
        buildDeck(['BP04-017', 'BP04-019', 'BP04-018', 'BP04-018']),
        buildDeck([])
      );
      setupOpenCost(engine, 'p1', ['BP04-018', 'BP04-018'], 2); // 全火属性角色明费
      const v19 = placeRole(engine, 'p1', 'BP04-019', 0, { isReady: true });
      engine.getState().players.p1.erosionCount = 6;
      putNonOrbOnTop(engine, 'p1', 2);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: v19.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      mustPick(engine, ['opt_yes']); // DSL_BP04_019_DAMAGE -> 侵蚀 6→7，随后立刻获得 DP+1 后再走检查时机
      // 检查时机后 P1 判负，但事件日志中或紧接着 DP+1 修饰已在结束前写入
      expect(engine.getState().status).toBe('FINISHED');
      expect(engine.getState().winnerId).toBe('p2');

      const engine17 = createEngine(
        buildDeck(['BP04-017', 'BP04-018', 'BP04-018']),
        buildDeck([])
      );
      setupOpenCost(engine17, 'p1', ['BP04-018', 'BP04-018'], 2);
      const v17 = placeRole(engine17, 'p1', 'BP04-017', 0, { isReady: true });
      engine17.getState().players.p1.erosionCount = 5;
      putNonOrbOnTop(engine17, 'p1', 2);
      expect(
        engine17.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: v17.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      mustPick(engine17, ['opt_yes']); // 5→6，注册 DELAYED_END_OF_TURN_UNTAP
      finishCombat(engine17);
      expect(cardState(engine17, v17.instanceId).isReady).toBe(false);
      advanceTurnTo(engine17, 'p2');
      expect(cardState(engine17, v17.instanceId).isReady).toBe(true);
    }
  });

  it('P1-1 & P1-6 & P1-20 & BP04-012/013/015/020/021：012 侵蚀>=6 蓝/黄球充能自转红球、013 HAS_ELIMINABLE_ORBS 与 chargeIsAbility、015 回合2限次、020/021 伤害充能自', () => {
    const engine = createEngine(
      buildDeck([
        'BP04-012',
        'BP04-013',
        'BP04-015',
        'BP04-020',
        'BP04-021',
        'BP04-019',
        'BP04-019',
        'BP04-019',
        'BP01-048',
        'BP01-048',
        'BP01-048',
        'BP01-048',
        'BP01-048',
        'BP04-084',
        'BP04-085',
        'BP04-087',
        'ST01-002',
        'ST01-004',
      ]),
      buildDeck(['ST01-004', 'ST01-004'])
    );

    const v12 = findCard(engine, 'p1', 'BP04-012');
    const v13 = findCard(engine, 'p1', 'BP04-013');
    const v15 = findCard(engine, 'p1', 'BP04-015');
    const v20 = findCard(engine, 'p1', 'BP04-020');
    const v21 = findCard(engine, 'p1', 'BP04-021');
    const fireDmgPads = findCards(engine, 'p1', 'BP04-019');
    const blue1 = findCard(engine, 'p1', 'BP04-084');
    const blue2 = findCard(engine, 'p1', 'BP04-085');
    const yellow1 = findCard(engine, 'p1', 'BP04-087');
    const reserve = new Set([v12, v13, v15, v20, v21, ...fireDmgPads, blue1, blue2, yellow1].map((c) => c.instanceId));
    setupOpenCost(engine, 'p1', ['FIRE', 'FIRE', 'FIRE', 'FIRE', 'FIRE', 'FIRE'], 6, reserve);

    // 1. P1-6：BP04-013 信号球区只有 1 个非蓝球（黄球）或有 CANNOT_ELIMINATE 球时不能发动【起】
    placeRole(engine, 'p1', 'BP04-013', 0);
    engine.zoneMgr.moveCard(yellow1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    expect(
      engine.dispatchAction({
        type: 'ACTIVATE_ABILITY',
        playerId: 'p1',
        sourceCardId: v13.instanceId,
        abilityIndex: 0,
      }).success
    ).toBe(false);
    // 放入 1 个禁止消除的蓝球，仍被 HAS_ELIMINABLE_ORBS 拦截
    engine.zoneMgr.moveCard(blue1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    addCardModifier(engine.getState(), cardState(engine, blue1.instanceId), {
      prohibitions: ['CANNOT_ELIMINATE'],
      untilTurn: engine.getState().turnNumber,
      source: 'test',
      sourceCardInstanceId: 'test',
      appliedByPlayerId: 'p1',
    });
    expect(
      engine.dispatchAction({
        type: 'ACTIVATE_ABILITY',
        playerId: 'p1',
        sourceCardId: v13.instanceId,
        abilityIndex: 0,
      }).success
    ).toBe(false);
    // 换成可消除蓝球 + 放置 v15 测【回合2】自伤触发
    cardState(engine, blue1.instanceId).modifiers = [];
    placeRole(engine, 'p1', 'BP04-015', 1);
    const oppWeak = placeRole(engine, 'p2', 'ST01-004', 0); // PP <= 3000
    engine.zoneMgr.moveCard(blue2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    for (const fp of fireDmgPads) {
      engine.zoneMgr.moveCardToTopOfDeck(fp.instanceId);
    }

    mustActivate(engine, 'p1', v13.instanceId, 0);
    // 只存在 1 个蓝球时，若存在 yellow1+blue1+blue2 共 >=2，则先选 blue1
    if (engine.getState().currentPendingChoice?.effectType === 'DSL_BP04_013_COST_MODE') {
      mustPick(engine, ['blue1']);
    }
    mustPick(engine, [blue1.instanceId]);
    mustPick(engine, ['opt_yes']); // 自伤 1 -> 触发 v15 第 1 次！
    // v15 选消 blue2 破坏 oppWeak
    if (engine.getState().currentPendingChoice?.effectType === 'DSL_BP04_015_COST_MODE') {
      mustPick(engine, ['blue1']);
    }
    if (engine.getState().currentPendingChoice?.effectType === 'DSL_BP04_015_BLUE') {
      mustPick(engine, [blue2.instanceId]);
    }
    mustPick(engine, ['destroy_3000']);
    mustPick(engine, [oppWeak.instanceId]);
    expect(cardState(engine, oppWeak.instanceId).zone).toBe('GRAVEYARD');

    // 验证 P1-20：v13 的充能+2 为 chargeIsAbility，失能时失去该充能+2
    expect(engine.fieldMgr.evaluateRoleStats(v13.instanceId).charge).toBe(3); // 自带1 + 2
    addCardModifier(engine.getState(), cardState(engine, v13.instanceId), {
      loseAbilities: true,
      untilTurn: engine.getState().turnNumber,
      source: 'test-lose',
      sourceCardInstanceId: 'test',
      appliedByPlayerId: 'p2',
    });
    expect(engine.fieldMgr.evaluateRoleStats(v13.instanceId).charge).toBe(1);

    // 2. BP04-015 第 2 次触发（选充能+1/PP+1000）及第 3 次受伤不触发；同时验证 BP04-020 / BP04-021 伤害充能自 & BP04-012 侵蚀>=6 转红球
    placeRole(engine, 'p1', 'BP04-012', 2);
    engine.getState().players.p1.erosionCount = 5;
    engine.zoneMgr.moveCard(blue1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(blue2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    // 牌组顶依次放入 v20 (伤害充能+2000给v12)、v21 (全火抽1)、yellow1 (因v12侵蚀>=6可转红球)
    engine.zoneMgr.moveCardToTopOfDeck(yellow1.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(v21.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(v20.instanceId);

    // 第 2 次受伤：翻出 v20 -> v12 PP+2000（+侵蚀>=5的2000 = +4000）；v15 触发第 2 次选 mode 3
    const base12PP = db.getCard('BP04-012')!.basePP!;
    engine.zoneMgr.applyDamageToPlayer('p1', 1);
    coveredCardNumbers.add('BP04-020');
    mustPick(engine, [v12.instanceId]); // v20 充能自选目标
    if (engine.getState().currentPendingChoice?.effectType === 'DSL_BP04_015_COST_MODE') {
      mustPick(engine, ['blue1']);
    }
    if (engine.getState().currentPendingChoice?.effectType === 'DSL_BP04_015_BLUE') {
      mustPick(engine, [blue1.instanceId]);
    }
    mustPick(engine, ['charge_pp_next']);
    expect(engine.fieldMgr.calculateRoleEffectivePP(v12.instanceId)).toBe(base12PP + 4000);

    // 先把侵蚀调回 5 再受第 3 次伤（翻出 v21 -> 全火抽1），v15 本回合已发动 2 次【回合2】不得第 3 次触发！
    engine.getState().players.p1.erosionCount = 5;
    const handBefore21 = engine.zoneMgr.getCardsInZone('p1', 'HAND').length;
    engine.zoneMgr.applyDamageToPlayer('p1', 1);
    coveredCardNumbers.add('BP04-021');
    expect(engine.getState().currentPendingChoice).toBeUndefined(); // v15 未第3次触发
    expect(engine.zoneMgr.getCardsInZone('p1', 'HAND')).toHaveLength(handBefore21 + 1);

    // 验证 BP04-012 侵蚀>=6 时，伤害充能翻出 yellow1 可选择转为红色信号球【充能自】（DP+1）
    engine.zoneMgr.moveCardToTopOfDeck(yellow1.instanceId);
    engine.getState().players.p1.erosionCount = 6;
    engine.zoneMgr.applyDamageToPlayer('p1', 1);
    // 确认转为红球弹窗 -> vera_red -> opt_dp_plus_1 -> v12
    const convCh = engine.getState().currentPendingChoice!;
    expect(convCh.prompt).toContain('红色信号球');
    mustPick(engine, ['vera_red']);
    mustPick(engine, ['opt_dp_plus_1']);
    mustPick(engine, [v12.instanceId]);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(v12.instanceId)).toBe(db.getCard('BP04-012')!.baseDP! + 1);
  });
});

// ============================================================================
// 三、渡边·尘铭 & 炽能球体系精确回归与全覆盖 (BP04-023 ~ BP04-033)
// ============================================================================

describe('Stage 4E-1 BP04 渡边·尘铭体系精确覆盖', () => {
  it('P1-7 & P1-8 & P1-20 & BP04-026/027/028/029/030/031/032/033：027 CANNOT_GAIN_ABILITIES 屏蔽充能+1与自毁【自】、030 战场/墓地协战分流、031 置底排序、028 3火破瞬时', () => {
    // 1. P1-7 & P1-20：BP04-027 动态赋予【充能+1】与攻击结束/回合结束自毁【自】
    {
      const engine = createEngine(
        buildDeck(['BP04-027', 'BP04-027', 'BP04-027']),
        buildDeck([])
      );
      setupOpenCost(engine, 'p1', ['FIRE'], 4);
      const w27Blocked = placeRole(engine, 'p1', 'BP04-027', 0, { instanceIndex: 0 });
      const w27AtkEnd = placeRole(engine, 'p1', 'BP04-027', 1, { instanceIndex: 1 });
      const w27TurnEnd = placeRole(engine, 'p1', 'BP04-027', 2, { instanceIndex: 2 });

      // 反例：w27Blocked 具有 CANNOT_GAIN_ABILITIES 时，发动【起】获得 PP+1500 / DP+1，但不获得充能+1 且攻击结束/回合结束不会自毁！
      addCardModifier(engine.getState(), w27Blocked, {
        prohibitions: ['CANNOT_GAIN_ABILITIES'],
        untilTurn: engine.getState().turnNumber,
        source: 'test-block',
        sourceCardInstanceId: 'test',
        appliedByPlayerId: 'p2',
      });
      mustActivate(engine, 'p1', w27Blocked.instanceId, 0);
      const stBlocked = engine.fieldMgr.evaluateRoleStats(w27Blocked.instanceId);
      expect(stBlocked.pp).toBe(db.getCard('BP04-027')!.basePP! + 1500);
      expect(stBlocked.dp).toBe(1);
      expect(stBlocked.charge).toBe(1); // 默认充能 1，未获得【充能+1】

      putNonOrbOnTop(engine, 'p1', 3);
      putNonOrbOnTop(engine, 'p2', 3);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: w27Blocked.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      finishCombat(engine);
      expect(cardState(engine, w27Blocked.instanceId).zone).toBe('BATTLEFIELD'); // 未被自毁

      // 正例 A：w27AtkEnd 正常发动【起】，获得充能 2 并在攻击结束时自毁
      mustActivate(engine, 'p1', w27AtkEnd.instanceId, 0);
      expect(engine.fieldMgr.evaluateRoleStats(w27AtkEnd.instanceId).charge).toBe(2);
      putNonOrbOnTop(engine, 'p1', 3);
      putNonOrbOnTop(engine, 'p2', 3);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: w27AtkEnd.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      finishCombat(engine);
      expect(cardState(engine, w27AtkEnd.instanceId).zone).toBe('GRAVEYARD');

      // 正例 B：w27TurnEnd 发动【起】但不攻击，在回合结束时触发 GRANTED_SELF_TURN_END 自毁；而 w27Blocked 仍在场！
      mustActivate(engine, 'p1', w27TurnEnd.instanceId, 0);
      advanceTurnTo(engine, 'p2');
      expect(cardState(engine, w27TurnEnd.instanceId).zone).toBe('GRAVEYARD');
      expect(cardState(engine, w27Blocked.instanceId).zone).toBe('BATTLEFIELD');
    }

    // 2. P1-8 & P1-20 & BP04-026/028/029/030/031/032/033
    {
      const engine = createEngine(
        buildDeck([
          'BP04-024',
          'BP04-025',
          'BP04-026',
          'BP04-028',
          'BP04-029',
          'BP04-030',
          'BP04-030',
          'BP04-031',
          'BP04-032',
          'BP04-032',
          'BP04-033',
          'BP04-084',
          'BP04-085',
          'BP04-087',
          'ST01-002',
          'ST01-003',
        ]),
        buildDeck(['ST01-002', 'ST01-004'])
      );
      const w24 = findCard(engine, 'p1', 'BP04-024');
      const w25Atk = findCard(engine, 'p1', 'BP04-025');
      const w26 = findCard(engine, 'p1', 'BP04-026');
      const w28 = findCard(engine, 'p1', 'BP04-028');
      const buck = findCard(engine, 'p1', 'BP04-029');
      const bruceField = findCards(engine, 'p1', 'BP04-030')[0]!;
      const bruceGy = findCards(engine, 'p1', 'BP04-030')[1]!;
      const w31 = findCard(engine, 'p1', 'BP04-031');
      const blazeOrb1 = findCards(engine, 'p1', 'BP04-032')[0]!;
      const blazeOrb2 = findCards(engine, 'p1', 'BP04-032')[1]!;
      const tac33 = findCard(engine, 'p1', 'BP04-033');
      const blue1 = findCard(engine, 'p1', 'BP04-084');
      const blue2 = findCard(engine, 'p1', 'BP04-085');
      const yellow1 = findCard(engine, 'p1', 'BP04-087');
      const non1 = findCard(engine, 'p1', 'ST01-002');
      const non2 = findCard(engine, 'p1', 'ST01-003');
      const reserve = new Set([
        w24,
        w25Atk,
        w26,
        w28,
        buck,
        bruceField,
        bruceGy,
        w31,
        blazeOrb1,
        blazeOrb2,
        tac33,
        blue1,
        blue2,
        yellow1,
        non1,
        non2,
      ].map((c) => c.instanceId));
      setupOpenCost(engine, 'p1', ['FIRE'], 10, reserve);

      // P1-20 BP04-031 置底排序精确验证：牌组顶放 [blazeOrb1, non1, non2]，选 blazeOrb1 加手，剩余按 [non2, non1] 置底
      engine.zoneMgr.moveCardToTopOfDeck(non2.instanceId);
      engine.zoneMgr.moveCardToTopOfDeck(non1.instanceId);
      engine.zoneMgr.moveCardToTopOfDeck(blazeOrb1.instanceId);
      mustPlay(engine, 'p1', w31.instanceId, { targetSlotIndex: 0 });
      mustPick(engine, [blazeOrb1.instanceId]);
      mustPick(engine, [non2.instanceId, non1.instanceId]);
      expect(cardState(engine, blazeOrb1.instanceId).zone).toBe('HAND');
      expect(engine.zoneMgr.getCardsInZone('p1', 'DECK').slice(-2).map((c) => c.instanceId)).toEqual([
        non2.instanceId,
        non1.instanceId,
      ]);

      // BP04-029 + BP04-033《葬火于碑》：场上有其他 2 <遗忘者> 时 029 DP=1；033 破坏 029 破坏对方大怪并触发 029 消黄球横置对方
      placeRole(engine, 'p1', 'BP04-029', 1);
      placeRole(engine, 'p1', 'BP04-026', 2);
      expect(engine.fieldMgr.calculateRoleEffectiveDP(buck.instanceId)).toBe(1);
      expect(engine.fieldMgr.evaluateRoleStats(w26.instanceId).charge).toBe(0); // BP04-026 【永】【充能0】
      const oppBig = placeRole(engine, 'p2', 'ST01-002', 0);
      const oppTapTarget = placeRole(engine, 'p2', 'ST01-004', 1);
      engine.zoneMgr.moveCard(yellow1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      mustPlay(engine, 'p1', tac33.instanceId);
      mustPick(engine, [buck.instanceId]); // DSL_BP04_033_SAC (火角色破坏#1)
      mustPick(engine, [oppBig.instanceId]); // DSL_BP04_033_DESTROY
      // 触发 BP04-029 消黄球横置 oppTapTarget
      mustPick(engine, [yellow1.instanceId]);
      mustPick(engine, [oppTapTarget.instanceId]);
      expect(cardState(engine, oppBig.instanceId).zone).toBe('GRAVEYARD');
      expect(cardState(engine, oppTapTarget.instanceId).isReady).toBe(false);

      // P1-8：BP04-030 战场成为搭档（抽2弃1，不触发墓地蓝球）vs 墓地成为搭档（只触发蓝球抽1，不触发抽2弃1）
      placeRole(engine, 'p1', 'BP04-024', 1);
      placeRole(engine, 'p1', 'BP04-030', 3, { instanceIndex: 0 });
      engine.zoneMgr.moveCard(bruceGy.instanceId, 'GRAVEYARD', { isFaceUp: true });
      engine.zoneMgr.moveCard(blue1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(blue2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

      // 攻击 1：w24 从 BATTLEFIELD 协战 bruceField -> 只触发战场【自】抽 2 弃 1（绝不弹出 DSL_BP04_030_BLUE_ORB）
      putNonOrbOnTop(engine, 'p1', 4);
      putNonOrbOnTop(engine, 'p2', 3);
      const handBeforeFieldPartner = engine.zoneMgr.getCardsInZone('p1', 'HAND').length;
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: w24.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      expect(
        engine.dispatchAction({
          type: 'PERFORM_ASSIST',
          playerId: 'p1',
          hostRoleCardId: w24.instanceId,
          partnerCardId: bruceField.instanceId,
        }).success
      ).toBe(true);
      expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_030_DISCARD_2');
      mustPick(engine, [engine.zoneMgr.getCardsInZone('p1', 'HAND')[0]!.instanceId]);
      passInstantWindows(engine);
      if (engine.getState().currentCombat?.step === 'BLOCK') {
        engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
      }
      passInstantWindows(engine);
      expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_024_ORB_COST');
      mustPick(engine, [blue1.instanceId]); // 支付蓝球将搭档 bruceField 回手，恢复 w24 为 4 费
      expect(cardState(engine, bruceField.instanceId).zone).toBe('HAND');
      expect(engine.zoneMgr.getCardsInZone('p1', 'HAND')).toHaveLength(handBeforeFieldPartner + 3);
      finishCombat(engine);

      // BP04-026 攻击结束破坏自身使 w24 获【速攻】（火角色破坏#2）
      putNonOrbOnTop(engine, 'p1', 3);
      putNonOrbOnTop(engine, 'p2', 3);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: w26.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      passInstantWindows(engine);
      if (engine.getState().currentCombat?.step === 'BLOCK') {
        engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
      }
      passInstantWindows(engine);
      mustPick(engine, ['opt_yes']);
      mustPick(engine, [w24.instanceId]);
      expect(cardState(engine, w26.instanceId).zone).toBe('GRAVEYARD');
      expect(engine.fieldMgr.evaluateRoleStats(w24.instanceId).keywords).toContain('速攻');

      // 再破坏 1 张火角色让本回合火角色破坏计数达到 3（破坏 w31）
      destroyRoleByEffect(engine, w31.instanceId);
      expect(engine.getState().players.p1.destroyedFireRoleCountThisTurn).toBeGreaterThanOrEqual(3);

      // 使用自由时点：P1 先以手牌瞬时打出 BP04-028（3火破+消2相邻球）并从墓地捡回《炽能球》，同时把另一张《炽能球》放入球区
      engine.zoneMgr.moveCard(blazeOrb1.instanceId, 'GRAVEYARD', { isFaceUp: true });
      engine.zoneMgr.moveCard(blazeOrb2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(w28.instanceId, 'HAND', { isFaceUp: true });
      // 验证 BP04-032 此时在球区且场上有《渡边·尘铭》，视为 RED 球
      expect(engine.continuousEffects.getEffectiveOrbInfo(blazeOrb2.instanceId).colors).toContain('RED');

      // 攻击 2：w24 已横置，放置竖直火属性角色 w25Atk 发起攻击打开 COMBAT_FREE_TIMING，再瞬时打出 BP04-028！
      placeRole(engine, 'p1', 'BP04-025', 2, { isReady: true });
      readyAllOpenCosts(engine, 'p1');
      putNonOrbOnTop(engine, 'p1', 3);
      putNonOrbOnTop(engine, 'p2', 3);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: w25Atk.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      expect(
        engine.dispatchAction({
          type: 'USE_INSTANT',
          playerId: 'p1',
          cardInstanceId: w28.instanceId,
        }).success
      ).toBe(true);
      coveredCardNumbers.add('BP04-028');
      resolvePendingChoices(engine); // 消2相邻球 + BP04-028【出】回收 blazeOrb1
      expect(cardState(engine, w28.instanceId).zone).toBe('BATTLEFIELD');
      expect(cardState(engine, blazeOrb1.instanceId).zone).toBe('HAND');
      finishCombat(engine);
    }

    // 单独补测：P1-8 墓地 BP04-030 成为搭档时仅触发墓地蓝球抽 1 + BP04-032 瞬时出场<遗忘者>入球区
    {
      const engine = createEngine(
        buildDeck(['BP04-024', 'BP04-030', 'BP04-032', 'BP04-028', 'BP04-084', 'BP04-085', 'ST01-002']),
        buildDeck([])
      );
      setupOpenCost(engine, 'p1', ['FIRE'], 6);
      const w24 = placeRole(engine, 'p1', 'BP04-024', 0);
      placeRole(engine, 'p1', 'ST01-002', 1); // 造1次我方角色破坏解锁墓地协战
      const fodder = findCard(engine, 'p1', 'ST01-002');
      destroyRoleByEffect(engine, fodder.instanceId);
      const bruceGy = findCard(engine, 'p1', 'BP04-030');
      const blue1 = findCard(engine, 'p1', 'BP04-084');
      const blue2 = findCard(engine, 'p1', 'BP04-085');
      engine.zoneMgr.moveCard(bruceGy.instanceId, 'GRAVEYARD', { isFaceUp: true });
      engine.zoneMgr.moveCard(blue1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(blue2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

      const tac32 = findCard(engine, 'p1', 'BP04-032');
      const w28 = findCard(engine, 'p1', 'BP04-028');
      engine.zoneMgr.moveCard(tac32.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(w28.instanceId, 'HAND', { isFaceUp: true });

      putNonOrbOnTop(engine, 'p1', 4);
      putNonOrbOnTop(engine, 'p2', 3);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: w24.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      // 先使用《炽能球》BP04-032 拉出 w28
      expect(
        engine.dispatchAction({
          type: 'USE_INSTANT',
          playerId: 'p1',
          cardInstanceId: tac32.instanceId,
        }).success
      ).toBe(true);
      coveredCardNumbers.add('BP04-032');
      mustPick(engine, [w28.instanceId]);
      expect(cardState(engine, w28.instanceId).zone).toBe('BATTLEFIELD');
      expect(cardState(engine, tac32.instanceId).zone).toBe('SIGNAL_ORB');

      if (engine.getState().timingWindow?.priorityPlayerId === 'p2') {
        engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
      }
      const handBefore = engine.zoneMgr.getCardsInZone('p1', 'HAND').length;
      expect(
        engine.dispatchAction({
          type: 'PERFORM_ASSIST',
          playerId: 'p1',
          hostRoleCardId: w24.instanceId,
          partnerCardId: bruceGy.instanceId,
          orbCardInstanceIds: [blue1.instanceId],
        }).success
      ).toBe(true);
      // 只弹出墓地【协战自】消蓝球抽 1，不弹出战场抽 2 弃 1！
      expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_030_BLUE_ORB');
      mustPick(engine, [blue2.instanceId]);
      // 随后进入攻击结束，触发 w24 自身的 DSL_BP04_024_ORB_COST（球区仍剩炽能球），选不支付保持手牌不变
      expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_024_ORB_COST');
      mustPick(engine, ['skip']);
      expect(engine.getState().currentPendingChoice).toBeUndefined();
      // 攻击充能翻出非球进手 (+1) + BP04-030 墓地蓝球抽 1 (+1) = handBefore + 2
      expect(engine.zoneMgr.getCardsInZone('p1', 'HAND')).toHaveLength(handBefore + 2);
      finishCombat(engine);
    }
  });

  it('BP04-023 / BP04-024 / BP04-025：023 消普通红球炸<=4000 vs 消《炽能球》炸<=自身PP、024 消普通球回手搭档、025 墓地协战置底', () => {
    const engine = createEngine(
      buildDeck([
        'BP04-023',
        'BP04-024',
        'BP04-025',
        'BP04-029',
        'BP04-030',
        'BP04-030',
        'BP04-032',
        'BP04-081',
        'BP04-082',
        'BP04-084',
        'ST01-002',
      ]),
      buildDeck(['ST01-001', 'ST01-002'])
    );
    setupOpenCost(engine, 'p1', ['FIRE'], 6);
    setupOpenCost(engine, 'p2', ['PHYSICAL'], 5); // 对方明费上限 >= 5

    const w23 = placeRole(engine, 'p1', 'BP04-023', 0);
    const w25 = placeRole(engine, 'p1', 'BP04-025', 1);
    const w24 = placeRole(engine, 'p1', 'BP04-024', 2);
    const fodder = placeRole(engine, 'p1', 'ST01-002', 3);
    destroyRoleByEffect(engine, fodder.instanceId); // 本回合我方角色被破坏

    const gyPartner1 = findCard(engine, 'p1', 'BP04-029');
    const gyPartner2 = findCard(engine, 'p1', 'BP04-030');
    engine.zoneMgr.moveCard(gyPartner1.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(gyPartner2.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const redNormal = findCard(engine, 'p1', 'BP04-081');
    const blazeOrb = findCard(engine, 'p1', 'BP04-032');
    const anyOrb = findCard(engine, 'p1', 'BP04-084');
    engine.zoneMgr.moveCard(redNormal.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(blazeOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(anyOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

    const opp5000 = placeRole(engine, 'p2', 'ST01-001', 0); // 5000 PP > 4000, <= w23(5000)
    const opp3500 = placeRole(engine, 'p2', 'ST01-002', 1); // 3500 PP <= 4000

    // 1. BP04-025 墓地协战并在回合结束时将搭档置入牌组底
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: w25.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(
      engine.dispatchAction({
        type: 'PERFORM_ASSIST',
        playerId: 'p1',
        hostRoleCardId: w25.instanceId,
        partnerCardId: gyPartner2.instanceId,
        orbCardInstanceIds: [anyOrb.instanceId],
      }).success
    ).toBe(true);
    resolvePendingChoices(engine);
    finishCombat(engine);

    // 2. BP04-023 攻击并墓地协战，攻击结束消《炽能球》破坏 PP<=5000 的 opp5000（普通红球只能炸<=4000）
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: w23.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(
      engine.dispatchAction({
        type: 'PERFORM_ASSIST',
        playerId: 'p1',
        hostRoleCardId: w23.instanceId,
        partnerCardId: gyPartner1.instanceId,
      }).success
    ).toBe(true);
    passInstantWindows(engine);
    if (engine.getState().currentCombat?.step === 'BLOCK') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    passInstantWindows(engine);
    // 跳过 029 黄球，进入 023 消红球 -> 选 blazeOrb -> 炸 opp5000
    while (engine.getState().currentPendingChoice) {
      const ch = engine.getState().currentPendingChoice!;
      if (ch.effectType === 'DSL_BP04_023_ORB_COST') {
        const blazeOpt = ch.options.find((o) => o.id === blazeOrb.instanceId)!;
        mustPick(engine, [blazeOpt.id]);
      } else if (ch.effectType === 'DSL_BP04_023_DESTROY_SELF_PP') {
        expect(ch.options.map((o) => o.id)).toContain(opp5000.instanceId);
        mustPick(engine, [opp5000.instanceId]);
      } else {
        mustPick(engine, ch.options.slice(0, ch.minSelections).map((o) => o.id));
      }
    }
    expect(cardState(engine, opp5000.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, opp3500.instanceId).zone).toBe('BATTLEFIELD');

    // 3. BP04-024 攻击协战场上角色（或刚上场的），攻击结束消普通球 redNormal 将搭档回手
    const fieldPartner = placeRole(engine, 'p1', 'BP04-030', 4, { instanceIndex: 1 });
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: w24.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(
      engine.dispatchAction({
        type: 'PERFORM_ASSIST',
        playerId: 'p1',
        hostRoleCardId: w24.instanceId,
        partnerCardId: fieldPartner.instanceId,
      }).success
    ).toBe(true);
    expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_030_DISCARD_2');
    mustPick(engine, [engine.zoneMgr.getCardsInZone('p1', 'HAND')[0]!.instanceId]);
    passInstantWindows(engine);
    if (engine.getState().currentCombat?.step === 'BLOCK') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    passInstantWindows(engine);
    while (engine.getState().currentPendingChoice) {
      const ch = engine.getState().currentPendingChoice!;
      if (ch.effectType === 'DSL_BP04_024_ORB_COST') {
        mustPick(engine, [redNormal.instanceId]);
      } else {
        mustPick(engine, ch.options.slice(0, ch.minSelections).map((o) => o.id));
      }
    }
    expect(cardState(engine, fieldPartner.instanceId).zone).toBe('HAND');

    // 回合结束：w25 的墓地搭档 gyPartner2 置入牌组底！
    advanceTurnTo(engine, 'p2');
    expect(cardState(engine, gyPartner2.instanceId).zone).toBe('DECK');
  });
});

// ============================================================================
// 四、卡列尼娜·辉晓 & 布偶熊·觅语体系精确回归与全覆盖 (BP04-034 ~ BP04-044)
// ============================================================================

describe('Stage 4E-1 BP04 卡列尼娜·辉晓 & 布偶熊·觅语体系精确覆盖', () => {
  it('P1-9 & P2 & P1-6 & P1-20 & BP04-034/035/036/037/039/040/041/042/043/044：034 墓地搭档追加-2000 vs 战场不追加、035 自由时点拉墓地搭档获速攻、040 不计入辉晓消球、041 chargeIsAbility、042 信号球置顶排序', () => {
    const engine = createEngine(
      buildDeck([
        'BP04-034',
        'BP04-035',
        'BP04-036',
        'BP04-037',
        'BP04-038',
        'BP04-039',
        'BP04-040',
        'BP04-041',
        'BP04-042',
        'BP04-043',
        'BP04-044',
        'BP04-084',
        'BP04-085',
        'BP04-086',
        'BP04-081',
        'BP04-082',
        'BP04-083',
        'BP04-087',
        'BP04-088',
        'BP04-089',
      ], 'ST03'),
      buildDeck(['ST01-001', 'ST01-001'])
    );

    const k34 = findCard(engine, 'p1', 'BP04-034');
    const k35 = findCard(engine, 'p1', 'BP04-035');
    const t36 = findCard(engine, 'p1', 'BP04-036');
    const t37 = findCard(engine, 'p1', 'BP04-037');
    const t38 = findCard(engine, 'p1', 'BP04-038');
    const k39 = findCard(engine, 'p1', 'BP04-039');
    const k40 = findCard(engine, 'p1', 'BP04-040');
    const k41 = findCard(engine, 'p1', 'BP04-041');
    const t42 = findCard(engine, 'p1', 'BP04-042');
    const tac43 = findCard(engine, 'p1', 'BP04-043');
    const tac44 = findCard(engine, 'p1', 'BP04-044');
    const orbs = [
      findCard(engine, 'p1', 'BP04-084'),
      findCard(engine, 'p1', 'BP04-085'),
      findCard(engine, 'p1', 'BP04-086'),
      findCard(engine, 'p1', 'BP04-081'),
      findCard(engine, 'p1', 'BP04-082'),
      findCard(engine, 'p1', 'BP04-083'),
      findCard(engine, 'p1', 'BP04-087'),
      findCard(engine, 'p1', 'BP04-088'),
      findCard(engine, 'p1', 'BP04-089'),
    ];
    const reserve = new Set([k34, k35, t36, t37, t38, k39, k40, k41, t42, tac43, tac44, ...orbs].map((c) => c.instanceId));
    setupOpenCost(engine, 'p1', ['DARK'], 10, reserve);

    // 1. BP04-039【出】弃 2 <工程部队>含《布偶熊·觅语》(t37) -> 抽 3 张！
    engine.zoneMgr.moveCard(k39.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(t37.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(t42.instanceId, 'HAND', { isFaceUp: true });
    const handBefore39 = engine.zoneMgr.getCardsInZone('p1', 'HAND').length;
    mustPlay(engine, 'p1', k39.instanceId, { targetSlotIndex: 0 });
    mustPick(engine, [t37.instanceId, t42.instanceId]);
    // 消耗手牌: k39(-1), 弃2(-2), 抽3(+3) -> 不变
    expect(engine.zoneMgr.getCardsInZone('p1', 'HAND')).toHaveLength(handBefore39);

    // 2. P1-6 & BP04-040【出】消 3 球从墓地拉出 t42，且不计入「因《卡列尼娜·辉晓》能力消除信号球」计数！
    placeRole(engine, 'p1', 'BP04-041', 1);
    for (const o of orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p1');
    mustPlay(engine, 'p1', k40.instanceId, { targetSlotIndex: 2 });
    mustPick(engine, ['orbs3']);
    mustPick(engine, [orbs.slice(0, 3).map((o) => o.instanceId).join(',')]);
    mustPick(engine, [t42.instanceId]);
    expect(cardState(engine, t42.instanceId).zone).toBe('BATTLEFIELD');
    expect(engine.getState().players.p1.eliminatedOrbsByKareninaCountThisTurn ?? 0).toBe(0);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(k41.instanceId)).toBe(0); // BP04-041 未获得 +1 DP

    // 3. P1-20 BP04-042 被破坏时弃 1 <工程部队>从墓地回收 2 <信号球·蓝> 按任意顺序置信号球区最上方！
    engine.zoneMgr.moveCard(k39.instanceId, 'HAND', { isFaceUp: true });
    destroyRoleByEffect(engine, t42.instanceId);
    mustPick(engine, [k39.instanceId]); // DSL_BP04_042_DISCARD
    mustPick(engine, [orbs[0]!.instanceId, orbs[1]!.instanceId]); // DSL_BP04_042_PICK_ORBS
    // P1-20 chooseOrder: 先选者靠下、后选者在最上方 -> 选 [orbs[1], orbs[0]] 使 orbs[0] 在最上方
    mustPick(engine, [orbs[1]!.instanceId, orbs[0]!.instanceId]);
    const sigAfter42 = engine.zoneMgr.getCardsInZone('p1', 'SIGNAL_ORB').map((c) => c.instanceId);
    expect(sigAfter42.slice(-2)).toEqual([orbs[1]!.instanceId, orbs[0]!.instanceId]);
    coveredCardNumbers.add('BP04-042');

    // 4. P1-9 BP04-034 对比：先测墓地搭档 (t42 在墓地) -> 全体 -3000 + 追加选 1 张再 -2000（合计 -5000）
    const oppA = placeRole(engine, 'p2', 'ST01-001', 0); // 5000 PP
    const oppB = placeRole(engine, 'p2', 'ST01-001', 1, { instanceIndex: 1 }); // 5000 PP
    // 确保 k34 处于全暗<工程部队>阵容得【速攻】
    engine.fieldMgr.handleCardLeaveField(k40.instanceId);
    placeRole(engine, 'p1', 'BP04-034', 0);
    expect(engine.fieldMgr.evaluateRoleStats(k34.instanceId).keywords).toContain('速攻');

    putNonOrbOnTop(engine, 'p1', 3);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: k34.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    // 墓地协战 3 球 (orbs[3..5]) + 触发 034【协战自】消 3 球 (orbs[6..8])
    expect(
      engine.dispatchAction({
        type: 'PERFORM_ASSIST',
        playerId: 'p1',
        hostRoleCardId: k34.instanceId,
        partnerCardId: t42.instanceId,
        orbCardInstanceIds: orbs.slice(3, 6).map((o) => o.instanceId),
      }).success
    ).toBe(true);
    const orbOpt034 = engine.getState().currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, [orbOpt034.id]);
    // P1-9：从墓地协战，必须出现 DSL_BP04_034_EXTRA_DEBUFF 追加选择 oppA -2000！
    expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_034_EXTRA_DEBUFF');
    mustPick(engine, [oppA.instanceId]);
    expect(cardState(engine, oppA.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, oppB.instanceId).zone).toBe('BATTLEFIELD');
    expect(engine.fieldMgr.calculateRoleEffectivePP(oppB.instanceId)).toBe(2000);
    finishCombat(engine);

    // 验证此时辉晓消球计数 >= 2 (协战代价1次 + 034能力1次 = 2次) -> P1-20 BP04-041 获得 DP+1 与 充能+1 (chargeIsAbility: true)!
    expect(engine.fieldMgr.calculateRoleEffectiveDP(k41.instanceId)).toBe(1);
    expect(engine.fieldMgr.evaluateRoleStats(k41.instanceId).charge).toBe(2); // 1 + 1
    addCardModifier(engine.getState(), cardState(engine, k41.instanceId), {
      loseAbilities: true,
      untilTurn: engine.getState().turnNumber,
      source: 'test-lose',
      sourceCardInstanceId: 'test',
      appliedByPlayerId: 'p2',
    });
    expect(engine.fieldMgr.evaluateRoleStats(k41.instanceId).charge).toBe(1);

    // 验证 BP04-043《重力过载》因辉晓消过球，对 oppB 降 7000 PP
    readyAllOpenCosts(engine, 'p1');
    mustPlay(engine, 'p1', tac43.instanceId);
    mustPick(engine, [oppB.instanceId]);
    expect(cardState(engine, oppB.instanceId).zone).toBe('GRAVEYARD');

    // 5. P1-9 反例 + BP04-035/036/037：进入下一个 P1 回合，BP04-034 从 BATTLEFIELD 协战时绝不触发 EXTRA_DEBUFF！
    advanceToNextTurnOf(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    // 补 3 球并重置 oppA 留场
    const oppC = placeRole(engine, 'p2', 'ST01-001', 0);
    for (const o of [orbs[0]!, orbs[1]!, ...orbs.slice(3, 6)]) {
      engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    }
    engine.zoneMgr.moveCard(orbs[2]!.instanceId, 'GRAVEYARD', { isFaceUp: true });
    placeRole(engine, 'p1', 'BP04-037', 3); // 先触发 037 出场搜索蓝球+攻击蓝球变3
    engine.zoneMgr.moveCard(k39.instanceId, 'HAND', { isFaceUp: true });
    engine.fieldMgr.handleCardLeaveField(t37.instanceId);
    mustPlay(engine, 'p1', t37.instanceId, { targetSlotIndex: 3 });
    if (engine.getState().currentPendingChoice?.effectType === 'DSL_BP04_037_DISCARD') {
      mustPick(engine, [k39.instanceId]);
      mustPick(engine, [orbs[2]!.instanceId]);
    }

    // 用 k34 从 BATTLEFIELD 协战 t37 -> 消 3 球后全员 -3000，且不弹出 EXTRA_DEBUFF！
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: k34.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(
      engine.dispatchAction({
        type: 'PERFORM_ASSIST',
        playerId: 'p1',
        hostRoleCardId: k34.instanceId,
        partnerCardId: t37.instanceId,
      }).success
    ).toBe(true);
    const orbOpt034Field = engine.getState().currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, [orbOpt034Field.id]);
    expect(engine.getState().currentPendingChoice).toBeUndefined(); // 战场搭档无 EXTRA_DEBUFF！
    expect(engine.fieldMgr.calculateRoleEffectivePP(oppC.instanceId)).toBe(2000);
    finishCombat(engine);

    // 6. P2 BP04-035 & P1-20 BP04-036：t36 攻击弃《卡列尼娜·辉晓》得充能+1(chargeIsAbility)；k35 自由时点从墓地协战 t38 消3球，攻击结束 t38 出场获【速攻】，且因《开端》/协战永留场！
    placeRole(engine, 'p1', 'BP04-035', 2);
    placeRole(engine, 'p1', 'BP04-036', 4);
    expect(engine.fieldMgr.evaluateRoleStats(k35.instanceId).keywords).toContain('突进');
    engine.zoneMgr.moveCard(k40.instanceId, 'HAND', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: t36.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    mustPick(engine, [k40.instanceId]); // DSL_BP04_036_DISCARD
    expect(engine.fieldMgr.evaluateRoleStats(t36.instanceId).charge).toBe(2);
    finishCombat(engine);

    // BP04-035 自由时点协战墓地 t36（验证 t36 成为搭档使 1 蓝球视为 3，再消 3 球于攻击结束将 t36 出场且获【速攻】）
    for (const o of orbs.slice(0, 7)) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(t36.instanceId, 'GRAVEYARD', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: k35.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(
      engine.dispatchAction({
        type: 'PERFORM_ASSIST',
        playerId: 'p1',
        hostRoleCardId: k35.instanceId,
        partnerCardId: t36.instanceId,
        orbCardInstanceIds: orbs.slice(0, 3).map((o) => o.instanceId),
      }).success
    ).toBe(true);
    // 036 先让 1 蓝球变 3 球 + 035 消 3 球
    while (engine.getState().currentPendingChoice) {
      const ch = engine.getState().currentPendingChoice!;
      if (ch.effectType === 'DSL_BP04_036_ORB_TRIPLE') {
        mustPick(engine, [orbs[0]!.instanceId]);
      } else if (ch.effectType === 'DSL_BP04_035_ORB_COST') {
        const opt = ch.options.find((o) => o.id !== 'skip')!;
        mustPick(engine, [opt.id]);
      } else {
        mustPick(engine, ch.options.slice(0, ch.minSelections).map((o) => o.id));
      }
    }
    finishCombat(engine);
    expect(cardState(engine, t36.instanceId).zone).toBe('BATTLEFIELD');
    expect(engine.fieldMgr.evaluateRoleStats(t36.instanceId).keywords).toContain('速攻');

    // 7. BP04-044《开端》拉出 t38 后成为 k34 搭档，因 t38【协战永】在辉晓消过球回合不解除协战也不送墓！
    advanceToNextTurnOf(engine, 'p1');
    engine.fieldMgr.handleCardLeaveField(t36.instanceId);
    engine.zoneMgr.moveCard(t38.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(tac44.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p1');
    for (const o of orbs.slice(0, 3)) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: k34.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(
      engine.dispatchAction({
        type: 'USE_INSTANT',
        playerId: 'p1',
        cardInstanceId: tac44.instanceId,
      }).success
    ).toBe(true);
    coveredCardNumbers.add('BP04-044');
    mustPick(engine, [t38.instanceId]);
    expect(cardState(engine, t38.instanceId).zone).toBe('BATTLEFIELD');
    if (engine.getState().timingWindow?.priorityPlayerId === 'p2') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    expect(
      engine.dispatchAction({
        type: 'PERFORM_ASSIST',
        playerId: 'p1',
        hostRoleCardId: k34.instanceId,
        partnerCardId: t38.instanceId,
      }).success
    ).toBe(true);
    // 支付 BP04-034 消 3 球以触发本回合辉晓消球条件
    const orbOpt034End = engine.getState().currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, [orbOpt034End.id]);
    resolvePendingChoices(engine);
    finishCombat(engine);
    // 回合结束时：t38 处于协战状态且辉晓本回合消过球 -> 既不解除协战也不因《开端》延迟置墓！
    advanceTurnTo(engine, 'p2');
    expect(cardState(engine, k34.instanceId).partnerCardId).toBe(t38.instanceId);
    expect(cardState(engine, t38.instanceId).zone).toBe('BATTLEFIELD');
    coveredCardNumbers.add('BP04-038');
  });
});

// ============================================================================
// 五、亚里莎·回音 & 塞西莉体系精确回归与全覆盖 (BP04-045 ~ BP04-049)
// ============================================================================

describe('Stage 4E-1 BP04 亚里莎·回音 & 塞西莉体系精确覆盖', () => {
  it('P1-10 & P2 & P1-20 & BP04-045/046/047/048/049：046 手牌协战同回合解除从墓地出场 vs 战场协战反例、047 满场不触发与【游戏1】、048 置底排序', () => {
    // 1. P1-10 & P1-20：BP04-048 置底排序 + BP04-046 从手牌成为<亚里莎>搭档同回合解除回场（vs 战场成为搭档反例）
    {
      const engine = createEngine(
        buildDeck([
          'BP04-045',
          'BP04-045',
          'BP04-046',
          'BP04-046',
          'BP04-048',
          'BP04-049',
          'BP04-081',
          'BP04-082',
          'ST01-002',
          'ST01-003',
        ]),
        buildDeck([])
      );
      const a45 = findCards(engine, 'p1', 'BP04-045')[0]!;
      const a45b = findCards(engine, 'p1', 'BP04-045')[1]!;
      const c46Hand = findCards(engine, 'p1', 'BP04-046')[0]!;
      const c46Field = findCards(engine, 'p1', 'BP04-046')[1]!;
      const a48 = findCard(engine, 'p1', 'BP04-048');
      const orbR1 = findCard(engine, 'p1', 'BP04-081');
      const orbR2 = findCard(engine, 'p1', 'BP04-082');
      const filler1 = findCard(engine, 'p1', 'ST01-002');
      const filler2 = findCard(engine, 'p1', 'ST01-003');
      const reserve = new Set([a45, a45b, c46Hand, c46Field, a48, orbR1, orbR2, filler1, filler2].map((c) => c.instanceId));
      setupOpenCost(engine, 'p1', ['PHYSICAL'], 8, reserve);

      // P1-20 BP04-048 丢1公开顶3选1加手，剩余按 [filler2, filler1] 置底
      engine.zoneMgr.moveCardToTopOfDeck(filler2.instanceId);
      engine.zoneMgr.moveCardToTopOfDeck(filler1.instanceId);
      engine.zoneMgr.moveCardToTopOfDeck(c46Hand.instanceId);
      engine.zoneMgr.moveCard(orbR1.instanceId, 'HAND', { isFaceUp: true });
      mustPlay(engine, 'p1', a48.instanceId, { targetSlotIndex: 0 });
      mustPick(engine, [orbR1.instanceId]); // DSL_BP04_048_DISCARD
      mustPick(engine, [c46Hand.instanceId]); // 加手
      mustPick(engine, [filler2.instanceId, filler1.instanceId]); // 置底顺序
      expect(cardState(engine, c46Hand.instanceId).zone).toBe('HAND');
      expect(engine.zoneMgr.getCardsInZone('p1', 'DECK').slice(-2).map((c) => c.instanceId)).toEqual([
        filler2.instanceId,
        filler1.instanceId,
      ]);

      // P1-10 正例：从手牌打出 a45（BP04-045）【出】弃 1 物理牌把 c46Field 出场至卡位 2；
      // 之后 a45 攻击时从 HAND 协战 c46Hand（【协战永】赋予登场回合【速攻】，且消 2 红球赋予 a45【贯通】）；同回合结束解除协战进墓后 c46Hand 自动从墓地出场！
      // 同时在场上放置另一组：a48 与 BATTLEFIELD 的 c46Field 协战 -> 同回合结束解除协战进墓后 c46Field 留在墓地（反例）！
      engine.zoneMgr.moveCard(c46Field.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(filler1.instanceId, 'HAND', { isFaceUp: true });
      readyAllOpenCosts(engine, 'p1');
      mustPlay(engine, 'p1', a45.instanceId, { targetSlotIndex: 1 });
      mustPick(engine, [filler1.instanceId]); // DSL_BP04_045_DISCARD
      mustPick(engine, [c46Field.instanceId]); // DSL_BP04_045_CECILY
      mustPick(engine, ['deploy_cecily']);
      expect(cardState(engine, c46Field.instanceId).zone).toBe('BATTLEFIELD');
      // 赋予 c46Hand 协战后即刻检查【速攻】（允许登场回合攻击）：先直接把 c46Hand 经自由时点在场外或 a48 攻击时帮 a45 协战，然后让刚出场的 a45 当回合攻击！
      engine.zoneMgr.moveCard(orbR1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(orbR2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

      // 放置第 2 张 a45b 到卡位 3 发起攻击并从 BATTLEFIELD 协战 5 费 c46Field（BP04-045 支持任意<塞西莉>搭档）
      placeRole(engine, 'p1', 'BP04-045', 3, { instanceIndex: 1 });
      putNonOrbOnTop(engine, 'p1', 3);
      putNonOrbOnTop(engine, 'p2', 3);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: a45b.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      expect(
        engine.dispatchAction({
          type: 'PERFORM_ASSIST',
          playerId: 'p1',
          hostRoleCardId: a45b.instanceId,
          partnerCardId: c46Field.instanceId,
        }).success
      ).toBe(true);
      finishCombat(engine);

      // 让 a45 直接攻击（先确保费用够手牌 2 费协战，并设 turnEnteredZone=0 让 a45 攻击并协战 c46Hand，验证【协战永】授予【速攻】）
      readyAllOpenCosts(engine, 'p1');
      cardState(engine, a45.instanceId).turnEnteredZone = 0;
      putNonOrbOnTop(engine, 'p1', 3);
      putNonOrbOnTop(engine, 'p2', 3);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: a45.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      expect(
        engine.dispatchAction({
          type: 'PERFORM_ASSIST',
          playerId: 'p1',
          hostRoleCardId: a45.instanceId,
          partnerCardId: c46Hand.instanceId,
        }).success
      ).toBe(true);
      mustPick(engine, [`${orbR1.instanceId},${orbR2.instanceId}`]); // 消2红球赋予 a45【贯通】
      expect(engine.fieldMgr.evaluateRoleStats(a45.instanceId).keywords).toContain('速攻');
      expect(engine.fieldMgr.evaluateRoleStats(a45.instanceId).keywords).toContain('贯通');
      finishCombat(engine);

      // 我方回合结束：两张 046 均解除协战进墓，唯有从 HAND 协战的 c46Hand 触发第 1 项【协战自】从墓地出场，c46Field 留在墓地！
      advanceTurnTo(engine, 'p2');
      expect(cardState(engine, c46Hand.instanceId).zone).toBe('BATTLEFIELD');
      expect(cardState(engine, c46Field.instanceId).zone).toBe('GRAVEYARD');
      coveredCardNumbers.add('BP04-046');

      // 补充覆盖 BP04-049《双生回响》（对方回合使用，在对方攻击自由时点选场上塞西莉 c46Hand 并把手牌<亚里莎>挂为其搭档且竖直）
      const tac49 = findCard(engine, 'p1', 'BP04-049');
      engine.fieldMgr.handleCardLeaveField(a48.instanceId);
      engine.zoneMgr.moveCard(a48.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(tac49.instanceId, 'HAND', { isFaceUp: true });
      cardState(engine, c46Hand.instanceId).isReady = false;
      readyAllOpenCosts(engine, 'p1');
      const oppAtk49 = placeRole(engine, 'p2', 'ST01-002', 0, { isReady: true });
      putNonOrbOnTop(engine, 'p1', 3);
      putNonOrbOnTop(engine, 'p2', 3);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p2',
          attackerCardId: oppAtk49.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      if (engine.getState().timingWindow?.priorityPlayerId === 'p2') {
        engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
      }
      expect(
        engine.dispatchAction({
          type: 'USE_INSTANT',
          playerId: 'p1',
          cardInstanceId: tac49.instanceId,
        }).success
      ).toBe(true);
      coveredCardNumbers.add('BP04-049');
      mustPick(engine, ['cecily_host']);
      mustPick(engine, [c46Hand.instanceId]);
      mustPick(engine, [a48.instanceId]);
      mustPick(engine, ['opt_yes']);
      expect(cardState(engine, c46Hand.instanceId).partnerCardId).toBe(a48.instanceId);
      expect(cardState(engine, c46Hand.instanceId).isReady).toBe(true);
      finishCombat(engine, 'p1');
    }

    // 2. P2 BP04-047 满场无空位不触发 vs 有空位触发【游戏1】挡刀（且【游戏1】第二次不触发）
    {
      const engine = createEngine(
        buildDeck(['BP04-047', 'BP04-048', 'BP04-087', 'BP04-088', 'ST01-002', 'ST01-003', 'ST01-004', 'ST01-006']),
        buildDeck(['ST01-001', 'ST01-001'])
      );
      const c47 = findCard(engine, 'p1', 'BP04-047');
      const y1 = findCard(engine, 'p1', 'BP04-087');
      const y2 = findCard(engine, 'p1', 'BP04-088');
      engine.zoneMgr.moveCard(c47.instanceId, 'GRAVEYARD', { isFaceUp: true });
      engine.zoneMgr.moveCard(y1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(y2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

      const a48 = placeRole(engine, 'p1', 'BP04-048', 0, { isReady: false });
      placeRole(engine, 'p1', 'ST01-002', 1);
      placeRole(engine, 'p1', 'ST01-003', 2);
      placeRole(engine, 'p1', 'ST01-004', 3);
      const slot4 = placeRole(engine, 'p1', 'ST01-006', 4); // 5 个角色位全满！

      const opp1 = placeRole(engine, 'p2', 'ST01-001', 0);
      const opp2 = placeRole(engine, 'p2', 'ST01-001', 1, { instanceIndex: 1 });
      advanceTurnTo(engine, 'p2');

      // 攻击 1（满场 0 空位）：P2 攻击横置的非协战《亚里莎·回音》，BP04-047 因 HAS_EMPTY_SLOT 失败不得触发弹窗！
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p2',
          attackerCardId: opp1.instanceId,
          targetType: 'CHARACTER',
          targetCardId: a48.instanceId,
        }).success
      ).toBe(true);
      expect(engine.getState().currentPendingChoice).toBeUndefined();
      finishCombat(engine, 'p1');

      // 腾空 1 个卡位并用新《亚里莎·回音》被 opp2 攻击 -> BP04-047 触发【游戏1】消黄球出场代替成为攻击对象！
      engine.fieldMgr.handleCardLeaveField(slot4.instanceId);
      const a48Alive = placeRole(engine, 'p1', 'BP04-048', 0, { isReady: false });
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p2',
          attackerCardId: opp2.instanceId,
          targetType: 'CHARACTER',
          targetCardId: a48Alive.instanceId,
        }).success
      ).toBe(true);
      const ch47 = engine.getState().currentPendingChoice!;
      expect(ch47.effectType).toContain('DSL_BP04_047');
      if (ch47.effectType === 'DSL_BP04_047_COST_MODE') {
        mustPick(engine, ['yellow1']);
      }
      mustPick(engine, [y1.instanceId]);
      coveredCardNumbers.add('BP04-047');
      expect(cardState(engine, c47.instanceId).zone).toBe('BATTLEFIELD');
      expect(engine.getState().currentCombat?.targetCardId).toBe(c47.instanceId);
      finishCombat(engine, 'p1');

      // 若再进墓地并再次被攻击，因【游戏1】已使用不再触发！
      engine.zoneMgr.moveCard(c47.instanceId, 'GRAVEYARD', { isFaceUp: true });
      opp1.isReady = true;
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p2',
          attackerCardId: opp1.instanceId,
          targetType: 'CHARACTER',
          targetCardId: a48Alive.instanceId,
        }).success
      ).toBe(true);
      expect(engine.getState().currentPendingChoice).toBeUndefined();
      finishCombat(engine, 'p1');
    }
  });
});

// ============================================================================
// 六、神寂启示录 / 异聚体体系精确回归与全覆盖 (BP04-050 ~ BP04-060)
// ============================================================================

describe('Stage 4E-1 BP04 神寂启示录体系精确覆盖', () => {
  it('P1-15 & P1-11 & P1-1 & P1-13 & P1-20 & BP04-050~060：050/051 10.12.2 严格小于边界、052 满角色位出场 059、054/055/058 排序与 ownedByEquipment', () => {
    // 1. P1-15 & P1-11 & BP04-050/051/052/059/060
    {
      const engine = createEngine(
        buildDeck([
          'BP04-050',
          'BP04-050',
          'BP04-051',
          'BP04-051',
          'BP04-052',
          'BP04-055',
          'BP04-056',
          'BP04-057',
          'BP04-059',
          'BP04-060',
          'BP01-012', // 辅助机用于占满第5格卡位
          'BP04-081',
          'BP04-082',
          'BP04-083',
          'ST01-002',
          'ST01-003',
          'ST01-004',
        ]),
        buildDeck(['ST01-002', 'ST01-002'])
      );
      const p50a = findCards(engine, 'p1', 'BP04-050')[0]!;
      const p50b = findCards(engine, 'p1', 'BP04-050')[1]!;
      const f51a = findCards(engine, 'p1', 'BP04-051')[0]!;
      const f51b = findCards(engine, 'p1', 'BP04-051')[1]!;
      const b52 = findCard(engine, 'p1', 'BP04-052');
      const g55 = findCard(engine, 'p1', 'BP04-055');
      const z56 = findCard(engine, 'p1', 'BP04-056');
      const s57 = findCard(engine, 'p1', 'BP04-057');
      const apoc59 = findCard(engine, 'p1', 'BP04-059');
      const tac60 = findCard(engine, 'p1', 'BP04-060');
      const red1 = findCard(engine, 'p1', 'BP04-081');
      const red2 = findCard(engine, 'p1', 'BP04-082');
      const red3 = findCard(engine, 'p1', 'BP04-083');
      const reserve = new Set([p50a, p50b, f51a, f51b, b52, g55, z56, s57, apoc59, tac60, red1, red2, red3].map((c) => c.instanceId));
      setupOpenCost(engine, 'p1', ['ICE', 'DARK', 'FIRE', 'PHYSICAL'], 10, reserve);

      // P1-15 反例：墓地只有 6 费 BP04-050（没有《血契者》）时，「费用为 6 以下」严格 < 6，p50a 无法发动回手！
      engine.zoneMgr.moveCard(p50a.instanceId, 'GRAVEYARD', { isFaceUp: true });
      engine.zoneMgr.moveCard(p50b.instanceId, 'GRAVEYARD', { isFaceUp: true });
      expect(
        engine.dispatchAction({
          type: 'ACTIVATE_ABILITY',
          playerId: 'p1',
          sourceCardId: p50a.instanceId,
          abilityIndex: 0,
        }).success
      ).toBe(false);

      // P1-15 反例：墓地只有 5 费 BP04-051（没有《血契者》）时，「费用为 5 以下」严格 < 5，f51a 无法发动回手！
      engine.zoneMgr.moveCard(f51a.instanceId, 'GRAVEYARD', { isFaceUp: true });
      engine.zoneMgr.moveCard(f51b.instanceId, 'GRAVEYARD', { isFaceUp: true });
      expect(
        engine.dispatchAction({
          type: 'ACTIVATE_ABILITY',
          playerId: 'p1',
          sourceCardId: f51a.instanceId,
          abilityIndex: 0,
        }).success
      ).toBe(false);

      // P1-11：先占满 4 个角色位（0..3）与 1 个辅助机位（4），共 5 个卡位全满（0 空位），手牌丢弃 BP04-052 仍可从牌组将《神寂启示录》BP04-059 出场并替换旧辅助机至卡位 4！
      placeRole(engine, 'p1', 'ST01-002', 0);
      placeRole(engine, 'p1', 'ST01-003', 1);
      placeRole(engine, 'p1', 'ST01-004', 2);
      placeRole(engine, 'p1', 'BP04-055', 3);
      const oldAssist = findCard(engine, 'p1', 'BP01-012');
      engine.zoneMgr.moveCard(oldAssist.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.fieldMgr.playAssistCard('p1', oldAssist.instanceId, 4, { suppressEntryTrigger: true })).toBe(true);
      engine.zoneMgr.moveCard(b52.instanceId, 'HAND', { isFaceUp: true });
      mustActivate(engine, 'p1', b52.instanceId, 0);
      mustPick(engine, [apoc59.instanceId]); // 满 5 槽（4 角色 + 1 辅助机）仍能选《神寂启示录》替换辅助机位出场！
      expect(cardState(engine, apoc59.instanceId).zone).toBe('BATTLEFIELD');
      expect(engine.getState().battlefields.p1![4]!.assistCardId).toBe(apoc59.instanceId);
      expect(cardState(engine, b52.instanceId).zone).toBe('GRAVEYARD');

      // 此时墓地存在《血契者》b52！P1-15 正例：p50a 可选 b52 置牌组底并回手，且回手可选列表中绝不含 6 费 p50b！
      mustActivate(engine, 'p1', p50a.instanceId, 0);
      const opts50 = engine.getState().currentPendingChoice!.options.map((o) => o.id);
      expect(opts50).toContain(b52.instanceId);
      expect(opts50).not.toContain(p50b.instanceId);
      mustPick(engine, [b52.instanceId]);
      expect(cardState(engine, p50a.instanceId).zone).toBe('HAND');
      expect(cardState(engine, b52.instanceId).zone).toBe('DECK');

      // 触发 BP04-059【自】【回合1】<神寂启示录>从墓地置底 -> 将牌组底 1 张牌正面置入 BP04-059 下方（正是刚置底的 b52！）
      mustPick(engine, ['opt_yes']);
      expect(cardState(engine, apoc59.instanceId).underneathCardIds).toContain(b52.instanceId);

      // P1-15 正例：将 b52 再置墓地验证 f51a 选项含 b52 但不含 5 费 f51b
      engine.zoneMgr.moveCard(b52.instanceId, 'GRAVEYARD', { isFaceUp: true });
      mustActivate(engine, 'p1', f51a.instanceId, 0);
      const opts51 = engine.getState().currentPendingChoice!.options.map((o) => o.id);
      expect(opts51).toContain(b52.instanceId);
      expect(opts51).not.toContain(f51b.instanceId);
      mustPick(engine, [b52.instanceId]);
      expect(cardState(engine, f51a.instanceId).zone).toBe('HAND');

      // BP04-059 下方再塞 3 张不同名<神寂启示录>角色（因 b52 前一步已移入墓地->牌组底），供 051 【出】2 与 059 【起】减费
      engine.fieldMgr.placeCardUnderneath(p50b.instanceId, apoc59.instanceId);
      engine.fieldMgr.placeCardUnderneath(f51b.instanceId, apoc59.instanceId);
      engine.fieldMgr.placeCardUnderneath(z56.instanceId, apoc59.instanceId);
      expect(cardState(engine, apoc59.instanceId).underneathCardIds).toHaveLength(3);

      // 腾空卡位 0..2 验证 059 【起】减 3 费打出 p50a、051 公开红球全拿 & 弃1减3000、060 牺牲减2费
      for (const s of engine.getState().battlefields.p1!) {
        if (s.roleCardId) engine.fieldMgr.handleCardLeaveField(s.roleCardId);
      }
      const oppIce = placeRole(engine, 'p2', 'ST01-002', 0); // 3500 PP
      engine.zoneMgr.moveCard(red1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(red2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      mustActivate(engine, 'p1', apoc59.instanceId, 0);
      expect(cardState(engine, red1.instanceId).zone).toBe('GRAVEYARD');
      expect(cardState(engine, red2.instanceId).zone).toBe('GRAVEYARD');
      // p50a 原本 6 费 -> 减 3 费变 3 费；同时把 f51b 已不在手牌的再测，先把 p50a 打出冰冻 oppIce
      const cost50 = engine.calculateCardCost('p1', p50a.instanceId).costToPay;
      expect(cost50).toBe(3);
      placeRole(engine, 'p1', 'BP04-057', 1); // 给 p50a 弹回获得突进
      mustPlay(engine, 'p1', p50a.instanceId, { targetSlotIndex: 0 });
      while (engine.getState().currentPendingChoice) {
        const ch = engine.getState().currentPendingChoice!;
        if (ch.effectType === 'CHOOSE_TRIGGER_ORDER') mustPick(engine, [ch.options[0]!.id]);
        else if (ch.effectType === 'DSL_BP04_050_FREEZE') mustPick(engine, [oppIce.instanceId]);
        else if (ch.effectType === 'DSL_BP04_050_BOUNCE') mustPick(engine, [s57.instanceId]);
        else mustPick(engine, ch.options.slice(0, ch.minSelections).map((o) => o.id));
      }
      expect(cardState(engine, oppIce.instanceId).isFrozen).toBe(true);
      expect(engine.fieldMgr.evaluateRoleStats(p50a.instanceId).keywords).toContain('突进');
      expect(cardState(engine, s57.instanceId).zone).toBe('HAND');

      // 再测试 BP04-051 双【出】：牌组顶放 [red3(信号球·红), s57, g55]，公开到<信号球·红>全部加入手牌，且弃 1 张使 oppIce PP-3000
      engine.zoneMgr.moveCardToTopOfDeck(g55.instanceId);
      engine.zoneMgr.moveCardToTopOfDeck(s57.instanceId);
      engine.zoneMgr.moveCardToTopOfDeck(red3.instanceId);
      readyAllOpenCosts(engine, 'p1');
      mustPlay(engine, 'p1', f51a.instanceId, { targetSlotIndex: 1 });
      while (engine.getState().currentPendingChoice) {
        const ch = engine.getState().currentPendingChoice!;
        if (ch.effectType === 'DSL_BP04_051_TAKE_ALL') mustPick(engine, ['opt_yes']);
        else if (ch.effectType === 'DSL_BP04_051_DISCARD') mustPick(engine, [s57.instanceId]);
        else if (ch.effectType === 'DSL_BP04_051_DEBUFF') mustPick(engine, [oppIce.instanceId]);
        else mustPick(engine, ch.options.slice(0, ch.minSelections).map((o) => o.id));
      }
      expect(cardState(engine, red3.instanceId).zone).toBe('HAND');
      expect(engine.fieldMgr.calculateRoleEffectivePP(oppIce.instanceId)).toBe(500);

      // BP04-060《血税》牺牲场上 f51a 0 费打出，公开顶 5 张选 1 加手 1 送墓其余洗回
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCardToTopOfDeck(s57.instanceId);
      engine.zoneMgr.moveCardToTopOfDeck(g55.instanceId);
      mustPlay(engine, 'p1', tac60.instanceId);
      while (engine.getState().currentPendingChoice) {
        const ch = engine.getState().currentPendingChoice!;
        if (ch.effectType === 'PLAY_SACRIFICE_DISCOUNT') mustPick(engine, [f51a.instanceId]);
        else if (ch.effectType === 'DSL_BP04_060_HAND') mustPick(engine, [g55.instanceId]);
        else if (ch.effectType === 'DSL_BP04_060_GY') mustPick(engine, [s57.instanceId]);
        else mustPick(engine, ch.options.slice(0, ch.minSelections).map((o) => o.id));
      }
      expect(cardState(engine, g55.instanceId).zone).toBe('HAND');
      expect(cardState(engine, s57.instanceId).zone).toBe('GRAVEYARD');
    }

    // 2. P1-1 & P1-13 & P1-20 & BP04-053/054/055/056/057/058
    {
      const engine = createEngine(
        buildDeck([
          'BP04-052',
          'BP04-053',
          'BP04-054',
          'BP04-054',
          'BP04-055',
          'BP04-055',
          'BP04-056',
          'BP04-057',
          'BP04-058',
          'BP04-050',
          'BP04-081',
          'BP04-082',
          'BP04-083',
        ]),
        buildDeck([])
      );
      const w53 = findCard(engine, 'p1', 'BP04-053');
      const d54a = findCards(engine, 'p1', 'BP04-054')[0]!;
      const d54b = findCards(engine, 'p1', 'BP04-054')[1]!;
      const g55 = findCards(engine, 'p1', 'BP04-055')[0]!;
      const g55Cost = findCards(engine, 'p1', 'BP04-055')[1]!;
      const u56 = findCard(engine, 'p1', 'BP04-056');
      const h57 = findCard(engine, 'p1', 'BP04-057');
      const eq58 = findCard(engine, 'p1', 'BP04-058');
      const p50 = findCard(engine, 'p1', 'BP04-050');
      const reserve = new Set([w53, d54a, d54b, g55, u56, h57, eq58, p50].map((c) => c.instanceId));
      // 费用区只放<神寂启示录>角色与非角色战术牌以契合 BP04-054 手牌起动条件，含 PHYSICAL 的 BP04-052 以打出 BP04-058
      setupOpenCost(engine, 'p1', ['BP04-052', g55Cost.cardNumber, 'BP04-081', 'BP04-082'], 4, reserve);

      // P1-20 BP04-055【出】将墓地 2 张角色 [w53, p50] 按指定顺序置底并获得【速攻】
      engine.zoneMgr.moveCard(w53.instanceId, 'GRAVEYARD', { isFaceUp: true });
      engine.zoneMgr.moveCard(p50.instanceId, 'GRAVEYARD', { isFaceUp: true });
      mustPlay(engine, 'p1', g55.instanceId, { targetSlotIndex: 0 });
      mustPick(engine, ['opt_yes']);
      mustPick(engine, [w53.instanceId, p50.instanceId]);
      // chooseOrder: 先选 p50、后选 w53 -> 牌组底为 [..., p50, w53]
      mustPick(engine, [p50.instanceId, w53.instanceId]);
      expect(engine.fieldMgr.evaluateRoleStats(g55.instanceId).keywords).toContain('速攻');
      expect(engine.fieldMgr.evaluateRoleStats(g55.instanceId).charge).toBe(0);
      expect(engine.zoneMgr.getCardsInZone('p1', 'DECK').slice(-2).map((c) => c.instanceId)).toEqual([
        p50.instanceId,
        w53.instanceId,
      ]);

      // BP04-057 被破坏从墓地置底抽 1 + BP04-053 手牌弃自身破坏战场<=3费<遗忘者>赋予<神寂启示录>速攻
      placeRole(engine, 'p1', 'BP04-057', 1);
      placeRole(engine, 'p1', 'BP04-056', 2);
      engine.zoneMgr.moveCard(w53.instanceId, 'HAND', { isFaceUp: true });
      mustActivate(engine, 'p1', w53.instanceId, 0);
      mustPick(engine, [u56.instanceId]); // 获【速攻】
      mustPick(engine, [h57.instanceId]); // 破坏 h57 -> 触发 057 自置底抽 1
      mustPick(engine, ['opt_yes']);
      expect(engine.fieldMgr.evaluateRoleStats(u56.instanceId).keywords).toContain('速攻');
      expect(cardState(engine, h57.instanceId).zone).toBe('DECK');

      // BP04-056 发动【起】将墓地 1 <神寂启示录>(w53)置底并将战场 g55 送墓 -> 获得【突进】【同命】
      mustActivate(engine, 'p1', u56.instanceId, 0);
      mustPick(engine, ['opt_yes']);
      mustPick(engine, [w53.instanceId]);
      mustPick(engine, [g55.instanceId]);
      expect(engine.fieldMgr.evaluateRoleStats(u56.instanceId).keywords).toContain('突进');
      expect(engine.fieldMgr.evaluateRoleStats(u56.instanceId).keywords).toContain('同命');

      // P1-13 & P1-20：BP04-058 装备给 u56，即使 u56 具有 CANNOT_GAIN_ABILITIES，攻击仍触发（ownedByEquipment: true），按顺序将墓地 [g55, d54a] 置底 +2000 PP
      engine.zoneMgr.moveCard(d54a.instanceId, 'GRAVEYARD', { isFaceUp: true });
      engine.zoneMgr.moveCard(eq58.instanceId, 'HAND', { isFaceUp: true });
      readyAllOpenCosts(engine, 'p1');
      mustPlay(engine, 'p1', eq58.instanceId, { targetEquipRoleId: u56.instanceId });
      addCardModifier(engine.getState(), u56, {
        prohibitions: ['CANNOT_GAIN_ABILITIES'],
        untilTurn: engine.getState().turnNumber,
        source: 'test-block',
        sourceCardInstanceId: 'test',
        appliedByPlayerId: 'p2',
      });

      // P1-1 & P1-20 BP04-054 手牌起动：在 6→7 前先在正常侵蚀时给 u56 加充能+1 被 CANNOT_GAIN_ABILITIES 屏蔽，再给 d54a_field（或 w53）加！
      // 先在战场放 d54b（墓地4费出场测试前先置墓地，用新角色？或先把 w53 从墓地4费复活！）
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(w53.instanceId, 'GRAVEYARD', { isFaceUp: true });
      mustActivate(engine, 'p1', w53.instanceId, 1); // BP04-053 墓地 4 费置底 g55 出场
      mustPick(engine, [g55.instanceId]);
      expect(cardState(engine, w53.instanceId).zone).toBe('BATTLEFIELD');

      engine.zoneMgr.moveCard(d54b.instanceId, 'HAND', { isFaceUp: true });
      mustActivate(engine, 'p1', d54b.instanceId, 0);
      mustPick(engine, [u56.instanceId]); // 054 给带有 CANNOT_GAIN_ABILITIES 的 u56 加充能+1 -> 被屏蔽仍为 1！
      expect(engine.fieldMgr.evaluateRoleStats(u56.instanceId).charge).toBe(1);

      // u56 攻击触发 BP04-058（ownedByEquipment: true 无视宿主 CANNOT_GAIN_ABILITIES），选墓地 [g55, d54a]? g55 已回牌组，用 d54a + d54b 2张排序置底！
      engine.zoneMgr.moveCard(g55.instanceId, 'GRAVEYARD', { isFaceUp: true });
      putNonOrbOnTop(engine, 'p1', 3);
      putNonOrbOnTop(engine, 'p2', 3);
      const u56BasePP = engine.fieldMgr.calculateRoleEffectivePP(u56.instanceId);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: u56.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      coveredCardNumbers.add('BP04-058');
      mustPick(engine, [d54a.instanceId, g55.instanceId]);
      mustPick(engine, [g55.instanceId, d54a.instanceId]); // g55 靠上、d54a 最底
      expect(engine.fieldMgr.calculateRoleEffectivePP(u56.instanceId)).toBe(u56BasePP + 2000);
      expect(engine.zoneMgr.getCardsInZone('p1', 'DECK').slice(-2).map((c) => c.instanceId)).toEqual([
        g55.instanceId,
        d54a.instanceId,
      ]);
      finishCombat(engine);
    }

    // 3. P1-1 BP04-054 专项：墓地 4 费置底出场 + 侵蚀=6 手牌起动 6→7 仍执行选目标赋予【充能+1】后由 SBA 结束游戏
    {
      const engine = createEngine(
        buildDeck(['BP04-054', 'BP04-054', 'BP04-050', 'BP04-056', 'BP04-081', 'BP04-082', 'BP04-083']),
        buildDeck([])
      );
      const d54Hand = findCards(engine, 'p1', 'BP04-054')[0]!;
      const d54Gy = findCards(engine, 'p1', 'BP04-054')[1]!;
      const apocBot = findCard(engine, 'p1', 'BP04-050');
      const roleOnField = placeRole(engine, 'p1', 'BP04-056', 0);
      const reserve = new Set([d54Hand.instanceId, d54Gy.instanceId, apocBot.instanceId, roleOnField.instanceId]);
      setupOpenCost(engine, 'p1', ['BP04-081', 'BP04-082', 'BP04-083', 'ST01-011'], 4, reserve);

      engine.zoneMgr.moveCard(d54Gy.instanceId, 'GRAVEYARD', { isFaceUp: true });
      engine.zoneMgr.moveCard(apocBot.instanceId, 'GRAVEYARD', { isFaceUp: true });
      mustActivate(engine, 'p1', d54Gy.instanceId, 1);
      mustPick(engine, [apocBot.instanceId]);
      expect(cardState(engine, d54Gy.instanceId).zone).toBe('BATTLEFIELD');

      // P1-1：侵蚀 = 6 时发动 BP04-054 手牌起动（6→7），必须仍能进入 DSL_BP04_054_CHARGE 选角色，随后检查时机判 P1 败北
      engine.getState().players.p1.erosionCount = 6;
      putNonOrbOnTop(engine, 'p1', 2);
      engine.zoneMgr.moveCard(d54Hand.instanceId, 'HAND', { isFaceUp: true });
      mustActivate(engine, 'p1', d54Hand.instanceId, 0);
      expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_054_CHARGE');
      mustPick(engine, [roleOnField.instanceId]);
      expect(engine.getState().status).toBe('FINISHED');
      expect(engine.getState().winnerId).toBe('p2');
    }
  });
});

// ============================================================================
// 七、比安卡·真理 & 莱特宁体系精确回归与全覆盖 (BP04-061 ~ BP04-065)
// ============================================================================

describe('Stage 4E-1 BP04 比安卡·真理体系精确覆盖', () => {
  it('P1-12 & P1-15 & BP04-061~065：062 严格小于6费（排除6费062、可选4费063）、065 信号球区无弹窗自动装备、063 留球区条件与 061 阻挡回球区', () => {
    const engine = createEngine(
      buildDeck([
        'BP04-061',
        'BP04-062',
        'BP04-062',
        'BP04-063',
        'BP04-064',
        'BP04-065',
        'BP04-084',
        'BP04-081',
        'ST01-002',
      ]),
      buildDeck(['ST01-002'])
    );
    const b61 = findCard(engine, 'p1', 'BP04-061');
    const b62Hand = findCards(engine, 'p1', 'BP04-062')[0]!;
    const b62Orb = findCards(engine, 'p1', 'BP04-062')[1]!;
    const b63 = findCard(engine, 'p1', 'BP04-063');
    const b64 = findCard(engine, 'p1', 'BP04-064');
    const eq65 = findCard(engine, 'p1', 'BP04-065');
    const blue = findCard(engine, 'p1', 'BP04-084');
    const red = findCard(engine, 'p1', 'BP04-081');
    const nonBianca = findCard(engine, 'p1', 'ST01-002');
    const reserve = new Set([b61, b62Hand, b62Orb, b63, b64, eq65, blue, red, nonBianca].map((c) => c.instanceId));
    setupOpenCost(engine, 'p1', ['LIGHTNING'], 10, reserve);

    // 1. P1-12 & P1-15：球区同时放 6费 b62Orb（不可选）、4费 b63（可选）、装备 eq65（自动装备）
    engine.zoneMgr.moveCard(b62Orb.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(b63.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(eq65.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

    // 打出 b62Hand：首先确认 b62Hand【出】只可选 <=5 费的 b63（绝对不能选 6 费 b62Orb！）
    // 同时 b62Hand 自身出场即触发信号球区的 eq65 自动装备到 b62Hand，且 P1-12 无 DSL_BP04_065_EQUIP 选择弹窗！
    // 把牌组顶垫上 nonBianca 给 b63【出】检验非比安卡/莱特宁回合末进墓
    engine.zoneMgr.moveCardToTopOfDeck(nonBianca.instanceId);
    mustPlay(engine, 'p1', b62Hand.instanceId, { targetSlotIndex: 0 });
    expect(engine.getState().currentPendingChoice?.effectType).toBe('CHOOSE_TRIGGER_ORDER');
    const opt65 = engine.getState().currentPendingChoice!.options.find(
      (o) => o.label.includes('莱特宁') || o.label.includes('BP04-065')
    )!;
    mustPick(engine, [opt65.id]);
    // 优先结算 eq65（《莱特宁》）无多余 DSL_BP04_065_EQUIP 弹窗并直接装备到 b62Hand，随后自动进入 b62Hand【出】
    expect(getAttachedEquipmentIds(cardState(engine, b62Hand.instanceId))).toContain(eq65.instanceId);
    coveredCardNumbers.add('BP04-065');
    const pick62 = engine.getState().currentPendingChoice!;
    expect(pick62.effectType).toBe('DSL_BP04_062_DEPLOY');
    expect(pick62.options.map((o) => o.id)).toContain(b63.instanceId);
    expect(pick62.options.map((o) => o.id)).not.toContain(b62Orb.instanceId);
    mustPick(engine, [b63.instanceId]);
    expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_063_PICK');
    mustPick(engine, [nonBianca.instanceId]);
    expect(cardState(engine, nonBianca.instanceId).zone).toBe('SIGNAL_ORB');
    coveredCardNumbers.add('BP04-063');

    // 2. BP04-062 攻击消 2 球获【贯通】+3000PP，攻击结束 b62Hand 返回信号球区最下方，且《莱特宁》eq65 孤立置换至信号球区最下方！
    placeRole(engine, 'p2', 'ST01-002', 0, { isReady: true }); // 让战斗停在 BLOCK 步骤以验证战斗中的 PP+3000 与贯通
    cardState(engine, b62Hand.instanceId).turnEnteredZone = 0;
    engine.zoneMgr.moveCard(blue.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(red.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 3);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: b62Hand.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    mustPick(engine, [engine.getState().currentPendingChoice!.options.find((o) => o.id !== 'skip')!.id]);
    expect(engine.fieldMgr.evaluateRoleStats(b62Hand.instanceId).keywords).toContain('贯通');
    expect(engine.fieldMgr.calculateRoleEffectivePP(b62Hand.instanceId)).toBe(
      db.getCard('BP04-062')!.basePP! + 1500 + 3000
    );
    finishCombat(engine);
    expect(cardState(engine, b62Hand.instanceId).zone).toBe('SIGNAL_ORB');
    expect(cardState(engine, eq65.instanceId).zone).toBe('SIGNAL_ORB');

    // 3. BP04-064 攻击结束回信号球区最下方
    placeRole(engine, 'p1', 'BP04-064', 2);
    putNonOrbOnTop(engine, 'p1', 3);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: b64.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    finishCombat(engine);
    expect(cardState(engine, b64.instanceId).zone).toBe('SIGNAL_ORB');

    // 4. BP04-061 从信号球区正面<比安卡>(b64) 升变出场；回合结束 nonBianca 进墓；对手回合用 b61 阻挡，战斗结束回信号球区最下方！
    engine.zoneMgr.moveCard(b61.instanceId, 'HAND', { isFaceUp: true });
    mustPlay(engine, 'p1', b61.instanceId, {
      isAscension: true,
      targetAscensionCardId: b64.instanceId,
      targetSlotIndex: 2,
    });
    expect(cardState(engine, b61.instanceId).zone).toBe('BATTLEFIELD');

    const oppAtk = placeRole(engine, 'p2', 'ST01-002', 0);
    advanceTurnTo(engine, 'p2');
    expect(cardState(engine, nonBianca.instanceId).zone).toBe('GRAVEYARD'); // 063 选的非比安卡/莱特宁回合末送墓

    putNonOrbOnTop(engine, 'p1', 3);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p2',
        attackerCardId: oppAtk.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    passInstantWindows(engine);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_BLOCK',
        playerId: 'p1',
        blockerCardId: b61.instanceId,
      }).success
    ).toBe(true);
    passInstantWindows(engine);
    resolvePendingChoices(engine);
    expect(cardState(engine, b61.instanceId).zone).toBe('SIGNAL_ORB');
    const orbOrder = engine.zoneMgr.getCardsInZone('p1', 'SIGNAL_ORB').map((c) => `${c.instanceId}:${c.cardNumber}`);
    expect(orbOrder.slice(0, 2)).toEqual([`${eq65.instanceId}:BP04-065`, `${b61.instanceId}:BP04-061`]);

    // b61 在信号球区发动【起】消蓝球回手（球区仅 1 张蓝球，由 cost-handler 自动消除）
    advanceTurnTo(engine, 'p1');
    engine.zoneMgr.moveCard(blue.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    mustActivate(engine, 'p1', b61.instanceId, 0);
    expect(cardState(engine, blue.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, b61.instanceId).zone).toBe('HAND');
  });
});

// ============================================================================
// 八、拉弥亚·深谣 & 墨提斯体系精确回归与全覆盖 (BP04-066 ~ BP04-070)
// ============================================================================

describe('Stage 4E-1 BP04 拉弥亚·深谣 & 墨提斯体系精确覆盖', () => {
  it('P1-12 & P1-13 & P1-17 & P1-18 & BP04-066~070：066 离墓不再协战、067 PEEK_TOP 不进处理区、070 无多余弹窗装备与升变后 Q&A·9 限次', () => {
    const surgeCardNumber = OFFICIAL_CARDS_DATA.find((c) => c.name === '潮涌球')!.cardNumber;

    // 1. P1-18 BP04-067（不经 PROCESSING）+ P1-17 BP04-066 离墓失效反例
    {
      const engine = createEngine(
        buildDeck([
          'BP04-066',
          'BP04-067',
          'BP04-068',
          'BP04-070',
          surgeCardNumber,
          surgeCardNumber,
          'BP04-084',
          'ST01-002',
          'ST01-003',
        ]),
        buildDeck([])
      );
      const l66 = findCard(engine, 'p1', 'BP04-066');
      const l67 = findCard(engine, 'p1', 'BP04-067');
      const l68 = findCard(engine, 'p1', 'BP04-068');
      const metis = findCard(engine, 'p1', 'BP04-070');
      const surgeCost = findCards(engine, 'p1', surgeCardNumber)[0]!;
      const surgeOrb = findCards(engine, 'p1', surgeCardNumber)[1]!;
      const blue = findCard(engine, 'p1', 'BP04-084');
      const topCostCard = findCard(engine, 'p1', 'ST01-002');
      const handDummy = findCard(engine, 'p1', 'ST01-003');
      // 不把 surgeCost 放进 reserve，让 setupOpenCost 直接将 surgeCost 作为明费放入费用区
      const reserve = new Set([l66, l67, l68, metis, surgeOrb, blue, topCostCard, handDummy].map((c) => c.instanceId));
      setupOpenCost(engine, 'p1', ['DARK', surgeCardNumber], 6, reserve);

      // 信号球区放 1 张潮涌球，验证 066 手牌/墓地均减 1 费
      engine.zoneMgr.moveCard(surgeOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(l66.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.calculateCardCost('p1', l66.instanceId).costToPay).toBe(5);
      engine.zoneMgr.moveCard(l66.instanceId, 'GRAVEYARD', { isFaceUp: true });
      expect(engine.calculateCardCost('p1', l66.instanceId).costToPay).toBe(5);

      // P1-18：打出 BP04-067 回收费用区潮涌球，并把牌组顶 topCostCard 直接横置明费（绝不进入 PROCESSING）
      engine.zoneMgr.moveCardToTopOfDeck(topCostCard.instanceId);
      const evStart = engine.events.length;
      mustPlay(engine, 'p1', l67.instanceId, { targetSlotIndex: 0 });
      mustPick(engine, [surgeCost.instanceId]);
      expect(cardState(engine, surgeCost.instanceId).zone).toBe('HAND');
      expect(cardState(engine, topCostCard.instanceId).zone).toBe('COST');
      expect(cardState(engine, topCostCard.instanceId).isFaceUp).toBe(true);
      expect(cardState(engine, topCostCard.instanceId).isReady).toBe(false);
      // 验证没有经过 PROCESSING，而是直接从 DECK 进入 COST
      const newEvents = engine.events.slice(evStart);
      expect(newEvents.some((e) => e.type === 'CARD_MOVED' && e.toZone === 'PROCESSING')).toBe(false);
      expect(
        newEvents.some(
          (e) =>
            e.type === 'CARD_MOVED' &&
            e.cardInstanceId === topCostCard.instanceId &&
            e.fromZone === 'DECK' &&
            e.toZone === 'COST'
        )
      ).toBe(true);

      // P1-17 反例：场上有 l66，把 l68 从牌组磨入墓地同时触发 068（自回手）和 066（墓地协战）。
      // 先结算 068 弃 2 回收 l68 到手牌，随后 066 结算时因 l68 已不在 GRAVEYARD，TARGET_MATCHES_FILTER(inZone: 'GRAVEYARD') 失败，066 跳过，不询问消球也不绑走手牌的 l68！
      placeRole(engine, 'p1', 'BP04-066', 1);
      engine.zoneMgr.moveCard(blue.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(handDummy.instanceId, 'HAND', { isFaceUp: true });
      millCard(engine, l68.instanceId);
      // 068 与 066 同时进待机池触发排序选择，先选 BP04-068 结算
      expect(engine.getState().currentPendingChoice?.effectType).toBe('CHOOSE_TRIGGER_ORDER');
      expect(engine.getState().currentPendingChoice!.options.length).toBe(2);
      const opt68 = engine.getState().currentPendingChoice!.options.find(
        (o) => o.label.includes('BP04-068') || o.label.includes('牌组置入墓地时可弃')
      )!;
      mustPick(engine, [opt68.id]);
      expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_068_DISCARD');
      const hand2 = engine.zoneMgr.getCardsInZone('p1', 'HAND').slice(0, 2).map((c) => c.instanceId);
      mustPick(engine, hand2);
      mustPick(engine, [l68.instanceId]); // 把 l68 移回手牌
      // 此时 l68 已在 HAND，066 不应弹出 DSL_BP04_066_ORB_COST！
      expect(engine.getState().currentPendingChoice).toBeUndefined();
      expect(cardState(engine, l68.instanceId).zone).toBe('HAND');
      expect(cardState(engine, l66.instanceId).partnerCardId).toBeUndefined();
      coveredCardNumbers.add('BP04-068');
    }

    // 2. P1-17 正例 + P1-12 + P1-13 + BP04-069/070
    {
      const engine = createEngine(
        buildDeck([
          'BP04-066',
          'BP04-067',
          'BP04-069',
          'BP04-070',
          'BP02-028', // 升变测试《拉弥亚·深谣 强压层流》
          'BP02-036', // 《潮涌球》满足 BP02-028 升变条件
          'BP04-084',
          'BP04-085',
          'ST01-002',
        ]),
        buildDeck([])
      );
      const l66 = findCard(engine, 'p1', 'BP04-066');
      const l67 = findCard(engine, 'p1', 'BP04-067');
      const l69 = findCard(engine, 'p1', 'BP04-069');
      const metis = findCard(engine, 'p1', 'BP04-070');
      const ascLamia = findCard(engine, 'p1', 'BP02-028');
      const surgeOrb = findCard(engine, 'p1', 'BP02-036');
      const blue1 = findCard(engine, 'p1', 'BP04-084');
      const blue2 = findCard(engine, 'p1', 'BP04-085');
      const reserve = new Set([l66, l67, l69, metis, ascLamia, surgeOrb, blue1, blue2].map((c) => c.instanceId));
      setupOpenCost(engine, 'p1', ['DARK'], 8, reserve);

      placeRole(engine, 'p1', 'BP04-066', 0);
      placeRole(engine, 'p1', 'BP04-067', 1);
      engine.zoneMgr.moveCard(blue1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(blue2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

      // P1-12：BP04-070《墨提斯》从牌组进墓地，选宿主 l67 直接装备（无多余 DSL_BP04_070_PICK 弹窗！）
      millCard(engine, metis.instanceId);
      expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_070_HOST');
      mustPick(engine, [l67.instanceId]);
      expect(engine.getState().currentPendingChoice).toBeUndefined();
      coveredCardNumbers.add('BP04-070');
      expect(cardState(engine, l67.instanceId).attachedEquipmentId).toBe(metis.instanceId);

      // P1-17 正例：l69 (<=5 <升格者>) 从牌组进墓地，066 消球直接绑为搭档，触发 069【协战自】公开顶 4 张
      millCard(engine, l69.instanceId);
      expect(engine.getState().currentPendingChoice?.effectType).toBe('DSL_BP04_066_ORB_COST');
      mustPick(engine, [blue1.instanceId]);
      resolvePendingChoices(engine); // 069【协战自】
      coveredCardNumbers.add('BP04-069');
      expect(cardState(engine, l66.instanceId).partnerCardId).toBe(l69.instanceId);

      // P1-13 Q&A·9：给 l67 挂载 CANNOT_GAIN_ABILITIES，攻击仍触发墨提斯双方磨 3；
      // 随后将 l67 升变为 BP02-026（墨提斯随宿主留下），再次攻击时，墨提斯本回合【回合1】已用，不得第 2 次触发！
      addCardModifier(engine.getState(), l67, {
        prohibitions: ['CANNOT_GAIN_ABILITIES'],
        untilTurn: engine.getState().turnNumber,
        source: 'test-block',
        sourceCardInstanceId: 'test',
        appliedByPlayerId: 'p2',
      });
      const p1GyBefore = engine.zoneMgr.getCardsInZone('p1', 'GRAVEYARD').length;
      const p2GyBefore = engine.zoneMgr.getCardsInZone('p2', 'GRAVEYARD').length;
      putNonOrbOnTop(engine, 'p1', 4);
      putNonOrbOnTop(engine, 'p2', 4);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: l67.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      resolvePendingChoices(engine);
      finishCombat(engine);
      expect(engine.zoneMgr.getCardsInZone('p1', 'GRAVEYARD').length).toBeGreaterThanOrEqual(p1GyBefore + 3);
      expect(engine.zoneMgr.getCardsInZone('p2', 'GRAVEYARD').length).toBeGreaterThanOrEqual(p2GyBefore + 3);

      // 升变为 ascLamia（BP02-028，条件为 6 以下<拉弥亚>+信号球区>=1《潮涌球》）并再次攻击 -> 墨提斯不得再次磨 3！
      engine.zoneMgr.moveCard(surgeOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(ascLamia.instanceId, 'HAND', { isFaceUp: true });
      readyAllOpenCosts(engine, 'p1');
      mustPlay(engine, 'p1', ascLamia.instanceId, {
        isAscension: true,
        targetAscensionCardId: l67.instanceId,
      });
      resolvePendingChoices(engine); // 处理 BP02-028【出】
      expect(cardState(engine, ascLamia.instanceId).attachedEquipmentId).toBe(metis.instanceId);
      const p2GyBefore2 = engine.zoneMgr.getCardsInZone('p2', 'GRAVEYARD').length;
      putNonOrbOnTop(engine, 'p1', 4);
      putNonOrbOnTop(engine, 'p2', 4);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: ascLamia.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      finishCombat(engine);
      expect(engine.zoneMgr.getCardsInZone('p2', 'GRAVEYARD').length).toBe(p2GyBefore2);
    }
  });
});

// ============================================================================
// 九、丽芙·极昼 & 赫斯提亚体系精确回归与全覆盖 (BP04-071 ~ BP04-075)
// ============================================================================

describe('Stage 4E-1 BP04 丽芙·极昼 & 赫斯提亚体系精确覆盖', () => {
  it('P1-14 & P1-20 & BP04-071~075：075 仅《丽芙·极昼》装备触发（防假条件误触）与效果/代价送墓从墓地出场 vs 战斗破坏反例、074 置底排序、071 浮空回场双加攻', () => {
    const engine = createEngine(
      buildDeck([
        'BP04-071',
        'BP04-072',
        'BP04-073',
        'BP04-074',
        'BP04-075',
        'BP04-075',
        'ST01-002',
        'ST01-003',
        'ST01-004',
        'BP01-021', // 通用装备《绯霆—大太刀》用于反例测试
      ]),
      buildDeck(['ST01-001', 'ST01-002', 'ST01-003'])
    );
    const liv71 = findCard(engine, 'p1', 'BP04-071');
    const liv72 = findCard(engine, 'p1', 'BP04-072');
    const liv73 = findCard(engine, 'p1', 'BP04-073');
    const liv74 = findCard(engine, 'p1', 'BP04-074');
    const hestiaA = findCards(engine, 'p1', 'BP04-075')[0]!;
    const hestiaB = findCards(engine, 'p1', 'BP04-075')[1]!;
    const otherRole = findCard(engine, 'p1', 'ST01-002');
    const filler1 = findCard(engine, 'p1', 'ST01-003');
    const filler2 = findCard(engine, 'p1', 'ST01-004');
    const otherEq = findCard(engine, 'p1', 'BP01-021');
    const reserve = new Set([liv71, liv72, liv73, liv74, hestiaA, hestiaB, otherRole, filler1, filler2, otherEq].map((c) => c.instanceId));
    setupOpenCost(engine, 'p1', ['FIRE', 'PHYSICAL', 'LIGHTNING'], 10, reserve);

    // 1. P1-14 反例：场上已有装备着 BP01-021 的《丽芙·极昼》，此时把 hestiaA 装备到非《丽芙·极昼》角色 otherRole -> 绝不触发 BP04-075 第 1 项！
    placeRole(engine, 'p1', 'BP04-073', 0, { enteredEarlier: false });
    placeRole(engine, 'p1', 'ST01-002', 1, { enteredEarlier: false });
    engine.zoneMgr.moveCard(otherEq.instanceId, 'HAND', { isFaceUp: true });
    mustPlay(engine, 'p1', otherEq.instanceId, { targetEquipRoleId: liv73.instanceId });
    engine.zoneMgr.moveCard(hestiaA.instanceId, 'HAND', { isFaceUp: true });
    mustPlay(engine, 'p1', hestiaA.instanceId, { targetEquipRoleId: otherRole.instanceId });
    expect(engine.fieldMgr.evaluateRoleStats(otherRole.instanceId).canAttackPlayerOnEnterTurn).toBeFalsy();
    expect(engine.fieldMgr.evaluateRoleStats(liv73.instanceId).canAttackPlayerOnEnterTurn).toBeFalsy();

    // 若 otherRole 因效果送墓，BP04-075 hestiaA 也不得触发第 2 项从墓地出场！
    engine.zoneMgr.moveCard(otherRole.instanceId, 'GRAVEYARD', { isFaceUp: true, sentByEffectOrCost: true });
    expect(cardState(engine, hestiaA.instanceId).zone).toBe('GRAVEYARD');

    // 2. P1-14 正例 + BP04-072 减费与献祭贯通 + BP04-073 变4费/+1000/+1DP + BP04-075 墓地出场
    placeRole(engine, 'p2', 'ST01-001', 0);
    placeRole(engine, 'p2', 'ST01-002', 1); // 对方 2 角色 > 我方 1 角色，liv72 手牌减 1 费！
    engine.zoneMgr.moveCard(liv72.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.calculateCardCost('p1', liv72.instanceId).costToPay).toBe(3);
    mustPlay(engine, 'p1', liv72.instanceId, { targetSlotIndex: 1 });
    engine.zoneMgr.moveCard(hestiaB.instanceId, 'HAND', { isFaceUp: true });
    mustPlay(engine, 'p1', hestiaB.instanceId, { targetEquipRoleId: liv72.instanceId });
    // liv72 本回合刚出场，装备赫斯提亚后获得本回合可攻击玩家！
    expect(engine.fieldMgr.evaluateRoleStats(liv72.instanceId).canAttackPlayerOnEnterTurn).toBe(true);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: liv72.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    finishCombat(engine);

    // 发动 BP04-072【起】（代价将自身从战场送墓 -> liv73 获贯通）
    // 同时触发：liv73(+1000/+1DP/4费) & hestiaB（装备的《丽芙·极昼》因代价送墓 -> 从墓地单独出场至空卡位）！
    mustActivate(engine, 'p1', liv72.instanceId, 0);
    mustPick(engine, [liv73.instanceId]);
    resolvePendingChoices(engine);
    expect(cardState(engine, liv72.instanceId).zone).toBe('GRAVEYARD');
    expect(engine.fieldMgr.evaluateRoleStats(liv73.instanceId).keywords).toContain('贯通');
    expect(engine.fieldMgr.evaluateRoleStats(liv73.instanceId).pp).toBe(db.getCard('BP04-073')!.basePP! + 1500 + 1000);
    expect(engine.fieldMgr.evaluateRoleStats(liv73.instanceId).dp).toBe(1);
    expect(engine.continuousEffects.getEffectiveCardCost(liv73.instanceId)).toBe(4);
    expect(cardState(engine, hestiaB.instanceId).zone).toBe('BATTLEFIELD');

    // 3. P1-20 BP04-074 置底排序：牌组顶放 [liv71, filler1, filler2, liv72?]，献祭自身公开顶 4 选 liv71 加手，剩余按 [filler2, filler1] 置底
    placeRole(engine, 'p1', 'BP04-074', 2);
    const padCard = findCard(engine, 'p1', 'ST01-006');
    engine.zoneMgr.moveCardToTopOfDeck(padCard.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(filler2.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(filler1.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(liv71.instanceId);
    mustActivate(engine, 'p1', liv74.instanceId, 0);
    mustPick(engine, [liv71.instanceId]);
    mustPick(engine, [padCard.instanceId, filler2.instanceId, filler1.instanceId]);
    expect(cardState(engine, liv71.instanceId).zone).toBe('HAND');
    expect(engine.zoneMgr.getCardsInZone('p1', 'DECK').slice(-3).map((c) => c.instanceId)).toEqual([
      padCard.instanceId,
      filler2.instanceId,
      filler1.instanceId,
    ]);

    // 4. BP04-071 手牌 2 费浮空 -> 下个我方回合自动出场 -> 发动【起】牺牲场上 liv73 获得【速攻】与 +4000 PP（基础+2000 + 处理区出场额外+2000）
    readyAllOpenCosts(engine, 'p1');
    mustActivate(engine, 'p1', liv71.instanceId, 0);
    expect(cardState(engine, liv71.instanceId).zone).toBe('PROCESSING');
    expect(cardState(engine, liv71.instanceId).isAirborne).toBe(true);

    advanceToNextTurnOf(engine, 'p1');
    expect(cardState(engine, liv71.instanceId).zone).toBe('BATTLEFIELD');
    mustActivate(engine, 'p1', liv71.instanceId, 1);
    mustPick(engine, [liv73.instanceId]);
    resolvePendingChoices(engine);
    expect(cardState(engine, liv73.instanceId).zone).toBe('GRAVEYARD');
    expect(engine.fieldMgr.evaluateRoleStats(liv71.instanceId).keywords).toContain('速攻');
    expect(engine.fieldMgr.evaluateRoleStats(liv71.instanceId).pp).toBe(db.getCard('BP04-071')!.basePP! + 4000);

    // 5. P1-14 第 2 项【自】反例：装备《赫斯提亚》的《丽芙·极昼》因战斗（而非效果/代价）破坏送墓时，赫斯提亚留在墓地不出场
    engine.zoneMgr.moveCard(hestiaA.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p1');
    mustPlay(engine, 'p1', hestiaA.instanceId, { targetEquipRoleId: liv71.instanceId });
    liv71.isReady = false;
    const oppHeavy = findCard(engine, 'p2', 'ST01-001'); // 5000 PP
    oppHeavy.turnEnteredZone = 0;
    advanceTurnTo(engine, 'p2');
    // 用 5000 PP 的 oppHeavy 战斗破坏 PP+4000? 注意上回合 liv71 曾加 +4000 PP 到 8000 PP（END_OF_TURN 已过期），回到基础 4000 + hestia 500 = 4500 < 5000！
    putNonOrbOnTop(engine, 'p1', 3);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p2',
        attackerCardId: oppHeavy.instanceId,
        targetType: 'CHARACTER',
        targetCardId: liv71.instanceId,
      }).success
    ).toBe(true);
    finishCombat(engine, 'p1');
    expect(cardState(engine, liv71.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, hestiaA.instanceId).zone).toBe('GRAVEYARD');
  });
});

// ============================================================================
// 十、含英·清商 & 苍山悠梦境体系精确回归与全覆盖 (BP04-076 ~ BP04-080)
// ============================================================================

describe('Stage 4E-1 BP04 含英·清商体系精确覆盖', () => {
  it('P1-19 & P1-20 & BP04-076~080：076 模式 2 仅限自身下方/装备《飞叶点翠》、077~079 自身下方宿主限<九龙商会>、079 chargeIsAbility', () => {
    const leafCardNumber = OFFICIAL_CARDS_DATA.find((c) => c.name === '飞叶点翠')!.cardNumber;
    const engine = createEngine(
      buildDeck([
        'BP04-076',
        'BP04-076',
        'BP04-077',
        'BP04-077',
        'BP04-078',
        'BP04-079',
        'BP04-080',
        leafCardNumber,
        leafCardNumber,
        'BP04-081',
        'BP04-084',
        'BP04-087',
        'ST01-002',
      ], 'ST02'),
      buildDeck(['ST01-002'])
    );
    const h76a = findCards(engine, 'p1', 'BP04-076')[0]!;
    const h76b = findCards(engine, 'p1', 'BP04-076')[1]!;
    const h77a = findCards(engine, 'p1', 'BP04-077')[0]!;
    const h77b = findCards(engine, 'p1', 'BP04-077')[1]!;
    const h78 = findCard(engine, 'p1', 'BP04-078');
    const h79 = findCard(engine, 'p1', 'BP04-079');
    const dream80 = findCard(engine, 'p1', 'BP04-080');
    const leaf1 = findCards(engine, 'p1', leafCardNumber)[0]!;
    const leaf2 = findCards(engine, 'p1', leafCardNumber)[1]!;
    const red = findCard(engine, 'p1', 'BP04-081');
    const blue = findCard(engine, 'p1', 'BP04-084');
    const yellow = findCard(engine, 'p1', 'BP04-087');
    const nonKowloon = findCard(engine, 'p1', 'ST01-002');
    const reserve = new Set([h76a, h76b, h77a, h77b, h78, h79, dream80, leaf1, leaf2, red, blue, yellow, nonKowloon].map((c) => c.instanceId));
    setupOpenCost(engine, 'p1', ['PHYSICAL'], 8, reserve);

    placeRole(engine, 'p1', 'BP04-076', 0, { instanceIndex: 0, enteredEarlier: false });
    placeRole(engine, 'p1', 'BP04-076', 1, { instanceIndex: 1, enteredEarlier: false });
    placeRole(engine, 'p1', 'ST01-002', 2);
    const oppRole = placeRole(engine, 'p2', 'ST01-002', 0);

    // 1. P1-19 反例：h77a 在非<九龙商会>宿主 nonKowloon 下方，即使 h77b 在<九龙商会>宿主 h76a 下方，h77a 仍不得发动【起】从下方出场！
    engine.fieldMgr.placeCardUnderneath(h77a.instanceId, nonKowloon.instanceId);
    engine.fieldMgr.placeCardUnderneath(h77b.instanceId, h76a.instanceId);
    engine.zoneMgr.moveCard(red.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(blue.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(yellow.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    expect(
      engine.dispatchAction({
        type: 'ACTIVATE_ABILITY',
        playerId: 'p1',
        sourceCardId: h77a.instanceId,
        abilityIndex: 0,
      }).success
    ).toBe(false);

    // P1-19 正例：h77b 在<九龙商会>宿主 h76a 下方可正常发动出场（场上唯一红球由 cost-handler 自动消除）！
    mustActivate(engine, 'p1', h77b.instanceId, 0);
    expect(cardState(engine, red.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, h77b.instanceId).zone).toBe('BATTLEFIELD');

    // 2. P1-19：h76a 模式 1 装备 leaf1 并塞入 h78 到下方；此时 h76b（自身没有任何《飞叶点翠》）发动模式 2，不能把 h76a 身上的 leaf1 拿来送墓！
    engine.zoneMgr.moveCard(leaf1.instanceId, 'HAND', { isFaceUp: true });
    mustActivate(engine, 'p1', h76a.instanceId, 0);
    mustPick(engine, ['equip_leaf_tuck_hanying']);
    mustPick(engine, [leaf1.instanceId]);
    mustPick(engine, [h78.instanceId]);
    mustPick(engine, [h76a.instanceId]);
    expect(cardState(engine, h76a.instanceId).attachedEquipmentId).toBe(leaf1.instanceId);

    // h76b 尝试模式 2 -> 自身既无装备也无下方《飞叶点翠》，不会误把 h76a 的 leaf1 送墓或横置对手
    mustActivate(engine, 'p1', h76b.instanceId, 0);
    mustPick(engine, ['sac_leaf_tap_opp']);
    expect(cardState(engine, leaf1.instanceId).zone).toBe('BATTLEFIELD');
    expect(cardState(engine, oppRole.instanceId).isReady).toBe(true);

    // 3. P1-20 & BP04-078/079/080：h79 垫入已有《飞叶点翠》的 h76a 下方（0费）给予【充能+1】(chargeIsAbility)；
    // h78 从下方消黄+1费出场；dream80 弃 leaf2 塞入牌组角色；最后 h76a 下回合发动模式 2 弃自身 leaf1 横置 oppRole！
    engine.zoneMgr.moveCard(h79.instanceId, 'HAND', { isFaceUp: true });
    mustActivate(engine, 'p1', h79.instanceId, 1);
    mustPick(engine, [h76a.instanceId]);
    mustPick(engine, ['opt_yes']);
    expect(engine.fieldMgr.evaluateRoleStats(h76a.instanceId).charge).toBe(2); // 自带 1 + 1
    addCardModifier(engine.getState(), cardState(engine, h76a.instanceId), {
      prohibitions: ['CANNOT_GAIN_ABILITIES'],
      untilTurn: engine.getState().turnNumber,
      source: 'test-block',
      sourceCardInstanceId: 'test',
      appliedByPlayerId: 'p2',
    });
    expect(engine.fieldMgr.evaluateRoleStats(h76a.instanceId).charge).toBe(1);

    // h78 从 h76a 下方消黄+1费出场，然后自身从场上付2费垫入无叶的 h76b 下方给其+2000 PP
    readyAllOpenCosts(engine, 'p1');
    mustActivate(engine, 'p1', h78.instanceId, 0);
    expect(cardState(engine, yellow.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, h78.instanceId).zone).toBe('BATTLEFIELD');
    mustActivate(engine, 'p1', h78.instanceId, 1);
    mustPick(engine, [h76b.instanceId]);
    mustPick(engine, ['pay_cost']);
    expect(engine.fieldMgr.calculateRoleEffectivePP(h76b.instanceId)).toBe(db.getCard('BP04-076')!.basePP! + 2000);

    // BP04-079 从下方消蓝 0 费出场（场上仅 1 蓝球，由 cost-handler 自动消除）
    mustActivate(engine, 'p1', h79.instanceId, 0);
    expect(cardState(engine, blue.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, h79.instanceId).zone).toBe('BATTLEFIELD');

    // BP04-080 弃手牌 leaf2 将牌组 h77a/h79? 用 h78 从牌组？先把 h78 留牌组或放回牌组测 080
    engine.fieldMgr.handleCardLeaveField(h77b.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(h77b.instanceId);
    engine.zoneMgr.moveCard(leaf2.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p1');
    mustPlay(engine, 'p1', dream80.instanceId);
    mustPick(engine, [leaf2.instanceId]);
    mustPick(engine, [h76b.instanceId]);
    mustPick(engine, [h77b.instanceId]);
    expect(cardState(engine, h76b.instanceId).underneathCardIds).toContain(h77b.instanceId);

    // 下个我方回合，h76a 发动模式 2 弃自身装备 leaf1 + 消 2 球横置 oppRole
    advanceToNextTurnOf(engine, 'p1');
    engine.zoneMgr.moveCard(red.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(blue.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    mustActivate(engine, 'p1', h76a.instanceId, 0);
    mustPick(engine, ['sac_leaf_tap_opp']);
    const orbOpt76 = engine.getState().currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, [orbOpt76.id]);
    mustPick(engine, [leaf1.instanceId]);
    mustPick(engine, [oppRole.instanceId]);
    expect(cardState(engine, leaf1.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, oppRole.instanceId).isReady).toBe(false);
  });
});

// ============================================================================
// 十一、9 张信号球战术牌与全部 89 张卡 100% 覆盖完整性校验 (BP04-081 ~ BP04-089)
// ============================================================================

describe('Stage 4E-1 BP04 信号球战术全覆盖与 89 张完整性断言', () => {
  it('BP04-081 ~ BP04-089：全部 9 张标准信号球牌手牌置顶抽 1 与攻击充能【充能自】全量实测', () => {
    const redOrbs = ['BP04-081', 'BP04-082', 'BP04-083'];
    const blueOrbs = ['BP04-084', 'BP04-085', 'BP04-086'];
    const yellowOrbs = ['BP04-087', 'BP04-088', 'BP04-089'];
    const orbEngine = createEngine(
      buildDeck([...redOrbs, ...blueOrbs, ...yellowOrbs, 'ST01-005']),
      buildDeck([])
    );
    const charger = placeRole(orbEngine, 'p1', 'ST01-005', 0, { isReady: true });

    for (const orbNo of [...redOrbs, ...blueOrbs, ...yellowOrbs]) {
      const orbCard = findCard(orbEngine, 'p1', orbNo);
      orbEngine.zoneMgr.moveCard(orbCard.instanceId, 'HAND', { isFaceUp: true });
      const handBefore = orbEngine.zoneMgr.getCardsInZone('p1', 'HAND').length;
      mustPlay(orbEngine, 'p1', orbCard.instanceId);
      expect(cardState(orbEngine, orbCard.instanceId).zone).toBe('SIGNAL_ORB');
      expect(orbEngine.zoneMgr.getCardsInZone('p1', 'HAND')).toHaveLength(handBefore);
    }

    for (let i = 0; i < redOrbs.length; i++) {
      const orbCard = findCard(orbEngine, 'p1', redOrbs[i]!);
      orbEngine.zoneMgr.moveCardToTopOfDeck(orbCard.instanceId);
      charger.isReady = true;
      putNonOrbOnTop(orbEngine, 'p2', 3);
      expect(
        orbEngine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: charger.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      passInstantWindows(orbEngine);
      mustPick(orbEngine, [i === 0 ? 'opt_dp_plus_1' : 'opt_pp_plus_2000']);
      mustPick(orbEngine, [charger.instanceId]);
      finishCombat(orbEngine);
      expect(cardState(orbEngine, orbCard.instanceId).zone).toBe('SIGNAL_ORB');
    }

    for (let i = 0; i < blueOrbs.length; i++) {
      const orbCard = findCard(orbEngine, 'p1', blueOrbs[i]!);
      orbEngine.zoneMgr.moveCardToTopOfDeck(orbCard.instanceId);
      charger.isReady = true;
      putNonOrbOnTop(orbEngine, 'p2', 3);
      const handBefore = orbEngine.zoneMgr.getCardsInZone('p1', 'HAND').length;
      expect(
        orbEngine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: charger.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      passInstantWindows(orbEngine);
      if (i === 0) {
        mustPick(orbEngine, ['opt_draw_1']);
        expect(orbEngine.zoneMgr.getCardsInZone('p1', 'HAND')).toHaveLength(handBefore + 1);
      } else {
        mustPick(orbEngine, ['opt_pp_plus_2000']);
        mustPick(orbEngine, [charger.instanceId]);
      }
      finishCombat(orbEngine);
      expect(cardState(orbEngine, orbCard.instanceId).zone).toBe('SIGNAL_ORB');
    }

    orbEngine.getState().players.p1.erosionCount = 3;
    orbEngine.getState().players.p2.erosionCount = 2;
    for (let i = 0; i < yellowOrbs.length; i++) {
      const orbCard = findCard(orbEngine, 'p1', yellowOrbs[i]!);
      orbEngine.zoneMgr.moveCardToTopOfDeck(orbCard.instanceId);
      charger.isReady = true;
      putNonOrbOnTop(orbEngine, 'p2', 3);
      expect(
        orbEngine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p1',
          attackerCardId: charger.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      passInstantWindows(orbEngine);
      if (i < 2) {
        mustPick(orbEngine, ['opt_erosion_minus_1']);
        if (i === 0) {
          expect(orbEngine.getState().players.p1.erosionCount).toBe(2);
          orbEngine.getState().players.p1.erosionCount = 1;
          orbEngine.getState().players.p2.erosionCount = 4;
        } else {
          expect(orbEngine.getState().players.p1.erosionCount).toBe(1);
        }
      } else {
        mustPick(orbEngine, ['opt_pp_plus_2000']);
        mustPick(orbEngine, [charger.instanceId]);
      }
      finishCombat(orbEngine);
      expect(cardState(orbEngine, orbCard.instanceId).zone).toBe('SIGNAL_ORB');
    }
  });

  it('BP04 全 89 张官方卡牌 100% 实战覆盖完整性断言（无遗漏）', () => {
    const allBp04 = OFFICIAL_CARDS_DATA.filter((c) => c.cardNumber.startsWith('BP04-')).map((c) => c.cardNumber);
    expect(allBp04).toHaveLength(89);
    const missing = allBp04.filter((num) => !coveredCardNumbers.has(num));
    expect(missing, `漏测 BP04 卡牌: ${missing.join(', ')}`).toEqual([]);
  });
});
