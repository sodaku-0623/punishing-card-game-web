import { describe, it, expect, vi } from 'vitest';
import { CardType } from '@zhanshuang/shared';
import { OFFICIAL_STARTER_DECKS } from '@zhanshuang/game-rules';
import {
  GameEngine,
  MemoryCardDatabase,
  OFFICIAL_CARDS_DATA,
  addCardModifier,
  getAttachedEquipmentIds,
  sanitizeGameStateForPlayer,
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

function createEngine(p1Deck: string[], p2Deck: string[], seed = 20261202): GameEngine {
  const engine = new GameEngine(
    `stage4e2-${seed}`,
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
  expect(ok, `placeRole(${playerId}, ${cardNumber}, slot=${slotIndex}) 失败`).toBe(true);
  if (options?.enteredEarlier !== false) card.turnEnteredZone = 0;
  if (options?.isReady !== undefined) card.isReady = options.isReady;
  if (cardNumber.startsWith('PR-')) coveredCardNumbers.add(cardNumber);
  return card;
}

function placeAssist(
  engine: GameEngine,
  playerId: string,
  cardNumber: string,
  slotIndex: number,
  options?: { instanceIndex?: number; excludeIds?: Set<string> }
) {
  const card = findCard(engine, playerId, cardNumber, options?.instanceIndex ?? 0, options?.excludeIds);
  engine.zoneMgr.moveCard(card.instanceId, 'HAND', { isFaceUp: true });
  const ok = engine.fieldMgr.playAssistCard(playerId, card.instanceId, slotIndex, { suppressEntryTrigger: true });
  expect(ok, `placeAssist(${playerId}, ${cardNumber}, slot=${slotIndex}) 失败`).toBe(true);
  if (cardNumber.startsWith('PR-')) coveredCardNumbers.add(cardNumber);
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
    if (!picked) {
      throw new Error(`setupOpenCost 未找到满足条件 ${req} 的可用费用卡 (${playerId})`);
    }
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
  if (costCount < totalCount) {
    fillCostZone(engine, playerId, totalCount);
  }
  engine.zoneMgr.syncCostStats(playerId);
}

function readyAllOpenCosts(engine: GameEngine, playerId: string): void {
  for (const c of engine.zoneMgr.getCardsInZone(playerId, 'COST')) {
    if (c.isFaceUp) c.isReady = true;
  }
  engine.zoneMgr.syncCostStats(playerId);
}

function putNonOrbOnTop(engine: GameEngine, playerId: string, count = 3): void {
  const nonOrbs = engine.zoneMgr.getCardsInZone(playerId, 'DECK').filter((c) => {
    if (c.cardNumber === 'PR-030' || c.cardNumber === 'BP03-065' || c.cardNumber === 'BP03-066') return false;
    const def = db.getCard(c.cardNumber);
    return (
      !def?.signalOrb &&
      !def?.rulesText.includes('【充能自】：') &&
      !def?.traits?.includes('万世铭')
    );
  });
  for (const c of nonOrbs.slice(0, count).reverse()) {
    engine.zoneMgr.moveCardToTopOfDeck(c.instanceId);
  }
}

function advanceToNextTurnOf(engine: GameEngine, targetPlayerId: string): void {
  for (let i = 0; i < 16; i++) {
    resolvePendingChoices(engine);
    const st = engine.getState();
    if (st.status === 'FINISHED') return;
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
    const next = engine.getState();
    if (next.activePlayerId === targetPlayerId && next.phase === 'MAIN_PHASE') return;
  }
  expect(engine.getState().activePlayerId).toBe(targetPlayerId);
}

/** 推进完整战斗流程（瞬时窗口 + 阻挡声明放弃 + 待决选择）直到退出战斗 */
function finishCombat(engine: GameEngine): void {
  const st = engine.getState();
  for (let guard = 0; guard < 16 && st.currentCombat; guard++) {
    if (st.currentPendingChoice) {
      resolvePendingChoices(engine);
      continue;
    }
    if (st.timingWindow) {
      passInstantWindows(engine);
      continue;
    }
    if (st.currentCombat.step === 'BLOCK') {
      const defId = st.nonActivePlayerId;
      const res = engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: defId });
      expect(res.success, `放弃阻挡失败: ${res.error}`).toBe(true);
      continue;
    }
    break;
  }
  expect(st.currentCombat).toBeUndefined();
}

function pickChoice(engine: GameEngine, playerId: string, selectedIds: string[]) {
  const ch = engine.getState().currentPendingChoice;
  expect(ch, `期望玩家 ${playerId} 存在待决选择`).toBeDefined();
  const res = engine.dispatchAction({
    type: 'SELECT_CHOICE_OPTION',
    playerId,
    pendingChoiceId: ch!.id,
    selectedIds,
  });
  expect(res.success, res.error).toBe(true);
  return res;
}

function playCard(engine: GameEngine, playerId: string, cardInstanceId: string) {
  const card = cardState(engine, cardInstanceId);
  if (card.cardNumber.startsWith('PR-')) coveredCardNumbers.add(card.cardNumber);
  const res = engine.dispatchAction({ type: 'PLAY_CARD', playerId, cardInstanceId });
  expect(res.success, `PLAY_CARD(${card.cardNumber}) 失败: ${res.error}`).toBe(true);
  return res;
}

function activateCard(engine: GameEngine, playerId: string, sourceCardId: string, abilityIndex = 0) {
  const card = cardState(engine, sourceCardId);
  if (card.cardNumber.startsWith('PR-')) coveredCardNumbers.add(card.cardNumber);
  const res = engine.dispatchAction({
    type: 'ACTIVATE_ABILITY',
    playerId,
    sourceCardId,
    abilityIndex,
  });
  expect(res.success, `ACTIVATE_ABILITY(${card.cardNumber}) 失败: ${res.error}`).toBe(true);
  return res;
}

describe('Stage 4E-2 PR《特典推广卡》全 49 张精确机制与全量正反例回归测试', () => {
  it('1. PR-031 <7 临界 + 确定性 choiceId & PR-048 PEEK_ZONE 私密看背面球与脱敏 + chargeIsAbility', () => {
    const engine = createEngine(
      buildDeck([
        'PR-031',
        'PR-048',
        'PR-048',
        'PR-025',
        'PR-001',
        'PR-002',
        'PR-003',
        'PR-012',
        'PR-013',
        'PR-022',
        'PR-049',
        'PR-016',
      ]),
      buildDeck(['BP01-025', 'ST01-006', 'PR-016'])
    );
    const state = engine.getState();

    const nanami = placeRole(engine, 'p1', 'PR-031', 0, { isReady: true });
    const handLightning = findCard(engine, 'p1', 'PR-025'); // 雷属性
    const nonLightningOrb = findCard(engine, 'p1', 'PR-001'); // 火/非雷属性
    const pr048a = findCard(engine, 'p1', 'PR-048', 0);
    const pr048b = findCard(engine, 'p1', 'PR-048', 1);
    const orbCards = [
      findCard(engine, 'p1', 'PR-002'),
      findCard(engine, 'p1', 'PR-003'),
      findCard(engine, 'p1', 'PR-012'),
      findCard(engine, 'p1', 'PR-013'),
      findCard(engine, 'p1', 'PR-022'),
      findCard(engine, 'p1', 'PR-049'),
    ];
    for (const oc of orbCards) {
      engine.zoneMgr.moveCard(oc.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    }
    setupOpenCost(engine, 'p1', ['LIGHTNING'], 4, new Set([handLightning.instanceId, pr048a.instanceId, pr048b.instanceId]));

    // 确保手牌不含其他雷属性牌
    for (const hc of engine.zoneMgr.getCardsInZone('p1', 'HAND')) {
      if (db.getCard(hc.cardNumber)?.attribute === 'LIGHTNING' && hc.instanceId !== pr048a.instanceId && hc.instanceId !== pr048b.instanceId) {
        engine.zoneMgr.moveCardToBottomOfDeck(hc.instanceId);
      }
    }

    // 反例：信号球 6 张 (< 7) 且手牌没有雷属性牌时拒绝宣言攻击
    putNonOrbOnTop(engine, 'p1', 3);
    putNonOrbOnTop(engine, 'p2', 3);
    const failAtk = engine.dispatchAction({
      type: 'DECLARE_ATTACK',
      playerId: 'p1',
      attackerCardId: nanami.instanceId,
      targetType: 'PLAYER',
    });
    expect(failAtk.success).toBe(false);

    // 正例：信号球 6 张 (< 7) 且手牌有 1 张雷属性牌 -> 触发 PR031_ATTACK_PAY_ORB 且 choiceId 为确定性序列
    engine.zoneMgr.moveCard(handLightning.instanceId, 'HAND', { isFaceUp: true });
    const seqBefore = state.choiceIdSeq ?? 0;
    const okAtk6 = engine.dispatchAction({
      type: 'DECLARE_ATTACK',
      playerId: 'p1',
      attackerCardId: nanami.instanceId,
      targetType: 'PLAYER',
    });
    expect(okAtk6.success, okAtk6.error).toBe(true);
    expect(state.currentPendingChoice?.effectType).toBe('PR031_ATTACK_PAY_ORB');
    expect(state.currentPendingChoice?.id).toMatch(/^choice-pr031-attack-\d+-\d+$/);
    expect(state.choiceIdSeq).toBeGreaterThan(seqBefore);
    pickChoice(engine, 'p1', [handLightning.instanceId]);
    passInstantWindows(engine);
    // 此时信号球区有 7 张（6 明 + 1 背面置于最下方）
    const orbs7 = engine.zoneMgr.getCardsInZone('p1', 'SIGNAL_ORB');
    expect(orbs7).toHaveLength(7);
    expect(orbs7[0]!.instanceId).toBe(handLightning.instanceId);
    expect(orbs7[0]!.isFaceUp).toBe(false);

    // 临界测试：信号球刚好 7 张 (!(< 7)) 且手牌无任何雷属性牌 -> 无需付代价直接攻击！
    cardState(engine, nanami.instanceId).isReady = true;
    for (const hc of engine.zoneMgr.getCardsInZone('p1', 'HAND')) {
      if (db.getCard(hc.cardNumber)?.attribute === 'LIGHTNING') {
        engine.zoneMgr.moveCardToBottomOfDeck(hc.instanceId);
      }
    }
    putNonOrbOnTop(engine, 'p1', 3);
    const okAtk7 = engine.dispatchAction({
      type: 'DECLARE_ATTACK',
      playerId: 'p1',
      attackerCardId: nanami.instanceId,
      targetType: 'PLAYER',
    });
    expect(okAtk7.success, okAtk7.error).toBe(true);
    expect(state.currentPendingChoice?.effectType).not.toBe('PR031_ATTACK_PAY_ORB');
    passInstantWindows(engine);

    // PR-048 模式 1：PEEK_ZONE 私密查看信号球区所有背面牌（含 1 张雷 + 1 张非雷），校验 eligible 与对手脱敏
    engine.zoneMgr.moveCard(nonLightningOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false });
    engine.zoneMgr.moveCard(pr048a.instanceId, 'HAND', { isFaceUp: true });
    playCard(engine, 'p1', pr048a.instanceId);
    pickChoice(engine, 'p1', ['pick_facedown_lightning']);
    const peekChoice = state.currentPendingChoice!;
    expect(peekChoice.effectType).toBe('PRESET_PR_048_ORB_PICK');
    // 应展示全部 2 张背面球，雷属性 eligible=true，非雷 eligible=false
    expect(peekChoice.options).toHaveLength(2);
    const lgtOpt = peekChoice.options.find((o) => o.id === handLightning.instanceId)!;
    const nonLgtOpt = peekChoice.options.find((o) => o.id === nonLightningOrb.instanceId)!;
    expect((lgtOpt.payload as { eligible?: boolean } | undefined)?.eligible).toBe(true);
    expect((nonLgtOpt.payload as { eligible?: boolean } | undefined)?.eligible).toBe(false);
    // 脱敏验证：p2 看不到背面信号球的真身或待选选项详情
    const p2View = sanitizeGameStateForPlayer(state, 'p2');
    expect(p2View.currentPendingChoice).toBeUndefined();
    expect(p2View.opponentPendingChoice).toBeDefined();
    expect('options' in p2View.opponentPendingChoice!).toBe(false);
    const p1FaceDownInP2View = Object.values(p2View.publicCards).filter(
      (c) => c.controllerPlayerId === 'p1' && c.zone === 'SIGNAL_ORB' && !c.isFaceUp
    );
    expect(p1FaceDownInP2View).toHaveLength(2);
    expect(p1FaceDownInP2View.every((o) => o.cardNumber === 'HIDDEN_ORB')).toBe(true);
    expect(p2View.publicCards[handLightning.instanceId]).toBeUndefined();
    expect(p2View.publicCards[nonLightningOrb.instanceId]).toBeUndefined();
    pickChoice(engine, 'p1', [handLightning.instanceId]);
    expect(cardState(engine, handLightning.instanceId).zone).toBe('HAND');
    expect(cardState(engine, pr048a.instanceId).zone).toBe('SIGNAL_ORB');
    expect(engine.zoneMgr.getCardsInZone('p1', 'SIGNAL_ORB')[0]!.instanceId).toBe(pr048a.instanceId);

    // PR-048 模式 2：chargeIsAbility 验证（先充能+1 -> 再失能丢失 -> 失能后再放 PR-048 仍保留 Q&A·3）
    engine.zoneMgr.moveCard(pr048b.instanceId, 'HAND', { isFaceUp: true });
    playCard(engine, 'p1', pr048b.instanceId);
    pickChoice(engine, 'p1', ['buff_nanami']);
    pickChoice(engine, 'p1', [nanami.instanceId]);
    expect(engine.fieldMgr.calculateRoleEffectivePP(nanami.instanceId)).toBe(4000);
    expect(engine.fieldMgr.evaluateRoleStats(nanami.instanceId).charge).toBe(2);

    // 让 p2 发动 BP01-025 归途伴风雪使 PR-031 失去能力：先获的 chargeIsAbility +1 必须随失能一并失去！
    advanceToNextTurnOf(engine, 'p2');
    placeRole(engine, 'p2', 'PR-016', 0);
    const bp01025 = findCard(engine, 'p2', 'BP01-025');
    engine.zoneMgr.moveCard(bp01025.instanceId, 'HAND', { isFaceUp: true });
    setupOpenCost(engine, 'p2', ['LIGHTNING'], 4, new Set([bp01025.instanceId]));
    playCard(engine, 'p2', bp01025.instanceId);
    pickChoice(engine, 'p2', [nanami.instanceId]);
    resolvePendingChoices(engine);
    expect(engine.fieldMgr.evaluateRoleStats(nanami.instanceId).abilitiesLost).toBe(true);
    expect(engine.fieldMgr.evaluateRoleStats(nanami.instanceId).charge).toBe(1);

    // Q&A·3：若先失去能力再由 PR-048 赋予充能+1 (无 CANNOT_GAIN_ABILITIES)，后获充能保留
    engine.zoneMgr.moveCard(pr048b.instanceId, 'HAND', { isFaceUp: true });
    advanceToNextTurnOf(engine, 'p1');
    // p1 再由 p2 贴一次失能（用 p2 攻击/回合）或先在 p2 回合测试：这里回到 p1 回合后再次于失能状态下发动 pr048b
    addCardModifier(state, nanami, { loseAbilities: true, untilTurn: state.turnNumber, source: 'TEST_LOSE' });
    expect(engine.fieldMgr.evaluateRoleStats(nanami.instanceId).charge).toBe(1);
    playCard(engine, 'p1', pr048b.instanceId);
    pickChoice(engine, 'p1', ['buff_nanami']);
    pickChoice(engine, 'p1', [nanami.instanceId]);
    expect(engine.fieldMgr.evaluateRoleStats(nanami.instanceId).charge).toBe(2);
  });

  it('2. PR-014 银晕辉光：isBeingAttacked + 升变判定 + hasUsableInstant 窗口自动跳过与每人每回合1张', () => {
    const engine = createEngine(
      buildDeck(['ST01-004', 'ST01-002', 'ST01-005', 'PR-011', 'ST04-005']),
      buildDeck(['ST02-001', 'PR-005', 'ST02-004', 'ST02-004', 'PR-014', 'PR-014', 'PR-035'], 'ST02')
    );
    const state = engine.getState();

    const atk1 = placeRole(engine, 'p1', 'ST01-004', 0, { isReady: true });
    const atk2 = placeRole(engine, 'p1', 'ST01-002', 1, { isReady: true });
    const atk3 = placeRole(engine, 'p1', 'ST01-005', 2, { isReady: true });
    putNonOrbOnTop(engine, 'p1', 5);
    putNonOrbOnTop(engine, 'p2', 5);

    const lunaAsc = placeRole(engine, 'p2', 'ST02-001', 0, { isReady: false }); // 升变《露娜·银冕》
    const lunaNonAsc = placeRole(engine, 'p2', 'PR-005', 1, { isReady: false }); // 非升变《露娜·银冕》
    const otherRole = placeRole(engine, 'p2', 'ST02-004', 2, { isReady: false });
    const pr014a = findCard(engine, 'p2', 'PR-014', 0);
    const pr014b = findCard(engine, 'p2', 'PR-014', 1);
    const pr035 = findCard(engine, 'p2', 'PR-035');
    setupOpenCost(engine, 'p2', ['DARK', 'DARK'], 4, new Set([pr014a.instanceId, pr014b.instanceId, pr035.instanceId]));
    engine.zoneMgr.moveCard(pr014a.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr014b.instanceId, 'HAND', { isFaceUp: true });

    // 1) 反例：攻击对象为 PLAYER（场上虽有横置的升变《露娜·银冕》），p2 手牌仅有 PR-014 时瞬时窗口直接自动跳过
    const p2Erosion0 = state.players['p2']!.erosionCount;
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: atk1.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(state.timingWindow).toBeUndefined();
    expect(state.players['p2']!.erosionCount).toBe(p2Erosion0 + 1);

    // 2) 反例：攻击非升变《露娜·银冕》(PR-005) 或其他角色时，即便借 PR-035 停住窗口，打出 PR-014 仍被拒绝
    engine.zoneMgr.moveCard(pr035.instanceId, 'HAND', { isFaceUp: true });
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: atk2.instanceId,
        targetType: 'CHARACTER',
        targetCardId: lunaNonAsc.instanceId,
      }).success
    ).toBe(true);
    expect(state.timingWindow?.priorityPlayerId).toBe('p2');
    const badOnNonAsc = engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: pr014a.instanceId });
    expect(badOnNonAsc.success).toBe(false);
    passInstantWindows(engine);

    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: atk3.instanceId,
        targetType: 'CHARACTER',
        targetCardId: otherRole.instanceId,
      }).success
    ).toBe(true);
    const badOnOther = engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: pr014a.instanceId });
    expect(badOnOther.success).toBe(false);
    passInstantWindows(engine);

    // 3) 正例：攻击目标为升变《露娜·银冕》(ST02-001) 时成功发动并改向 PLAYER；同回合第 2 张被限 1 拒绝
    // 注意：前序失败行动会触发状态回滚替换实例对象，须通过 cardState 重新读取引用
    cardState(engine, atk1.instanceId).isReady = true;
    cardState(engine, atk2.instanceId).isReady = true;
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: atk1.instanceId,
        targetType: 'CHARACTER',
        targetCardId: lunaAsc.instanceId,
      }).success
    ).toBe(true);
    expect(state.timingWindow?.priorityPlayerId).toBe('p2');
    const p2ErosionBeforeRedirect = state.players['p2']!.erosionCount;
    playCard(engine, 'p2', pr014a.instanceId);
    pickChoice(engine, 'p2', ['opt_yes']);
    expect(state.currentCombat?.targetType).toBe('PLAYER');
    passInstantWindows(engine);
    expect(state.players['p2']!.erosionCount).toBe(p2ErosionBeforeRedirect + 1);
    expect(cardState(engine, lunaAsc.instanceId).zone).toBe('BATTLEFIELD');

    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: atk2.instanceId,
        targetType: 'CHARACTER',
        targetCardId: lunaAsc.instanceId,
      }).success
    ).toBe(true);
    const secondPlay = engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: pr014b.instanceId });
    expect(secondPlay.success).toBe(false);
    passInstantWindows(engine);
  });

  it('3. PR-018 决意 & PR-021 心象边境：isInCombat / isAttacking / 仅限战斗伤害1 / PR-021 含搭档不含下方', () => {
    // 3A: PR-018 模式 1 (isInCombat 仅选战斗中《含英·檀心》) 与模式 2 (isAttacking + COMBAT_DAMAGE 限伤1)
    const engine = createEngine(
      buildDeck(['BP02-040', 'BP02-041', 'ST01-006', 'ST01-002', 'PR-018', 'BP02-047', 'BP02-047', 'PR-009']),
      buildDeck(['PR-018', 'BP02-047', 'BP02-047', 'PR-009', 'PR-021', 'PR-029', 'PR-029', 'PR-029', 'ST01-001', 'BP04-045'])
    );
    const state = engine.getState();

    const hanyingCombat = placeRole(engine, 'p1', 'BP02-040', 0, { isReady: true });
    const hanyingIdle = placeRole(engine, 'p1', 'BP02-041', 1, { isReady: true });
    const dp2Attacker = placeRole(engine, 'p1', 'ST01-006', 2, { isReady: true }); // baseDP=2
    const p1IdleRole = placeRole(engine, 'p1', 'ST01-002', 3, { isReady: true });

    const p1Pr018 = findCard(engine, 'p1', 'PR-018');
    const p1Feiye = findCards(engine, 'p1', 'BP02-047');
    engine.zoneMgr.moveCard(p1Feiye[0]!.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(p1Feiye[1]!.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(p1Pr018.instanceId, 'HAND', { isFaceUp: true });
    setupOpenCost(engine, 'p1', ['PHYSICAL'], 4, new Set([p1Pr018.instanceId]));

    const p2Pr018 = findCard(engine, 'p2', 'PR-018');
    const p2Feiye = findCards(engine, 'p2', 'BP02-047');
    engine.zoneMgr.moveCard(p2Feiye[0]!.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Feiye[1]!.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Pr018.instanceId, 'HAND', { isFaceUp: true });
    setupOpenCost(engine, 'p2', ['PHYSICAL', 'FIRE'], 4, new Set([p2Pr018.instanceId]));

    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 4);

    // p1 用 hanyingCombat 攻击，发动 p1Pr018 模式 1：候选只能包含 hanyingCombat，不能包含 hanyingIdle！
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: hanyingCombat.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    playCard(engine, 'p1', p1Pr018.instanceId);
    pickChoice(engine, 'p1', ['opt_yes']);
    pickChoice(engine, 'p1', [p1Feiye[0]!.instanceId, p1Feiye[1]!.instanceId]);
    pickChoice(engine, 'p1', ['buff_hanying']);
    const buffOpts18 = state.currentPendingChoice!.options.map((o) => o.id);
    expect(buffOpts18).toEqual([hanyingCombat.instanceId]);
    expect(buffOpts18).not.toContain(hanyingIdle.instanceId);
    const baseHanyingPP = engine.fieldMgr.calculateRoleEffectivePP(hanyingCombat.instanceId);
    pickChoice(engine, 'p1', [hanyingCombat.instanceId]);
    expect(engine.fieldMgr.calculateRoleEffectivePP(hanyingCombat.instanceId)).toBe(baseHanyingPP + 2000);
    passInstantWindows(engine);
    expect(engine.fieldMgr.calculateRoleEffectivePP(hanyingCombat.instanceId)).toBe(baseHanyingPP);

    // p1 用 DP=2 的 dp2Attacker 攻击，p2 发动 p2Pr018 模式 2：候选仅包含 dp2Attacker，不含未攻击的 p1IdleRole
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: dp2Attacker.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    const p2ErosionBefore18 = state.players['p2']!.erosionCount;
    playCard(engine, 'p2', p2Pr018.instanceId);
    pickChoice(engine, 'p2', ['opt_yes']);
    pickChoice(engine, 'p2', [p2Feiye[0]!.instanceId, p2Feiye[1]!.instanceId]);
    pickChoice(engine, 'p2', ['cap_damage_1']);
    const capOpts18 = state.currentPendingChoice!.options.map((o) => o.id);
    expect(capOpts18).toEqual([dp2Attacker.instanceId]);
    expect(capOpts18).not.toContain(p1IdleRole.instanceId);
    pickChoice(engine, 'p2', [dp2Attacker.instanceId]);

    // damageScope: 'COMBAT_DAMAGE' 验证：直接效果伤害(DIRECT_DAMAGE) 2 点不被限伤1，而战斗伤害被限制为 1
    const directCheck18 = engine.replacementEngine.interceptDealDamageDetailed('p2', 2, dp2Attacker.instanceId, undefined, {
      applyMode: 'DIRECT_DAMAGE',
    });
    expect(directCheck18.amount).toBe(2);
    passInstantWindows(engine);
    expect(state.players['p2']!.erosionCount).toBe(p2ErosionBefore18 + 1);

    // 3B: PR-021 心象边境：排除下方牌《丽芙·极昼》、包含搭档《丽芙·极昼》、模式 2 isAttacking + COMBAT_DAMAGE
    const p2Host = placeRole(engine, 'p2', 'BP04-045', 0, { isReady: false });
    const livUnder = findCard(engine, 'p2', 'PR-029', 0);
    const livPartner = findCard(engine, 'p2', 'PR-029', 1);
    expect(engine.fieldMgr.placeCardUnderneath(livUnder.instanceId, p2Host.instanceId)).toBe(true);
    const p2Pr021 = findCard(engine, 'p2', 'PR-021');
    engine.zoneMgr.moveCard(p2Pr021.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p2');

    // 反例：若《丽芙·极昼》仅存在于角色下方 (underneathCardIds)，PR-021 不弹出确认框也无法将其送墓
    cardState(engine, dp2Attacker.instanceId).isReady = true;
    putNonOrbOnTop(engine, 'p1', 4);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: dp2Attacker.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    playCard(engine, 'p2', p2Pr021.instanceId);
    expect(state.currentPendingChoice).toBeUndefined();
    expect(cardState(engine, livUnder.instanceId).zone).toBe('BATTLEFIELD');
    expect(cardState(engine, p2Host.instanceId).underneathCardIds).toContain(livUnder.instanceId);
    finishCombat(engine);

    // 正例：将《丽芙·极昼》设为协战搭档位 (partnerCardId)，PR-021 可选中搭档位并排除下方牌，将搭档送墓并限制攻击者战斗伤害为 1
    expect(engine.fieldMgr.attachPartner('p2', p2Host.instanceId, livPartner.instanceId)).toBe(true);
    engine.zoneMgr.moveCard(p2Pr021.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p2');
    cardState(engine, dp2Attacker.instanceId).isReady = true;
    putNonOrbOnTop(engine, 'p1', 4);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: dp2Attacker.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    const p2ErosionBefore21 = state.players['p2']!.erosionCount;
    playCard(engine, 'p2', p2Pr021.instanceId);
    pickChoice(engine, 'p2', ['opt_yes']);
    const sacOpts21 = state.currentPendingChoice!.options.map((o) => o.id);
    expect(sacOpts21).toContain(livPartner.instanceId);
    expect(sacOpts21).not.toContain(livUnder.instanceId);
    pickChoice(engine, 'p2', [livPartner.instanceId]);
    pickChoice(engine, 'p2', ['cap_damage_1']);
    const capOpts21 = state.currentPendingChoice!.options.map((o) => o.id);
    expect(capOpts21).toEqual([dp2Attacker.instanceId]);
    expect(capOpts21).not.toContain(p1IdleRole.instanceId);
    pickChoice(engine, 'p2', [dp2Attacker.instanceId]);
    expect(cardState(engine, livPartner.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, p2Host.instanceId).partnerCardId).toBeUndefined();
    const directCheck21 = engine.replacementEngine.interceptDealDamageDetailed('p2', 2, dp2Attacker.instanceId, undefined, {
      applyMode: 'DIRECT_DAMAGE',
    });
    expect(directCheck21.amount).toBe(2);
    finishCombat(engine);
    expect(state.players['p2']!.erosionCount).toBe(p2ErosionBefore21 + 1);
  });

  it('3B. PR-021 模式 1 isInCombat 精确筛选正反例', () => {
    const engine = createEngine(
      buildDeck(['PR-004']),
      buildDeck(['PR-021', 'PR-029', 'PR-029', 'PR-029', 'ST01-002'])
    );
    const state = engine.getState();
    const attacker = placeRole(engine, 'p1', 'PR-004', 0, { isReady: true }); // basePP=5000
    const livAttacked = placeRole(engine, 'p2', 'PR-029', 0, { isReady: false, instanceIndex: 0 });
    const livIdle = placeRole(engine, 'p2', 'PR-029', 1, { isReady: false, instanceIndex: 1 });
    const livSac = placeRole(engine, 'p2', 'PR-029', 2, { isReady: false, instanceIndex: 2 });
    placeRole(engine, 'p2', 'ST01-002', 3, { isReady: true }); // 让战斗在 FREE_TIMING 后停在 BLOCK 步骤，便于验证战斗中 PP=6500
    const pr021 = findCard(engine, 'p2', 'PR-021');
    engine.zoneMgr.moveCard(pr021.instanceId, 'HAND', { isFaceUp: true });
    setupOpenCost(engine, 'p2', ['FIRE'], 4, new Set([pr021.instanceId]));
    putNonOrbOnTop(engine, 'p1', 4);

    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: attacker.instanceId,
        targetType: 'CHARACTER',
        targetCardId: livAttacked.instanceId,
      }).success
    ).toBe(true);

    playCard(engine, 'p2', pr021.instanceId);
    pickChoice(engine, 'p2', ['opt_yes']);
    pickChoice(engine, 'p2', [livSac.instanceId]);
    pickChoice(engine, 'p2', ['buff_liv']);
    const buffOpts = state.currentPendingChoice!.options.map((o) => o.id);
    expect(buffOpts).toEqual([livAttacked.instanceId]);
    expect(buffOpts).not.toContain(livIdle.instanceId);
    pickChoice(engine, 'p2', [livAttacked.instanceId]);
    expect(engine.fieldMgr.calculateRoleEffectivePP(livAttacked.instanceId)).toBe(6500);
    finishCombat(engine);
    // 6500 > 5000：livAttacked 抵御攻击留在战场，战斗结束后 PP 恢复 4500
    expect(cardState(engine, livAttacked.instanceId).zone).toBe('BATTLEFIELD');
    expect(engine.fieldMgr.calculateRoleEffectivePP(livAttacked.instanceId)).toBe(4500);
  });

  it('4. PR-019 徽羽 / PR-024 海妲魔女 / PR-039 加百列：多张置底精确排底顺序与次数限制', () => {
    const engine = createEngine(
      buildDeck([
        'PR-019',
        'BP01-037',
        'PR-024',
        'PR-024',
        'PR-039',
        'PR-023',
        'PR-025',
        'PR-026',
        'PR-027',
        'PR-036',
        'PR-037',
        'PR-038',
      ]),
      buildDeck([])
    );
    const state = engine.getState();

    // 1) PR-019 徽羽：顶 4 张为 [wsm, c1, c2, c3]，拿 wsm，0 曲·启明，余 3 张按 [c3, c1, c2] 排底
    const pr019 = placeAssist(engine, 'p1', 'PR-019', 0);
    const wsm = findCard(engine, 'p1', 'BP01-037');
    const c1 = findCard(engine, 'p1', 'PR-023');
    const c2 = findCard(engine, 'p1', 'PR-025');
    const c3 = findCard(engine, 'p1', 'PR-026');
    for (const c of [wsm, c1, c2, c3]) {
      engine.zoneMgr.moveCardToTopOfDeck(c.instanceId);
    }
    const discard19 = engine.zoneMgr.getCardsInZone('p1', 'HAND')[0]!;
    activateCard(engine, 'p1', pr019.instanceId);
    pickChoice(engine, 'p1', [discard19.instanceId]);
    pickChoice(engine, 'p1', [wsm.instanceId]);
    pickChoice(engine, 'p1', []);
    expect(state.currentPendingChoice?.effectType).toBe('DSL_ORDER_MOVE_PR-019');
    pickChoice(engine, 'p1', [c3.instanceId, c1.instanceId, c2.instanceId]);
    const deck19 = engine.zoneMgr.getCardsInZone('p1', 'DECK');
    expect(deck19.slice(-3).map((c) => c.instanceId)).toEqual([c3.instanceId, c1.instanceId, c2.instanceId]);

    // 2) PR-024 海妲魔女：顶 4 张拿 1 张进墓地，余 3 张精确排底，且同回合第 2 张被拒绝
    const pr024a = findCard(engine, 'p1', 'PR-024', 0);
    const pr024b = findCard(engine, 'p1', 'PR-024', 1);
    const d1 = findCard(engine, 'p1', 'PR-027');
    const d2 = findCard(engine, 'p1', 'PR-036');
    const d3 = findCard(engine, 'p1', 'PR-037');
    const d4 = findCard(engine, 'p1', 'PR-038');
    for (const c of [d4, d3, d2, d1]) {
      engine.zoneMgr.moveCardToTopOfDeck(c.instanceId);
    }
    engine.zoneMgr.moveCard(pr024a.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr024b.instanceId, 'HAND', { isFaceUp: true });
    activateCard(engine, 'p1', pr024a.instanceId);
    pickChoice(engine, 'p1', [d1.instanceId]); // d1 进墓地
    expect(state.currentPendingChoice?.effectType).toBe('DSL_ORDER_MOVE_PR-024');
    pickChoice(engine, 'p1', [d4.instanceId, d2.instanceId, d3.instanceId]);
    expect(cardState(engine, d1.instanceId).zone).toBe('GRAVEYARD');
    const deck24 = engine.zoneMgr.getCardsInZone('p1', 'DECK');
    expect(deck24.slice(-3).map((c) => c.instanceId)).toEqual([d4.instanceId, d2.instanceId, d3.instanceId]);
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: pr024b.instanceId, abilityIndex: 0 }).success).toBe(false);

    // 3) PR-039 加百列：墓地 3 张按 [g3, g1, g2] 排底 + 牺牲战场 2 张后复活出场
    const f1 = placeRole(engine, 'p1', 'PR-023', 1);
    const f2 = placeRole(engine, 'p1', 'PR-025', 2);
    const g1 = d1; // PR-027，已在步骤 2 进墓地
    const g2 = d2; // PR-036
    const g3 = d3; // PR-037
    engine.zoneMgr.moveCard(g2.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(g3.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const pr039 = findCard(engine, 'p1', 'PR-039');
    engine.zoneMgr.moveCard(pr039.instanceId, 'GRAVEYARD', { isFaceUp: true });
    activateCard(engine, 'p1', pr039.instanceId);
    pickChoice(engine, 'p1', [g1.instanceId, g2.instanceId, g3.instanceId]);
    pickChoice(engine, 'p1', [f1.instanceId, f2.instanceId]);
    expect(state.currentPendingChoice?.effectType).toBe('DSL_ORDER_MOVE_PR-039');
    pickChoice(engine, 'p1', [g3.instanceId, g1.instanceId, g2.instanceId]);
    const deck39 = engine.zoneMgr.getCardsInZone('p1', 'DECK');
    expect(deck39.slice(-3).map((c) => c.instanceId)).toEqual([g3.instanceId, g1.instanceId, g2.instanceId]);
    expect(cardState(engine, pr039.instanceId).zone).toBe('BATTLEFIELD');
  });

  it('5. PR-029 仅非信号球洗回 (DECK>10不触发 / <=10保留信号球在墓地) & PR-030 正常出场与充能自', () => {
    const engine = createEngine(
      buildDeck(['PR-029', 'PR-029', 'PR-030', 'PR-030', 'PR-030', 'PR-001', 'PR-003', 'PR-035']),
      buildDeck([])
    );
    const state = engine.getState();

    // PR-030 去掉错误的 isSignalOrbCard 后可作为 2 费火属性角色正常从手牌使用出场
    const pr030Field = findCard(engine, 'p1', 'PR-030', 0);
    const pr030Charge = findCard(engine, 'p1', 'PR-030', 1);
    const pr030Hand = findCard(engine, 'p1', 'PR-030', 2);
    const pr029a = findCard(engine, 'p1', 'PR-029', 0);
    const pr029b = findCard(engine, 'p1', 'PR-029', 1);
    const gyOrb = findCard(engine, 'p1', 'PR-001');
    const blueOrb = findCard(engine, 'p1', 'PR-003');
    const gyNonOrb = findCard(engine, 'p1', 'PR-035');

    setupOpenCost(
      engine,
      'p1',
      ['FIRE'],
      6,
      new Set([pr030Field.instanceId, pr030Charge.instanceId, pr030Hand.instanceId, pr029a.instanceId, pr029b.instanceId, gyOrb.instanceId, blueOrb.instanceId, gyNonOrb.instanceId])
    );
    engine.zoneMgr.moveCard(pr030Field.instanceId, 'HAND', { isFaceUp: true });
    playCard(engine, 'p1', pr030Field.instanceId);
    expect(cardState(engine, pr030Field.instanceId).zone).toBe('BATTLEFIELD');

    // PR-030 充能自：攻击时翻出 PR-030 消蓝球从手牌出场第 2 张《里·超刻》
    pr030Field.turnEnteredZone = 0;
    pr030Field.isReady = true;
    engine.zoneMgr.moveCard(pr030Hand.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(blueOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCardToTopOfDeck(pr030Charge.instanceId);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: pr030Field.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    passInstantWindows(engine);
    expect(state.currentPendingChoice?.effectType).toBe('PR030_CHARGE_AUTO_ORB');
    pickChoice(engine, 'p1', [blueOrb.instanceId]);
    // 仅 1 张可出场《里·超刻》时自动部署出场，无需额外选牌
    expect(cardState(engine, pr030Charge.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, blueOrb.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, pr030Hand.instanceId).zone).toBe('BATTLEFIELD');

    // PR-029 反例：牌组 > 10 张 (如 11 张) 时不洗回墓地非信号球
    engine.zoneMgr.moveCard(gyOrb.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(gyNonOrb.instanceId, 'GRAVEYARD', { isFaceUp: true });
    while (engine.zoneMgr.getCardsInZone('p1', 'DECK').length > 11) {
      const top = engine.zoneMgr.getCardsInZone('p1', 'DECK')[0]!;
      engine.zoneMgr.moveCard(top.instanceId, 'HAND', { isFaceUp: true });
    }
    expect(engine.zoneMgr.getCardsInZone('p1', 'DECK')).toHaveLength(11);
    engine.zoneMgr.moveCard(pr029a.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p1');
    playCard(engine, 'p1', pr029a.instanceId);
    expect(state.currentPendingChoice).toBeUndefined();
    expect(cardState(engine, gyNonOrb.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, gyOrb.instanceId).zone).toBe('GRAVEYARD');

    // PR-029 正例：牌组 <= 10 张 (移走 1 张至 10 张) 时无需选牌直接将全部非信号球洗回牌组（只洗切1次），信号球留在墓地！
    const extraDeck = engine.zoneMgr.getCardsInZone('p1', 'DECK')[0]!;
    engine.zoneMgr.moveCard(extraDeck.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.zoneMgr.getCardsInZone('p1', 'DECK')).toHaveLength(10);
    engine.zoneMgr.moveCard(pr029b.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p1');
    const shuffleSpy29 = vi.spyOn(engine.zoneMgr, 'shuffleDeck');
    playCard(engine, 'p1', pr029b.instanceId);
    expect(state.currentPendingChoice).toBeUndefined();
    expect(cardState(engine, gyNonOrb.instanceId).zone).toBe('DECK');
    expect(cardState(engine, gyOrb.instanceId).zone).toBe('GRAVEYARD');
    expect(shuffleSpy29).toHaveBeenCalledTimes(1);
    shuffleSpy29.mockRestore();
  });

  it('6. PR-033 绚烂即兴秀：不足5张明费《艾拉》不部署 + 5张明费部署2不同编号 + 离顶层不再置底', () => {
    const engine = createEngine(
      buildDeck([
        'PR-033',
        'PR-033',
        'BP03-054',
        'BP03-054',
        'BP03-054',
        'BP03-054',
        'BP03-054',
        'ST04-005',
        'ST04-005',
        'PR-004',
        'ST04-006',
      ]),
      buildDeck([])
    );
    const state = engine.getState();

    const pr033a = findCard(engine, 'p1', 'PR-033', 0);
    const pr033b = findCard(engine, 'p1', 'PR-033', 1);
    const aylas = findCards(engine, 'p1', 'BP03-054');
    const ice1 = findCard(engine, 'p1', 'ST04-005', 0);
    const ice1Dup = findCard(engine, 'p1', 'ST04-005', 1);
    const ice2 = findCard(engine, 'p1', 'PR-004');

    // 先放 4 张明费 + 1 张暗费《艾拉·万华》(3.6.3.b.2 暗费不计入) -> 不触发部署
    for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) {
      engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
    }
    for (let i = 0; i < 4; i++) {
      engine.zoneMgr.moveCard(aylas[i]!.instanceId, 'COST', { isFaceUp: true, isReady: true });
    }
    engine.zoneMgr.moveCard(aylas[4]!.instanceId, 'COST', { isFaceUp: false, isReady: true });
    engine.zoneMgr.moveCard(ice1.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.moveCard(ice1Dup.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.moveCard(ice2.instanceId, 'COST', { isFaceUp: true, isReady: true });
    fillCostZone(engine, 'p1', 10);
    engine.zoneMgr.syncCostStats('p1');
    engine.zoneMgr.moveCard(pr033a.instanceId, 'HAND', { isFaceUp: true });
    playCard(engine, 'p1', pr033a.instanceId);
    expect(state.currentPendingChoice).toBeUndefined();

    // 翻明第 5 张《艾拉·万华》，部署两张冰角色 (拒绝同卡号后改选 ice1 + ice2)
    engine.zoneMgr.moveCard(aylas[4]!.instanceId, 'COST', { isFaceUp: true, isReady: true });
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(pr033b.instanceId, 'HAND', { isFaceUp: true });
    playCard(engine, 'p1', pr033b.instanceId);
    const dupAttempt = engine.dispatchAction({
      type: 'SELECT_CHOICE_OPTION',
      playerId: 'p1',
      pendingChoiceId: state.currentPendingChoice!.id,
      selectedIds: [ice1.instanceId, ice1Dup.instanceId],
    });
    expect(dupAttempt.success).toBe(false);
    pickChoice(engine, 'p1', [ice1.instanceId, ice2.instanceId]);
    resolvePendingChoices(engine);
    expect(cardState(engine, ice1.instanceId).zone).toBe('BATTLEFIELD');
    expect(cardState(engine, ice2.instanceId).zone).toBe('BATTLEFIELD');
    expect(
      engine.getState().delayedTriggers?.filter(
        (d) => d.abilityId === 'DELAYED_END_OF_TURN_TO_DECK_BOTTOM' && d.triggerTurn === engine.getState().turnNumber + 1
      ).length
    ).toBe(2);
    // 将 ice2 置入其他角色下方（离开顶层卡位），ice1 留在原位
    const hostRole = placeRole(engine, 'p1', 'ST04-006', 3);
    expect(engine.fieldMgr.placeCardUnderneath(ice2.instanceId, hostRole.instanceId)).toBe(true);

    // 结束 p1 本回合 -> p2 回合结束时：ice1 置入牌组底，已离顶层的 ice2 不再被置底！
    advanceToNextTurnOf(engine, 'p2');
    advanceToNextTurnOf(engine, 'p1');
    expect(cardState(engine, ice1.instanceId).zone).toBe('DECK');
    expect(cardState(engine, ice2.instanceId).zone).toBe('BATTLEFIELD');
    expect(cardState(engine, hostRole.instanceId).underneathCardIds).toContain(ice2.instanceId);
  });

  it('7. PR-034 另一人 & PR-017 雪歌：<艺术协会>非角色瞬时校验 + 仅选攻击中角色 + 阻断战斗伤害/贯通但不挡直伤', () => {
    const engine = createEngine(
      buildDeck(['ST01-001', 'ST01-002', 'BP04-017']),
      buildDeck([
        'PR-034',
        'PR-034',
        'PR-017',
        'PR-009',
        'BP01-056',
        'BP01-056',
        'BP01-056',
        'BP01-019',
        'BP01-019',
        'PR-001',
        'PR-002',
        'PR-003',
      ])
    );
    const state = engine.getState();

    const attacker = placeRole(engine, 'p1', 'BP04-017', 0, { isReady: true });
    const idleAttacker = placeRole(engine, 'p1', 'ST01-002', 1, { isReady: true });
    const p2Pr034 = findCard(engine, 'p2', 'PR-034', 0);
    const p2Pr034b = findCard(engine, 'p2', 'PR-034', 1);
    const assist17 = findCard(engine, 'p2', 'PR-017');
    setupOpenCost(engine, 'p2', ['LIGHTNING', 'LIGHTNING'], 4, new Set([p2Pr034.instanceId, p2Pr034b.instanceId, assist17.instanceId]));
    engine.zoneMgr.moveCard(p2Pr034.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Pr034b.instanceId, 'HAND', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 4);

    // 反例：p2 战场没有任何<艺术协会>卡 -> PR-034 不可使用（且被自动跳过窗口）
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: attacker.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(state.timingWindow).toBeUndefined();
    passInstantWindows(engine);

    // 正例：仅在 p2 战场放置非角色<艺术协会>辅助机 PR-017 雪歌（无任何<艺术协会>角色），PR-034 即可正常通过前置校验并打开瞬时窗口！
    placeAssist(engine, 'p2', 'PR-017', 0);
    attacker.isReady = true;
    state.players['p2']!.damageTakenThisTurn = 3;
    putNonOrbOnTop(engine, 'p1', 4);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: attacker.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(state.timingWindow?.priorityPlayerId).toBe('p2');

    // 模式 2：候选只能有攻击中的 attacker，不能有未攻击的 idleAttacker
    const p2ErosionBefore34 = state.players['p2']!.erosionCount;
    playCard(engine, 'p2', p2Pr034.instanceId);
    pickChoice(engine, 'p2', ['prevent_damage']);
    const targetOpts34 = state.currentPendingChoice!.options.map((o) => o.id);
    expect(targetOpts34).toEqual([attacker.instanceId]);
    expect(targetOpts34).not.toContain(idleAttacker.instanceId);
    pickChoice(engine, 'p2', [attacker.instanceId]);
    expect(engine.continuousEffects.hasProhibition(attacker.instanceId, 'CANNOT_DEAL_DAMAGE')).toBe(true);

    // 验证 CANNOT_DEAL_DAMAGE 阻断该攻击者的伤害，但不误阻断未受限卡牌 (idleAttacker) 的直接效果伤害
    const p2ErosionBeforeSelfDirect = state.players['p2']!.erosionCount;
    engine.zoneMgr.applyDamageToPlayer('p2', 1, attacker.instanceId);
    expect(state.players['p2']!.erosionCount).toBe(p2ErosionBeforeSelfDirect);
    const p2ErosionBeforeOtherDirect = state.players['p2']!.erosionCount;
    engine.zoneMgr.applyDamageToPlayer('p2', 1, idleAttacker.instanceId);
    expect(state.players['p2']!.erosionCount).toBe(p2ErosionBeforeOtherDirect + 1);
    passInstantWindows(engine);
    expect(state.players['p2']!.erosionCount).toBe(p2ErosionBefore34 + 1);
    expect(engine.continuousEffects.hasProhibition(attacker.instanceId, 'CANNOT_DEAL_DAMAGE')).toBe(false);

    // 顺带验证 PR-034 模式 1 抽 1 张牌 & PR-017 发动【起】增益《赛琳娜·希声》
    advanceToNextTurnOf(engine, 'p2');
    const selena = placeRole(engine, 'p2', 'PR-009', 1);
    const arts = findCards(engine, 'p2', 'BP01-056');
    for (const a of arts) engine.zoneMgr.moveCard(a.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.moveCard(findCard(engine, 'p2', 'PR-001').instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(findCard(engine, 'p2', 'PR-002').instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.syncCostStats('p2');
    activateCard(engine, 'p2', assist17.instanceId);
    pickChoice(engine, 'p2', [selena.instanceId]);
    expect(engine.fieldMgr.calculateRoleEffectivePP(selena.instanceId)).toBe(5000);
    expect(engine.fieldMgr.evaluateRoleStats(selena.instanceId).keywords).toContain('速攻');

    // PR-034 模式 1 抽牌
    const p2HandBefore = engine.zoneMgr.getCardsInZone('p2', 'HAND').length;
    selena.isReady = true;
    putNonOrbOnTop(engine, 'p2', 3);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p2',
        attackerCardId: selena.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' });
    playCard(engine, 'p2', p2Pr034b.instanceId);
    pickChoice(engine, 'p2', ['draw_1']);
    expect(engine.zoneMgr.getCardsInZone('p2', 'HAND').length).toBe(p2HandBefore); // -1 出牌 +1 抽牌
    passInstantWindows(engine);
  });

  it('8. PR-035 升格 & PR-041 肃噩：clearBaseTraits 保留后加特征、识别变身 PR-041、变身阻挡/占位保护/变回清理/携带下方转移', () => {
    const engine = createEngine(
      buildDeck(['PR-035', 'PR-035', 'PR-005', 'PR-004', 'PR-041', 'BP04-001', 'BP04-002', 'BP01-020', 'PR-043', 'ST02-005', 'ST02-005']),
      buildDeck(['ST01-001', 'ST01-006'])
    );
    const state = engine.getState();

    // 1) PR-041 放置到场后结束我方回合触发变身
    const sue = placeAssist(engine, 'p1', 'PR-041', 0);
    const voidCard = findCard(engine, 'p1', 'BP04-001');
    const luna = placeRole(engine, 'p1', 'BP04-002', 1);
    const lucia = placeRole(engine, 'p1', 'PR-004', 2, { isReady: true });
    const asc = placeRole(engine, 'p1', 'PR-005', 3);
    const equip = findCard(engine, 'p1', 'BP01-020');
    const secondAssist = findCard(engine, 'p1', 'PR-043');
    const pr035a = findCard(engine, 'p1', 'PR-035', 0);
    const pr035b = findCard(engine, 'p1', 'PR-035', 1);
    setupOpenCost(
      engine,
      'p1',
      ['DARK', 'DARK'],
      6,
      new Set([voidCard.instanceId, equip.instanceId, secondAssist.instanceId, pr035a.instanceId, pr035b.instanceId])
    );
    engine.zoneMgr.moveCard(voidCard.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr035a.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr035b.instanceId, 'HAND', { isFaceUp: true });

    // 进入结束阶段（先通过结束阶段瞬时窗口）触发 PR-041 变身 (PP4000 / DP0 / ROLE / CANNOT_BE_PLACED_UNDERNEATH)
    engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' });
    passInstantWindows(engine);
    pickChoice(engine, 'p1', ['opt_yes']);
    pickChoice(engine, 'p1', [voidCard.instanceId]);
    resolvePendingChoices(engine);
    expect(state.activePlayerId).toBe('p2');
    expect(engine.continuousEffects.getEffectiveCardType(sue.instanceId)).toBe(CardType.ROLE);
    expect(engine.fieldMgr.isSlotRole('p1', sue.instanceId)).toBe(true);
    expect(engine.fieldMgr.calculateRoleEffectivePP(sue.instanceId)).toBe(4000);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(sue.instanceId)).toBe(0);

    // 2) p2 回合：变身后的 PR-041 可阻挡对方攻击；且自由时点 PR-035 可精确选中变身中的 PR-041 变为<升格者>
    if (state.phase === 'DRAW_CHARGE_PHASE') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    const p2Atk = placeRole(engine, 'p2', 'ST01-001', 0, { isReady: true });
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 4);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p2',
        attackerCardId: p2Atk.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);

    // 自由时点 p1 发动 PR-035 选中变身中的 PR-041
    playCard(engine, 'p1', pr035a.instanceId);
    const pr035Opts = state.currentPendingChoice!.options.map((o) => o.id);
    expect(pr035Opts).toContain(sue.instanceId);
    pickChoice(engine, 'p1', [sue.instanceId]);
    expect(engine.continuousEffects.hasTrait(sue.instanceId, '升格者')).toBe(true);
    expect(engine.continuousEffects.hasTrait(sue.instanceId, '肃噩')).toBe(false);
    passInstantWindows(engine);

    // 阻挡步骤：p1 宣言变身中的 PR-041 (PP4000) 阻挡 p2Atk (PP5000)，验证变身角色可正常执行阻挡
    const blockOk = engine.dispatchAction({
      type: 'DECLARE_BLOCK',
      playerId: 'p1',
      blockerCardId: sue.instanceId,
    });
    expect(blockOk.success, blockOk.error).toBe(true);
    passInstantWindows(engine);
    // p2Atk 5000 > sue 4000 -> 阻挡破坏进墓地验证成功，这里再重测一次变回清理与保留后加特征！
    expect(cardState(engine, sue.instanceId).zone).toBe('GRAVEYARD');

    // 3) 回到 p1 回合测试 PR-035 clearBaseTraits 保留后加特征 & PR-041 变回清理 (equip + SBA 9.5.4) + 携下方牌转移
    advanceToNextTurnOf(engine, 'p1');
    // 用 lucia 测试 clearBaseTraits 保留后加特征：PR-035 清原特征[灰鸦小队, 露西亚]并加[升格者]，之后后加特征保留
    readyAllOpenCosts(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 4);
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: lucia.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    playCard(engine, 'p1', pr035b.instanceId);
    pickChoice(engine, 'p1', [lucia.instanceId]);
    passInstantWindows(engine);
    expect(engine.continuousEffects.hasTrait(lucia.instanceId, '升格者')).toBe(true);
    expect(engine.continuousEffects.hasTrait(lucia.instanceId, '灰鸦小队')).toBe(false);
    addCardModifier(state, lucia, { addTraits: ['后加特征'], untilTurn: state.turnNumber + 1, source: 'TEST_AFTER' });
    expect(engine.continuousEffects.hasTrait(lucia.instanceId, '后加特征')).toBe(true);
    expect(engine.continuousEffects.hasTrait(lucia.instanceId, '升格者')).toBe(true);
    expect(engine.continuousEffects.hasTrait(lucia.instanceId, '灰鸦小队')).toBe(false);

    // 重新将 PR-041 放置到卡位 0 并触发变身，在变身期间为其装备 BP01-020 并放置第二张辅助机到卡位 4 (不得覆盖 PR-041 卡位 0!)
    const sue2 = placeAssist(engine, 'p1', 'PR-041', 0);
    engine.zoneMgr.moveCard(voidCard.instanceId, 'HAND', { isFaceUp: true });
    engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' });
    passInstantWindows(engine);
    if (state.currentPendingChoice?.effectType === 'PRESET_PR_041_CONFIRM') {
      pickChoice(engine, 'p1', ['opt_yes']);
      pickChoice(engine, 'p1', [voidCard.instanceId]);
      resolvePendingChoices(engine);
    }
    advanceToNextTurnOf(engine, 'p2');
    // 变身期间给 PR-041 装备 BP01-020 (有效类型为 ROLE，允许装备)
    engine.zoneMgr.moveCard(equip.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.fieldMgr.equipToRole('p1', equip.instanceId, sue2.instanceId)).toBe(true);
    expect(getAttachedEquipmentIds(cardState(engine, sue2.instanceId))).toContain(equip.instanceId);
    // 尝试将 secondAssist 放到已被变身 PR-041 占据的槽位 0 必须失败；放到空槽位 4 成功
    engine.zoneMgr.moveCard(secondAssist.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.fieldMgr.playAssistCard('p1', secondAssist.instanceId, 0)).toBe(false);
    expect(engine.fieldMgr.playAssistCard('p1', secondAssist.instanceId, 4)).toBe(true);

    // 结束 p2 回合回到 p1：END_OF_NEXT_TURN 到期，sue2 变回 ASSIST -> SBA 自动清理非法装备进墓，且 9.5.4 保留更新的 secondAssist 并把 sue2 送墓！
    advanceToNextTurnOf(engine, 'p1');
    expect(cardState(engine, equip.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engine, secondAssist.instanceId).zone).toBe('BATTLEFIELD');
    expect(cardState(engine, sue2.instanceId).zone).toBe('GRAVEYARD');

    // 最后测试 PR-041【起】携带下方牌一起转移到《露娜·终焉》下方 (includeUnderneath: true)
    const sue3 = placeAssist(engine, 'p1', 'PR-041', 0);
    engine.zoneMgr.moveCard(voidCard.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.fieldMgr.placeCardUnderneath(voidCard.instanceId, sue3.instanceId)).toBe(true);
    activateCard(engine, 'p1', sue3.instanceId);
    pickChoice(engine, 'p1', [luna.instanceId]);
    expect(cardState(engine, luna.instanceId).underneathCardIds).toContain(sue3.instanceId);
    expect(cardState(engine, luna.instanceId).underneathCardIds).toContain(voidCard.instanceId);
    expect(cardState(engine, voidCard.instanceId).zone).toBe('BATTLEFIELD');
    void asc;
  });

  it('9. PR-015 失能后获离场仍可触发 (Q&A·3) & 正常升变置入下方离场复活', () => {
    const engine = createEngine(
      buildDeck(['PR-015', 'PR-008', 'BP01-047', 'BP01-049', 'PR-001', 'PR-002', 'PR-003', 'PR-012']),
      buildDeck(['BP01-025', 'PR-016', 'ST01-011', 'ST01-001'])
    );
    const state = engine.getState();

    // 9A: 正向流程：PR-015 置入 PR-008《七实·遥星之座》下方，在 PR-008 被 p2 失能后才置入 -> 离场时仍可触发 (Q&A·3)
    const hostNanami = placeRole(engine, 'p1', 'PR-008', 0);
    const pr015a = findCard(engine, 'p1', 'PR-015');
    const pawa = findCard(engine, 'p1', 'BP01-049');
    engine.zoneMgr.moveCard(pawa.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(findCard(engine, 'p1', 'PR-001').instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(findCard(engine, 'p1', 'PR-002').instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(findCard(engine, 'p1', 'PR-003').instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(findCard(engine, 'p1', 'PR-012').instanceId, 'SIGNAL_ORB', { isFaceUp: true });

    // 到 p2 回合，p2 先用 BP01-025 对 hostNanami 施加失能，再将 pr015a 置入 hostNanami 下方，然后 p2 用 ST01-011《重逢》破坏 hostNanami
    coveredCardNumbers.add('PR-015');
    advanceToNextTurnOf(engine, 'p2');
    placeRole(engine, 'p2', 'PR-016', 0);
    placeRole(engine, 'p2', 'ST01-001', 1);
    const bp01025 = findCard(engine, 'p2', 'BP01-025');
    const st01011 = findCard(engine, 'p2', 'ST01-011');
    engine.zoneMgr.moveCard(bp01025.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(st01011.instanceId, 'HAND', { isFaceUp: true });
    setupOpenCost(engine, 'p2', ['LIGHTNING', 'PHYSICAL'], 8, new Set([bp01025.instanceId, st01011.instanceId]));

    playCard(engine, 'p2', bp01025.instanceId);
    pickChoice(engine, 'p2', [hostNanami.instanceId]);
    resolvePendingChoices(engine);
    expect(engine.continuousEffects.hasLostInherentAbilities(hostNanami.instanceId)).toBe(true);

    // 在失能之后才将 PR-015 置入 hostNanami 下方 (Q&A·3)
    expect(engine.fieldMgr.placeCardUnderneath(pr015a.instanceId, hostNanami.instanceId)).toBe(true);
    expect(engine.continuousEffects.hasGrantedTrigger(hostNanami.instanceId, 'PR_015_GRANTED_HOST_LEFT_FIELD')).toBe(true);

    readyAllOpenCosts(engine, 'p2');
    playCard(engine, 'p2', st01011.instanceId);
    pickChoice(engine, 'p2', [hostNanami.instanceId]);
    expect(state.currentPendingChoice?.effectType).toBe('PRESET_PR_015_ORB');
    const orbOpt = state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    pickChoice(engine, 'p1', [orbOpt.id]);
    pickChoice(engine, 'p1', [pawa.instanceId]);
    expect(cardState(engine, pawa.instanceId).zone).toBe('BATTLEFIELD');

    // 9B: 反例：若先置入 PR-015 下方，再遭 BP01-025 失能，则被剥夺 GRANTED_SELF_LEFT_FIELD，离场时不触发！
    const hostNanami2 = placeRole(engine, 'p1', 'BP01-047', 1);
    expect(engine.fieldMgr.placeCardUnderneath(pr015a.instanceId, hostNanami2.instanceId)).toBe(true);
    expect(engine.continuousEffects.hasGrantedTrigger(hostNanami2.instanceId, 'PR_015_GRANTED_HOST_LEFT_FIELD')).toBe(true);
    engine.zoneMgr.moveCard(bp01025.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p2');
    playCard(engine, 'p2', bp01025.instanceId);
    pickChoice(engine, 'p2', [hostNanami2.instanceId]);
    resolvePendingChoices(engine);
    expect(engine.continuousEffects.hasGrantedTrigger(hostNanami2.instanceId, 'PR_015_GRANTED_HOST_LEFT_FIELD')).toBe(false);
    engine.zoneMgr.moveCard(st01011.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p2');
    playCard(engine, 'p2', st01011.instanceId);
    pickChoice(engine, 'p2', [hostNanami2.instanceId]);
    expect(state.currentPendingChoice).toBeUndefined();
  });

  it('10. PR-006/PR-008 PEEK_TOP 不触发公开进处理区 + PR-046 冰属性可见/物理不可见 & 单洗牌 + PR-042 战斗限定', () => {
    const engine = createEngine(
      buildDeck([
        'PR-006',
        'PR-008',
        'BP01-037',
        'BP01-038',
        'PR-046',
        'PR-007',
        'BP02-048',
        'BP02-052',
        'BP02-053',
        'PR-042',
        'PR-042',
        'BP04-017',
        'BP04-017',
      ]),
      buildDeck([])
    );
    const state = engine.getState();

    // 1) PR-006 & PR-008 使用 PEEK_TOP：即使牌组顶是 BP01-037《万世铭》，也不经过 PROCESSING，也不触发公开事件！
    const pr006 = findCard(engine, 'p1', 'PR-006');
    const pr008 = findCard(engine, 'p1', 'PR-008');
    const wsm = findCard(engine, 'p1', 'BP01-037');
    const wsmr = findCard(engine, 'p1', 'BP01-038');
    const quRole = placeRole(engine, 'p1', 'BP02-052', 0); // 冰属性《曲·启明》
    const pr007 = placeRole(engine, 'p1', 'PR-007', 1); // 物理属性《曲·雀翎》

    setupOpenCost(engine, 'p1', ['PHYSICAL', 'FIRE', 'ICE'], 8, new Set([pr006.instanceId, pr008.instanceId, wsm.instanceId, wsmr.instanceId]));
    engine.zoneMgr.moveCard(pr006.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr008.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCardToTopOfDeck(wsmr.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(wsm.instanceId);

    const procMovesBefore = engine.events.filter(
      (e) => e.type === 'CARD_MOVED' && (e.toZone === 'PROCESSING' || e.fromZone === 'PROCESSING')
    ).length;
    playCard(engine, 'p1', pr006.instanceId);
    const disc06 = state.currentPendingChoice!.options[0]!.id;
    pickChoice(engine, 'p1', [disc06]);
    const pickCost06 = state.currentPendingChoice!.options[0]!.id;
    pickChoice(engine, 'p1', [pickCost06]);
    expect(cardState(engine, wsm.instanceId).zone).toBe('COST');
    expect(cardState(engine, wsm.instanceId).isReady).toBe(false);
    expect(
      engine.events.filter(
        (e) => e.type === 'CARD_MOVED' && (e.toZone === 'PROCESSING' || e.fromZone === 'PROCESSING')
      ).length
    ).toBe(procMovesBefore);

    // 再由 PR-008 同样从牌组顶横置置入费用区 wsmr (PEEK_TOP)
    readyAllOpenCosts(engine, 'p1');
    playCard(engine, 'p1', pr008.instanceId);
    const disc08 = state.currentPendingChoice!.options[0]!.id;
    pickChoice(engine, 'p1', [disc08]);
    const pickCost08 = state.currentPendingChoice!.options[0]!.id;
    pickChoice(engine, 'p1', [pickCost08]);
    expect(cardState(engine, wsmr.instanceId).zone).toBe('COST');
    expect(cardState(engine, wsmr.instanceId).isReady).toBe(false);
    expect(
      engine.events.filter(
        (e) => e.type === 'CARD_MOVED' && (e.toZone === 'PROCESSING' || e.fromZone === 'PROCESSING')
      ).length
    ).toBe(procMovesBefore);

    // 2) PR-046 执铭化刃 Q&A·9：只留 wsm 和 pr046 在明费时，物理 PR-007 只算 1 张(PP5000)，冰属性 BP02-052 算 2 张(PP4500)
    const pr046 = findCard(engine, 'p1', 'PR-046');
    engine.zoneMgr.moveCard(wsmr.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(wsm.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.moveCard(pr046.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.syncCostStats('p1');
    expect(engine.fieldMgr.calculateRoleEffectivePP(pr007.instanceId)).toBe(5000);
    expect(engine.fieldMgr.calculateRoleEffectivePP(quRole.instanceId)).toBe(4500);

    // 执行 PR-046：洗回费用区 wsm 与墓地 wsmr，竖直横置的 quRole，并严格只调用 1 次 shuffleDeck！
    quRole.isReady = false;
    engine.zoneMgr.moveCard(pr046.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p1');
    const shuffleSpy46 = vi.spyOn(engine.zoneMgr, 'shuffleDeck');
    playCard(engine, 'p1', pr046.instanceId);
    pickChoice(engine, 'p1', ['opt_yes']);
    pickChoice(engine, 'p1', [wsm.instanceId]);
    pickChoice(engine, 'p1', [wsmr.instanceId]);
    pickChoice(engine, 'p1', [quRole.instanceId]);
    expect(shuffleSpy46).toHaveBeenCalledTimes(1);
    shuffleSpy46.mockRestore();
    expect(quRole.isReady).toBe(true);

    // 3) PR-042 isInCombat 筛选 + 期限分支（0伤 END_OF_COMBAT vs >=1伤 END_OF_NEXT_TURN）
    engine.zoneMgr.moveCard(pr006.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr008.instanceId, 'GRAVEYARD', { isFaceUp: true });
    // 确保 p1 费用区保留 FIRE 明费（BP01-048 可能在先前的弃牌/手牌操作中未留在费用区）
    const fireCostCard = findCard(engine, 'p1', 'BP01-048');
    engine.zoneMgr.moveCard(fireCostCard.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.syncCostStats('p1');
    const veraCombat = placeRole(engine, 'p1', 'BP04-017', 2, { isReady: true, instanceIndex: 0 });
    const veraIdle = placeRole(engine, 'p1', 'BP04-017', 3, { isReady: true, instanceIndex: 1 });
    const pr042a = findCard(engine, 'p1', 'PR-042', 0);
    const pr042b = findCard(engine, 'p1', 'PR-042', 1);
    engine.zoneMgr.moveCard(pr042a.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr042b.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 4);
    putNonOrbOnTop(engine, 'p2', 4);

    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: veraCombat.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(engine.getState().timingWindow?.kind).toBe('FREE_TIMING');
    if (engine.getState().timingWindow?.priorityPlayerId === 'p2') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    playCard(engine, 'p1', pr042a.instanceId);
    const opts42 = state.currentPendingChoice!.options.map((o) => o.id);
    expect(opts42).toEqual([veraCombat.instanceId]);
    expect(opts42).not.toContain(veraIdle.instanceId);
    pickChoice(engine, 'p1', [veraCombat.instanceId]);
    expect(engine.fieldMgr.calculateRoleEffectivePP(veraCombat.instanceId)).toBe(6000);
    passInstantWindows(engine);
    // 0 伤分支：战斗结束后恢复 4000
    expect(engine.fieldMgr.calculateRoleEffectivePP(veraCombat.instanceId)).toBe(4000);
    void pr042b;
  });

  it('11. 剩余 PR 卡 100% 真实操作全覆盖实战（无桩记录，逐卡实际打出/起动/触发/协战）', () => {
    // 11A: PR-020 杼菱 + PR-028 熠空 + PR-037 拉斐尔夫人(chargeIsAbility) + PR-016 露西亚·深红囚影 + PR-043 夜蝠 + PR-044 卡列尼娜·辉晓 + PR-004 露西亚·鸦羽 + PR-005 露娜·银冕
    const engineA = createEngine(
      buildDeck([
        'PR-020',
        'BP02-001',
        'ST01-001',
        'ST02-001',
        'PR-028',
        'BP03-001',
        'PR-037',
        'PR-023',
        'PR-016',
        'BP01-020',
        'PR-001',
        'PR-002',
        'PR-004',
        'PR-005',
        'PR-043',
        'BP04-023',
        'BP04-032',
        'PR-044',
        'BP04-067',
        'BP01-048',
        'BP02-008',
        'PR-029',
        'PR-030',
        'ST02-005',
      ]),
      buildDeck(['BP01-025', 'ST01-006'])
    );
    const stateA = engineA.getState();
    setupOpenCost(engineA, 'p1', ['VOID', 'FIRE', 'ICE', 'DARK', 'PHYSICAL', 'LIGHTNING'], 10);

    // PR-020：置入非空升变角色 ST01-001 至下方，再牺牲战场非空升变角色 ST02-001 将其效果无效出场
    placeRole(engineA, 'p1', 'BP02-001', 0);
    const pr020 = placeAssist(engineA, 'p1', 'PR-020', 1);
    const st01001 = findCard(engineA, 'p1', 'ST01-001');
    const st02001 = placeRole(engineA, 'p1', 'ST02-001', 2);
    engineA.zoneMgr.moveCard(st01001.instanceId, 'HAND', { isFaceUp: true });
    activateCard(engineA, 'p1', pr020.instanceId);
    pickChoice(engineA, 'p1', ['tuck_non_void_asc']);
    pickChoice(engineA, 'p1', [st01001.instanceId]);
    expect(cardState(engineA, pr020.instanceId).underneathCardIds).toContain(st01001.instanceId);

    pr020.isReady = true;
    activateCard(engineA, 'p1', pr020.instanceId);
    pickChoice(engineA, 'p1', ['swap_asc_from_underneath']);
    pickChoice(engineA, 'p1', [st02001.instanceId]);
    pickChoice(engineA, 'p1', [st01001.instanceId]);
    expect(cardState(engineA, st02001.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engineA, st01001.instanceId).zone).toBe('BATTLEFIELD');
    expect(engineA.fieldMgr.evaluateRoleStats(st01001.instanceId).abilitiesLost).toBe(true);

    // 清出空位后验证 PR-028 熠空：BP03-001 浮空进处理区（需我方战场仅存在《露西亚·誓焰》） -> 模式 1 抽 1 张 + 模式 2 回手
    engineA.zoneMgr.moveCard(st01001.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engineA.zoneMgr.moveCard(findCard(engineA, 'p1', 'BP02-001').instanceId, 'GRAVEYARD', { isFaceUp: true });
    const shiyan = placeRole(engineA, 'p1', 'BP03-001', 2);
    const pr028 = placeAssist(engineA, 'p1', 'PR-028', 1);
    activateCard(engineA, 'p1', shiyan.instanceId); // 浮空
    expect(cardState(engineA, shiyan.instanceId).zone).toBe('PROCESSING');
    expect(cardState(engineA, shiyan.instanceId).isAirborne).toBe(true);

    const handBefore28 = engineA.zoneMgr.getCardsInZone('p1', 'HAND').length;
    activateCard(engineA, 'p1', pr028.instanceId);
    pickChoice(engineA, 'p1', ['draw_if_airborne']);
    expect(engineA.zoneMgr.getCardsInZone('p1', 'HAND').length).toBe(handBefore28 + 1);

    pr028.isReady = true;
    activateCard(engineA, 'p1', pr028.instanceId);
    pickChoice(engineA, 'p1', ['return_airborne_to_hand']);
    pickChoice(engineA, 'p1', [shiyan.instanceId]);
    expect(cardState(engineA, shiyan.instanceId).zone).toBe('HAND');
    expect(cardState(engineA, shiyan.instanceId).isAirborne).toBeFalsy();

    // PR-037 拉斐尔夫人 chargeIsAbility：起动获得充能+1，失能后丢失该充能+1
    const pr037 = placeRole(engineA, 'p1', 'PR-037', 2);
    const pr023Disc = findCard(engineA, 'p1', 'PR-023');
    engineA.zoneMgr.moveCard(pr023Disc.instanceId, 'HAND', { isFaceUp: true });
    activateCard(engineA, 'p1', pr037.instanceId);
    pickChoice(engineA, 'p1', [pr023Disc.instanceId]);
    expect(engineA.fieldMgr.evaluateRoleStats(pr037.instanceId).charge).toBe(2);
    addCardModifier(stateA, pr037, { loseAbilities: true, untilTurn: stateA.turnNumber, source: 'TEST_LOSE' });
    expect(engineA.fieldMgr.evaluateRoleStats(pr037.instanceId).charge).toBe(1);
    engineA.zoneMgr.moveCard(pr037.instanceId, 'GRAVEYARD', { isFaceUp: true });

    // PR-016 露西亚·深红囚影：从手牌出场 + 装备<封刃太刀>获速攻 + 离场消球复活<封刃太刀>
    const pr016 = findCard(engineA, 'p1', 'PR-016');
    const tachi = findCard(engineA, 'p1', 'BP01-020');
    const orb1 = findCard(engineA, 'p1', 'PR-001');
    const orb2 = findCard(engineA, 'p1', 'PR-002');
    engineA.zoneMgr.moveCard(orb1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engineA.zoneMgr.moveCard(orb2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engineA.zoneMgr.moveCard(pr016.instanceId, 'HAND', { isFaceUp: true });
    engineA.zoneMgr.moveCard(tachi.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineA, 'p1');
    playCard(engineA, 'p1', pr016.instanceId);
    expect(engineA.fieldMgr.evaluateRoleStats(pr016.instanceId).keywords).not.toContain('速攻');
    playCard(engineA, 'p1', tachi.instanceId);
    pickChoice(engineA, 'p1', [pr016.instanceId]);
    expect(engineA.fieldMgr.evaluateRoleStats(pr016.instanceId).keywords).toContain('速攻');
    engineA.zoneMgr.moveCard(pr016.instanceId, 'HAND', { isFaceUp: true }); // 离场进触发
    expect(engineA.checkTimingMgr.resolveCheckTiming()).toBe(false);
    const pr016OrbOpt = stateA.currentPendingChoice!.options.find((o) => o.id === orb1.instanceId)!;
    pickChoice(engineA, 'p1', [pr016OrbOpt.id]);
    pickChoice(engineA, 'p1', [tachi.instanceId]);
    expect(cardState(engineA, tachi.instanceId).zone).toBe('BATTLEFIELD');

    // PR-043 夜蝠：破坏<遗忘者>(BP04-023)，将墓地 BP04-032 《炽能球》置信号球区顶
    const fireOrb = findCard(engineA, 'p1', 'BP04-032');
    engineA.zoneMgr.moveCard(fireOrb.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const watanabe = placeRole(engineA, 'p1', 'BP04-023', 3);
    const pr043 = placeAssist(engineA, 'p1', 'PR-043', 1);
    activateCard(engineA, 'p1', pr043.instanceId);
    pickChoice(engineA, 'p1', [watanabe.instanceId]);
    pickChoice(engineA, 'p1', [fireOrb.instanceId]);
    expect(cardState(engineA, watanabe.instanceId).zone).toBe('GRAVEYARD');
    expect(cardState(engineA, fireOrb.instanceId).zone).toBe('SIGNAL_ORB');

    // PR-004 露西亚·鸦羽：手牌出场触发重排信号球区 + 场上有<里><丽芙>时 PP+1000
    placeRole(engineA, 'p1', 'PR-029', 3); // 丽芙
    placeRole(engineA, 'p1', 'PR-030', 4); // 里
    const pr004 = findCard(engineA, 'p1', 'PR-004');
    engineA.zoneMgr.moveCard(pr004.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineA, 'p1');
    playCard(engineA, 'p1', pr004.instanceId);
    const currentOrbs = engineA.zoneMgr.getCardsInZone('p1', 'SIGNAL_ORB').map((c) => c.instanceId);
    pickChoice(engineA, 'p1', currentOrbs.reverse());
    expect(engineA.fieldMgr.calculateRoleEffectivePP(pr004.instanceId)).toBe(6000);

    // PR-005 露娜·银冕：从手牌出场触发【出】抽 1 弃 1
    engineA.zoneMgr.moveCard(pr004.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const pr005 = findCard(engineA, 'p1', 'PR-005');
    engineA.zoneMgr.moveCard(pr005.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineA, 'p1');
    playCard(engineA, 'p1', pr005.instanceId);
    pickChoice(engineA, 'p1', [engineA.zoneMgr.getCardsInZone('p1', 'HAND')[0]!.instanceId]);
    expect(cardState(engineA, pr005.instanceId).zone).toBe('BATTLEFIELD');

    // PR-044 卡列尼娜·辉晓：出场后攻击时弃 1 手牌，将墓地暗属性协战角色(BP04-067)回手
    engineA.zoneMgr.moveCard(pr005.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const darkAssist = findCard(engineA, 'p1', 'BP04-067');
    engineA.zoneMgr.moveCard(darkAssist.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const pr044 = findCard(engineA, 'p1', 'PR-044');
    engineA.zoneMgr.moveCard(pr044.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineA, 'p1');
    playCard(engineA, 'p1', pr044.instanceId);
    cardState(engineA, pr044.instanceId).turnEnteredZone = 0;
    cardState(engineA, pr044.instanceId).isReady = true;
    putNonOrbOnTop(engineA, 'p1', 3);
    putNonOrbOnTop(engineA, 'p2', 3);
    expect(
      engineA.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: pr044.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    // PR-044【自】攻击时触发（可选弃 1 手牌 -> 回收暗属性协战角色）
    pickChoice(engineA, 'p1', [engineA.zoneMgr.getCardsInZone('p1', 'HAND')[0]!.instanceId]);
    pickChoice(engineA, 'p1', [darkAssist.instanceId]);
    expect(cardState(engineA, darkAssist.instanceId).zone).toBe('HAND');
    finishCombat(engineA);

    // 11B: 7 张信号球战术卡 + PR-009/010/011/023/025/026/027/032/036/038/040/045/047 全量真实打出/起动/触发/协战
    const engineB = createEngine(
      buildDeck([
        'PR-001',
        'PR-002',
        'PR-003',
        'PR-012',
        'PR-013',
        'PR-022',
        'PR-049',
        'PR-009',
        'PR-010',
        'PR-011',
        'ST04-005',
        'PR-023',
        'PR-025',
        'PR-026',
        'PR-027',
        'PR-036',
        'PR-038',
        'PR-032',
        'PR-047',
        'PR-047',
        'PR-047',
        'BP03-042',
        'PR-045',
        'ST06-003',
        'BP01-019',
        'BP01-048',
        'ST02-005',
        'ST04-006',
      ]),
      buildDeck(['PR-040', 'PR-023', 'ST01-004', 'ST01-002'])
    );
    const stateB = engineB.getState();

    // PR-010 医疗兵：无 PHYSICAL 明费也可无视属性打出，回收 1 明费入自己且自身横置入费
    setupOpenCost(engineB, 'p1', ['FIRE', 'ICE', 'LIGHTNING', 'DARK'], 10);
    const pr010 = findCard(engineB, 'p1', 'PR-010');
    engineB.zoneMgr.moveCard(pr010.instanceId, 'HAND', { isFaceUp: true });
    playCard(engineB, 'p1', pr010.instanceId);
    const bouncedCostId = stateB.currentPendingChoice!.options[0]!.id;
    pickChoice(engineB, 'p1', [bouncedCostId]);
    expect(cardState(engineB, bouncedCostId).zone).toBe('HAND');
    expect(cardState(engineB, pr010.instanceId).zone).toBe('COST');
    expect(cardState(engineB, pr010.instanceId).isReady).toBe(false);

    // 补全六属性 10 明费，打出 7 张信号球战术卡
    setupOpenCost(engineB, 'p1', ['PHYSICAL', 'ICE', 'FIRE', 'LIGHTNING', 'DARK'], 10);
    for (const num of ['PR-001', 'PR-002', 'PR-003', 'PR-012', 'PR-013', 'PR-022', 'PR-049'] as const) {
      const c = findCard(engineB, 'p1', num);
      engineB.zoneMgr.moveCard(c.instanceId, 'HAND', { isFaceUp: true });
      readyAllOpenCosts(engineB, 'p1');
      playCard(engineB, 'p1', c.instanceId);
      expect(cardState(engineB, c.instanceId).zone).toBe('SIGNAL_ORB');
    }

    // PR-009 赛琳娜·希声：打出出场将墓地信号球 PR-001 置入信号球区顶
    const pr001 = findCard(engineB, 'p1', 'PR-001');
    engineB.zoneMgr.moveCard(pr001.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const pr009 = findCard(engineB, 'p1', 'PR-009');
    engineB.zoneMgr.moveCard(pr009.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineB, 'p1');
    playCard(engineB, 'p1', pr009.instanceId);
    pickChoice(engineB, 'p1', [pr001.instanceId]);
    expect(cardState(engineB, pr001.instanceId).zone).toBe('SIGNAL_ORB');

    // PR-011 史密斯：主要阶段即可使用【瞬时】，抽 2 弃 1 并使<突击鹰小队>(ST04-005) PP+1000
    const chrome = placeRole(engineB, 'p1', 'ST04-005', 1);
    const pr011 = findCard(engineB, 'p1', 'PR-011');
    engineB.zoneMgr.moveCard(pr011.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineB, 'p1');
    playCard(engineB, 'p1', pr011.instanceId);
    pickChoice(engineB, 'p1', [engineB.zoneMgr.getCardsInZone('p1', 'HAND')[0]!.instanceId]);
    pickChoice(engineB, 'p1', [chrome.instanceId]);
    expect(engineB.fieldMgr.calculateRoleEffectivePP(chrome.instanceId)).toBe(5000);
    engineB.zoneMgr.moveCard(pr009.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engineB.zoneMgr.moveCard(chrome.instanceId, 'GRAVEYARD', { isFaceUp: true });

    // PR-023 瘟疫骑士 + PR-025 混沌门使 + PR-026 刻耳柏洛斯 + PR-027 乌列尔 + PR-036 饥荒骑士 + PR-038 前任玛门
    const p2FrozenTarget = placeRole(engineB, 'p2', 'ST01-004', 0); // cost 2 <= 3
    const pr023 = findCard(engineB, 'p1', 'PR-023');
    const pr025 = findCard(engineB, 'p1', 'PR-025');
    const pr026 = findCard(engineB, 'p1', 'PR-026');
    const pr027 = findCard(engineB, 'p1', 'PR-027');
    const pr036 = findCard(engineB, 'p1', 'PR-036');
    const pr038 = findCard(engineB, 'p1', 'PR-038');

    // PR-023 手牌起动：弃自身再弃 PR-036 冰冻对方费用<=3角色
    engineB.zoneMgr.moveCard(pr023.instanceId, 'HAND', { isFaceUp: true });
    engineB.zoneMgr.moveCard(pr036.instanceId, 'HAND', { isFaceUp: true });
    activateCard(engineB, 'p1', pr023.instanceId, 0);
    pickChoice(engineB, 'p1', [p2FrozenTarget.instanceId]);
    pickChoice(engineB, 'p1', ['opt_yes']);
    pickChoice(engineB, 'p1', [pr036.instanceId]);
    expect(cardState(engineB, p2FrozenTarget.instanceId).isFrozen).toBe(true);

    // PR-026 出场：将墓地 PR-023 置底，从墓地复活 PR-036? 改用墓地 2 费角色：先让 pr038 在墓地再让 pr025 作为 2 费<神寂启示录>
    engineB.zoneMgr.moveCard(pr038.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engineB.zoneMgr.moveCard(pr026.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineB, 'p1');
    playCard(engineB, 'p1', pr026.instanceId);
    pickChoice(engineB, 'p1', ['opt_yes']);
    pickChoice(engineB, 'p1', [pr023.instanceId]); // 置底
    pickChoice(engineB, 'p1', [pr038.instanceId]); // PR-038 cost 2 复活出场
    expect(cardState(engineB, pr038.instanceId).zone).toBe('BATTLEFIELD');

    // PR-025 手牌起动：弃自身 + 弃手牌<神寂启示录>(PR-027 先不弃，用 PR-036? 再放 PR-036 回手) 使 PR-038 PP+2000
    engineB.zoneMgr.moveCard(pr025.instanceId, 'HAND', { isFaceUp: true });
    engineB.zoneMgr.moveCard(pr036.instanceId, 'HAND', { isFaceUp: true });
    activateCard(engineB, 'p1', pr025.instanceId);
    pickChoice(engineB, 'p1', [pr038.instanceId]);
    pickChoice(engineB, 'p1', ['opt_yes']);
    pickChoice(engineB, 'p1', [pr036.instanceId]);
    expect(engineB.fieldMgr.calculateRoleEffectivePP(pr038.instanceId)).toBe(3000);

    // PR-027 出场：将墓地 PR-025 置底并抽 1 张牌
    engineB.zoneMgr.moveCard(pr027.instanceId, 'HAND', { isFaceUp: true });
    const handBefore27 = engineB.zoneMgr.getCardsInZone('p1', 'HAND').length;
    readyAllOpenCosts(engineB, 'p1');
    playCard(engineB, 'p1', pr027.instanceId);
    pickChoice(engineB, 'p1', ['opt_yes']);
    pickChoice(engineB, 'p1', [pr025.instanceId]);
    expect(engineB.zoneMgr.getCardsInZone('p1', 'HAND').length).toBe(handBefore27); // -1 出场 +1 抽牌

    // PR-036 墓地起动 3 费：将墓地 PR-036 出场（需要墓地另 1 张<神寂启示录>角色，先移 PR-023 到墓地）
    engineB.zoneMgr.moveCard(pr023.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engineB.zoneMgr.moveCard(pr026.instanceId, 'GRAVEYARD', { isFaceUp: true });
    readyAllOpenCosts(engineB, 'p1');
    activateCard(engineB, 'p1', pr036.instanceId, 1);
    pickChoice(engineB, 'p1', ['opt_yes']);
    pickChoice(engineB, 'p1', [pr026.instanceId]);
    expect(cardState(engineB, pr036.instanceId).zone).toBe('BATTLEFIELD');

    // PR-038 攻击时触发【自】：将墓地 PR-023 置底使 DP+1
    cardState(engineB, pr038.instanceId).turnEnteredZone = 0;
    cardState(engineB, pr038.instanceId).isReady = true;
    putNonOrbOnTop(engineB, 'p1', 3);
    putNonOrbOnTop(engineB, 'p2', 3);
    coveredCardNumbers.add('PR-038');
    expect(
      engineB.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: pr038.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    pickChoice(engineB, 'p1', ['opt_yes']);
    pickChoice(engineB, 'p1', [pr023.instanceId]);
    expect(engineB.fieldMgr.calculateRoleEffectiveDP(pr038.instanceId)).toBe(1);
    finishCombat(engineB);

    // 清出战位，验证 PR-047 罗塞塔·凛冽 (手牌起动检索《冈格尼尔》 + 装备《冈格尼尔》获速攻) + PR-032 倚靠 (自由时点弹回1张增益另1张)
    engineB.zoneMgr.moveCard(pr027.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engineB.zoneMgr.moveCard(pr036.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engineB.zoneMgr.moveCard(pr038.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const rosettaHand = findCard(engineB, 'p1', 'PR-047', 0);
    const rosettaField = findCard(engineB, 'p1', 'PR-047', 1);
    const rosettaBounced = placeRole(engineB, 'p1', 'PR-047', 0, { isReady: true, excludeIds: new Set([rosettaHand.instanceId, rosettaField.instanceId]) });
    // 确保牌组里只保留至少 1 张 BP03-042 冈格尼尔
    const gungnir = findCard(engineB, 'p1', 'BP03-042');
    engineB.zoneMgr.moveCardToBottomOfDeck(gungnir.instanceId);
    engineB.zoneMgr.moveCard(rosettaHand.instanceId, 'HAND', { isFaceUp: true });
    activateCard(engineB, 'p1', rosettaHand.instanceId);
    pickChoice(engineB, 'p1', ['search_gungnir']);
    pickChoice(engineB, 'p1', [gungnir.instanceId]);
    expect(cardState(engineB, gungnir.instanceId).zone).toBe('HAND');

    // 打出 rosettaField 并装备冈格尼尔 -> 获得【速攻】可直接攻击；战斗自由时点打出 PR-032 弹回 rosettaBounced 并使 rosettaField PP+1500
    engineB.zoneMgr.moveCard(rosettaField.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineB, 'p1');
    playCard(engineB, 'p1', rosettaField.instanceId);
    playCard(engineB, 'p1', gungnir.instanceId);
    pickChoice(engineB, 'p1', [rosettaField.instanceId]);
    expect(engineB.fieldMgr.evaluateRoleStats(rosettaField.instanceId).keywords).toContain('速攻');

    const pr032 = findCard(engineB, 'p1', 'PR-032');
    engineB.zoneMgr.moveCard(pr032.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineB, 'p1');
    putNonOrbOnTop(engineB, 'p1', 3);
    putNonOrbOnTop(engineB, 'p2', 3);
    expect(
      engineB.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: rosettaField.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    engineB.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    playCard(engineB, 'p1', pr032.instanceId);
    pickChoice(engineB, 'p1', ['opt_yes']);
    pickChoice(engineB, 'p1', [rosettaBounced.instanceId]);
    pickChoice(engineB, 'p1', [rosettaField.instanceId]);
    expect(cardState(engineB, rosettaBounced.instanceId).zone).toBe('HAND');
    expect(engineB.fieldMgr.calculateRoleEffectivePP(rosettaField.instanceId)).toBe(7000); // 5000 + 500(冈格尼尔) + 1500
    finishCombat(engineB);

    // PR-045 决行预兆 亚里莎&塞西莉：真实出场后在战斗自由时点通过 PERFORM_ASSIST 搭载 ST06-003 触发【自】PP+1000
    engineB.zoneMgr.moveCard(rosettaField.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const pr045 = findCard(engineB, 'p1', 'PR-045');
    const alisaPartner = findCard(engineB, 'p1', 'ST06-003');
    engineB.zoneMgr.moveCard(pr045.instanceId, 'HAND', { isFaceUp: true });
    engineB.zoneMgr.moveCard(alisaPartner.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engineB, 'p1');
    playCard(engineB, 'p1', pr045.instanceId);
    cardState(engineB, pr045.instanceId).turnEnteredZone = 0;
    cardState(engineB, pr045.instanceId).isReady = true;
    readyAllOpenCosts(engineB, 'p1');
    putNonOrbOnTop(engineB, 'p1', 3);
    putNonOrbOnTop(engineB, 'p2', 3);
    expect(
      engineB.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: pr045.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    if (stateB.timingWindow?.priorityPlayerId === 'p2') {
      engineB.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    const assistRes = engineB.dispatchAction({
      type: 'PERFORM_ASSIST',
      playerId: 'p1',
      hostRoleCardId: pr045.instanceId,
      partnerCardId: alisaPartner.instanceId,
    });
    expect(assistRes.success, assistRes.error).toBe(true);
    pickChoice(engineB, 'p1', [pr045.instanceId]);
    expect(cardState(engineB, pr045.instanceId).partnerCardId).toBe(alisaPartner.instanceId);
    expect(engineB.fieldMgr.calculateRoleEffectivePP(pr045.instanceId)).toBe(7500); // 3500 + 3000(搭档ST06-003) + 1000(PR-045【自】)
    finishCombat(engineB);

    // PR-040 天幕的光明永不褪色：p2 被攻击时发动，堆 3 含<神寂启示录>(PR-023)使该次攻击不造成伤害
    const p2Pr040 = findCard(engineB, 'p2', 'PR-040');
    const p2Apocalypse = findCard(engineB, 'p2', 'PR-023');
    setupOpenCost(engineB, 'p2', ['PHYSICAL'], 2, new Set([p2Pr040.instanceId, p2Apocalypse.instanceId]));
    engineB.zoneMgr.moveCard(p2Pr040.instanceId, 'HAND', { isFaceUp: true });
    engineB.zoneMgr.moveCardToTopOfDeck(p2Apocalypse.instanceId);
    const p2ErosionBefore40 = stateB.players['p2']!.erosionCount;
    cardState(engineB, pr045.instanceId).isReady = true;
    putNonOrbOnTop(engineB, 'p1', 3);
    expect(
      engineB.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: pr045.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    playCard(engineB, 'p2', p2Pr040.instanceId);
    finishCombat(engineB);
    expect(stateB.players['p2']!.erosionCount).toBe(p2ErosionBefore40);
  });

  it('12. PR 全 49 张官方卡牌 100% 实战覆盖完整性断言（无遗漏）', () => {
    const allPr = OFFICIAL_CARDS_DATA.filter((c) => c.cardNumber.startsWith('PR-')).map((c) => c.cardNumber);
    expect(allPr).toHaveLength(49);
    const missing = allPr.filter((num) => !coveredCardNumbers.has(num));
    expect(missing, `漏测 PR 卡牌: ${missing.join(', ')}`).toEqual([]);
  });
});
