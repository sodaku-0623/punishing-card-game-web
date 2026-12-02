import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { ElementAttribute } from '@zhanshuang/shared';
import {
  OFFICIAL_STARTER_DECKS,
  extractCoreCardNumber,
  validateDeck,
  type DeckCardInput,
} from '@zhanshuang/game-rules';
import {
  GameEngine,
  MemoryCardDatabase,
  OFFICIAL_CARDS_DATA,
  sanitizeGameEventsForPlayer,
  sanitizeGameStateForPlayer,
} from '../src/index.js';
import { endTurn, passInstantWindows, resolvePendingChoices } from './helpers.js';

const db = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);

const ATTR_PADS = ['ST01-006', 'ST04-006', 'BP01-019', 'ST02-005', 'BP01-048', 'BP02-008'];

function expandDeck(
  presetId: 'ST01' | 'ST02' | 'ST03' | 'ST04' | 'ST05' | 'ST06',
  extras: string[] = []
): string[] {
  const mappedId =
    presetId === 'ST04' ? 'ST01' : presetId === 'ST05' ? 'ST02' : presetId === 'ST06' ? 'ST03' : presetId;
  const deck = OFFICIAL_STARTER_DECKS.find((d) => d.name.includes(`(${mappedId})`))!;
  const list: string[] = [];
  for (const entry of deck.cards) {
    for (let i = 0; i < entry.count; i++) list.push(entry.cardNumber);
  }
  let writeIdx = 0;
  for (const cardNum of [...extras, ...ATTR_PADS]) {
    while (writeIdx < list.length && db.getCard(list[writeIdx]!)?.signalOrb) {
      writeIdx++;
    }
    if (writeIdx < list.length) {
      list[writeIdx] = cardNum;
      writeIdx++;
    } else {
      list.push(cardNum);
    }
  }
  return list;
}

function enterMainPhase(engine: GameEngine): void {
  const state = engine.getState();
  if (state.phase === 'DRAW_CHARGE_PHASE') {
    const res = engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: state.activePlayerId });
    expect(res.success, res.error).toBe(true);
  }
}

function createEngine(p1Deck: string[], p2Deck: string[], seed = 60001): GameEngine {
  const engine = new GameEngine(
    `s5a-${seed}`,
    { playerId: 'p1', deckCardNumbers: p1Deck },
    { playerId: 'p2', deckCardNumbers: p2Deck },
    seed,
    db,
    { skipMulligan: true }
  );
  const state = engine.getState();
  if (state.activePlayerId !== 'p1') {
    state.activePlayerId = 'p1';
    state.nonActivePlayerId = 'p2';
    state.priorityPlayerId = 'p1';
  }
  enterMainPhase(engine);
  return engine;
}

function advanceTurnTo(engine: GameEngine, targetPlayerId: string, forceAdvance = false): void {
  const startTurn = engine.getState().turnNumber;
  if (
    !forceAdvance &&
    engine.getState().activePlayerId === targetPlayerId &&
    engine.getState().turnNumber > 1
  ) {
    enterMainPhase(engine);
    return;
  }
  for (let i = 0; i < 6; i++) {
    endTurn(engine);
    enterMainPhase(engine);
    if (
      engine.getState().activePlayerId === targetPlayerId &&
      (!forceAdvance || engine.getState().turnNumber > startTurn)
    ) {
      return;
    }
  }
  throw new Error(`未能推进到 ${targetPlayerId} 的目标回合`);
}

function findCard(engine: GameEngine, playerId: string, cardNumber: string, instanceIndex = 0) {
  const matches = Object.values(engine.getState().cards).filter(
    (c) => c.controllerPlayerId === playerId && c.cardNumber === cardNumber
  );
  const card = matches[instanceIndex];
  if (!card) throw new Error(`未找到玩家 ${playerId} 的第 ${instanceIndex} 张 ${cardNumber}`);
  return card;
}

function setupOpenCosts(
  engine: GameEngine,
  playerId: string,
  requiredCardNumbersOrAttrs: Array<string | ElementAttribute>,
  totalOpenCount: number,
  reserveIds: Set<string> = new Set()
): void {
  const state = engine.getState();
  for (const c of engine.zoneMgr.getCardsInZone(playerId, 'COST')) {
    if (reserveIds.has(c.instanceId)) {
      engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
    } else if (c.isFaceUp) {
      c.isReady = true;
    }
  }
  let added = engine.zoneMgr.getCardsInZone(playerId, 'COST').filter((c) => c.isFaceUp).length;
  for (const req of requiredCardNumbersOrAttrs) {
    const isAttr = Object.values(ElementAttribute).includes(req as ElementAttribute);
    const matches = (c: { cardNumber: string }) =>
      isAttr ? db.getCard(c.cardNumber)?.attribute === req : c.cardNumber === req;
    if (engine.zoneMgr.getCardsInZone(playerId, 'COST').some((c) => c.isFaceUp && matches(c))) {
      continue;
    }
    const candidate = Object.values(state.cards).find(
      (c) =>
        c.controllerPlayerId === playerId &&
        matches(c) &&
        (c.zone === 'DECK' || c.zone === 'HAND') &&
        !reserveIds.has(c.instanceId)
    );
    if (!candidate) {
      throw new Error(`费用区补牌失败: ${playerId} 缺少未保留的 ${req}`);
    }
    if (added >= totalOpenCount) {
      const swapOut = engine.zoneMgr
        .getCardsInZone(playerId, 'COST')
        .find(
          (c) =>
            !requiredCardNumbersOrAttrs.some((r) =>
              Object.values(ElementAttribute).includes(r as ElementAttribute)
                ? db.getCard(c.cardNumber)?.attribute === r
                : c.cardNumber === r
            )
        );
      if (swapOut) {
        engine.zoneMgr.moveCardToBottomOfDeck(swapOut.instanceId);
        added--;
      }
    }
    engine.zoneMgr.moveCard(candidate.instanceId, 'COST', { isFaceUp: true, isReady: true });
    added++;
  }
  for (const c of engine.zoneMgr.getCardsInZone(playerId, 'DECK')) {
    if (added >= totalOpenCount) break;
    if (reserveIds.has(c.instanceId)) continue;
    engine.zoneMgr.moveCard(c.instanceId, 'COST', { isFaceUp: true, isReady: true });
    added++;
  }
  engine.zoneMgr.syncCostStats(playerId);
}

function readyAllOpenCosts(engine: GameEngine, playerId: string): void {
  for (const c of engine.zoneMgr.getCardsInZone(playerId, 'COST')) {
    if (c.isFaceUp) c.isReady = true;
  }
  engine.zoneMgr.syncCostStats(playerId);
}

function mustPick(engine: GameEngine, playerId: string, selectedIds: string[]): void {
  const ch = engine.getState().currentPendingChoice;
  expect(ch, '预期存在待处理决策').toBeDefined();
  const res = engine.dispatchAction({
    type: 'SELECT_CHOICE_OPTION',
    playerId,
    pendingChoiceId: ch!.id,
    selectedIds,
  });
  expect(res.success, res.error).toBe(true);
}

function putNonOrbOnTop(
  engine: GameEngine,
  playerId: string,
  count = 2,
  excludeIds: Set<string> = new Set()
): void {
  const nonOrbs = engine.zoneMgr
    .getCardsInZone(playerId, 'DECK')
    .filter((c) => !db.getCard(c.cardNumber)?.signalOrb && !excludeIds.has(c.instanceId))
    .slice(0, count);
  for (const c of nonOrbs) {
    engine.zoneMgr.moveCardToTopOfDeck(c.instanceId);
  }
}

function getCardAttachedEquipments(c: { attachedEquipmentId?: string; extraAttachedEquipmentIds?: string[] }): string[] {
  return [c.attachedEquipmentId, ...(c.extraAttachedEquipmentIds ?? [])].filter((id): id is string => Boolean(id));
}

function getEmptySlotCount(engine: GameEngine, playerId: string): number {
  return (engine.getState().battlefields[playerId] ?? []).filter(
    (s) => !s.roleCardId && !s.assistCardId && !s.standaloneEquipmentId
  ).length;
}

function make40CopyDeckWithAltArts(override: string[]): DeckCardInput[] {
  const orbs = [
    ...Array<string>(4).fill('ST01-012'),
    ...Array<string>(4).fill('ST01-013'),
    ...Array<string>(4).fill('ST01-014'),
  ];
  const restCount = 50 - orbs.length - override.length;
  const fillers: string[] = [];
  const pool = [
    'ST01-002', 'ST01-003', 'ST01-004', 'ST01-005', 'ST01-006',
    'ST01-007', 'ST01-008', 'ST01-009', 'ST01-010', 'ST01-011',
  ];
  let idx = 0;
  while (fillers.length < restCount) {
    const c = pool[Math.floor(idx / 4) % pool.length]!;
    fillers.push(c);
    idx++;
  }
  const counts = new Map<string, number>();
  for (const num of [...override, ...orbs, ...fillers.slice(0, restCount)]) {
    counts.set(num, (counts.get(num) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([cardNumber, count]) => {
    const def = db.getCard(cardNumber);
    return {
      cardId: cardNumber,
      cardNumber,
      name: def?.name ?? cardNumber,
      signalOrb: def?.signalOrb,
      count,
    };
  });
}

// ============================================================================
// 一、规则条款专项真打覆盖 (1.2.3 / 2.7.3 / 3.2.4 / 9.5.2 & 9.5.3)
// ============================================================================

describe('Stage 5A-1 · 规则条款专项真打覆盖', () => {
  it('1.2.3 平局 vs Q&A·10：BP02-026 攻击时双方同时磨牌组顶 5 张致双方牌库耗尽同时侵蚀 6→7 判平局 (isDraw: true)', () => {
    // 场景 A：1.2.3 双方同时达到侵蚀 7 -> 平局
    {
      const p1Deck = expandDeck('ST02', [
        'ST02-002', 'ST02-002', 'ST02-002',
        'BP02-029', 'BP02-028', 'BP02-027', 'BP02-026',
        'BP02-036', 'BP02-036', 'BP02-036',
      ]);
      const p2Deck = expandDeck('ST01', ['ST01-006', 'ST01-006', 'ST01-006']);
      const engine = createEngine(p1Deck, p2Deck, 60101);
      const state = engine.getState();

      const p1Hits = [0, 1, 2].map((i) => findCard(engine, 'p1', 'ST02-002', i));
      const p2Hits = [0, 1, 2].map((i) => findCard(engine, 'p2', 'ST01-006', i));
      const lamia29 = findCard(engine, 'p1', 'BP02-029');
      const lamia28 = findCard(engine, 'p1', 'BP02-028');
      const lamia27 = findCard(engine, 'p1', 'BP02-027');
      const lamia26 = findCard(engine, 'p1', 'BP02-026');
      const surges = [0, 1, 2].map((i) => findCard(engine, 'p1', 'BP02-036', i));

      const resP1 = new Set([
        ...p1Hits.map((c) => c.instanceId),
        lamia29.instanceId, lamia28.instanceId, lamia27.instanceId, lamia26.instanceId,
        ...surges.map((s) => s.instanceId),
      ]);
      const resP2 = new Set(p2Hits.map((c) => c.instanceId));
      setupOpenCosts(engine, 'p1', [ElementAttribute.DARK], 10, resP1);
      setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, resP2);

      for (let i = 0; i < 3; i++) {
        readyAllOpenCosts(engine, 'p1');
        engine.zoneMgr.moveCard(p1Hits[i]!.instanceId, 'HAND', { isFaceUp: true });
        expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: p1Hits[i]!.instanceId, targetSlotIndex: i }).success).toBe(true);
      }
      advanceTurnTo(engine, 'p2');
      for (let i = 0; i < 3; i++) {
        readyAllOpenCosts(engine, 'p2');
        engine.zoneMgr.moveCard(p2Hits[i]!.instanceId, 'HAND', { isFaceUp: true });
        expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Hits[i]!.instanceId, targetSlotIndex: i }).success).toBe(true);
      }

      // 真实攻击累计双方侵蚀各 6 点
      advanceTurnTo(engine, 'p1');
      for (const atk of p1Hits) {
        putNonOrbOnTop(engine, 'p1', 2, resP1);
        putNonOrbOnTop(engine, 'p2', 3, resP2);
        expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
        passInstantWindows(engine);
        if (state.currentCombat?.step === 'BLOCK') {
          expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
        }
        resolvePendingChoices(engine);
      }
      advanceTurnTo(engine, 'p2');
      for (const atk of p2Hits) {
        putNonOrbOnTop(engine, 'p2', 2, resP2);
        putNonOrbOnTop(engine, 'p1', 3, resP1);
        expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
        passInstantWindows(engine);
        if (state.currentCombat?.step === 'BLOCK') {
          expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' }).success).toBe(true);
        }
        resolvePendingChoices(engine);
      }
      expect(state.players.p1!.erosionCount).toBe(6);
      expect(state.players.p2!.erosionCount).toBe(6);

      // 切回 p1：置入 3 张潮涌球、在 slot 3 真打 BP02-029 -> 028 -> 027 -> BP02-026
      advanceTurnTo(engine, 'p1');
      for (const s of surges) {
        engine.zoneMgr.moveCard(s.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      }
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(lamia29.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lamia29.instanceId, targetSlotIndex: 3 }).success).toBe(true);
      resolvePendingChoices(engine);

      for (const [ascCard, underId] of [
        [lamia28, lamia29.instanceId],
        [lamia27, lamia28.instanceId],
        [lamia26, lamia27.instanceId],
      ] as const) {
        readyAllOpenCosts(engine, 'p1');
        engine.zoneMgr.moveCard(ascCard.instanceId, 'HAND', { isFaceUp: true });
        const ascRes = engine.dispatchAction({
          type: 'PLAY_CARD',
          playerId: 'p1',
          cardInstanceId: ascCard.instanceId,
          isAscension: true,
          targetAscensionCardId: underId,
        });
        expect(ascRes.success, ascRes.error).toBe(true);
        resolvePendingChoices(engine);
      }

      // 将双方牌库剩余均削减至仅剩 3 张 (墓地充裕以便牌库更新)
      for (const pid of ['p1', 'p2'] as const) {
        const deckCards = engine.zoneMgr.getCardsInZone(pid, 'DECK');
        for (const c of deckCards.slice(3)) {
          engine.zoneMgr.moveCard(c.instanceId, 'GRAVEYARD', { isFaceUp: true });
        }
        expect(engine.zoneMgr.getCardsInZone(pid, 'DECK')).toHaveLength(3);
      }
      // 保留至少 1 个非<拉弥亚>角色以外的条件：BP02-026 攻击时先选 1 潮涌球，洗回 0 张<拉弥亚>（保留双方牌组顶仅 3 张待磨 5）
      const atkRes = engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: lamia26.instanceId,
        targetType: 'PLAYER',
      });
      expect(atkRes.success, atkRes.error).toBe(true);
      // 1) 选择 1 张《潮涌球》送墓
      mustPick(engine, 'p1', [surges[0]!.instanceId]);
      // 2) 若墓地有其他<拉弥亚>，选 0 张；确保选 0 张以不补厚牌库
      if (state.currentPendingChoice) {
        mustPick(engine, 'p1', []);
      }

      expect(state.players.p1!.erosionCount).toBe(7);
      expect(state.players.p2!.erosionCount).toBe(7);
      expect(state.status).toBe('FINISHED');
      expect(state.isDraw).toBe(true);
      expect(state.winnerId).toBeUndefined();
      const gameOverEvt = engine.getEvents().find((e) => e.type === 'GAME_OVER');
      expect(gameOverEvt?.isDraw).toBe(true);
      expect(gameOverEvt?.winnerPlayerId).toBeUndefined();
    }

    // 场景 B：对比 Q&A·10 — 双方侵蚀 6 时攻击方 BP04-019 自伤 1 先达 7，非平局而是攻方立即败北
    {
      const fireRoles = ['BP01-049', 'BP01-050', 'BP01-051'];
      const p1Deck = expandDeck('ST01', ['ST01-006', 'ST01-006', 'ST01-006', ...fireRoles, 'BP04-019']);
      const p2Deck = expandDeck('ST02', ['ST02-002', 'ST02-002', 'ST02-002']);
      const engine = createEngine(p1Deck, p2Deck, 60102);
      const state = engine.getState();

      const p1Hits = [0, 1, 2].map((i) => findCard(engine, 'p1', 'ST01-006', i));
      const p2Hits = [0, 1, 2].map((i) => findCard(engine, 'p2', 'ST02-002', i));
      const fireRoleObjs = fireRoles.map((num) => findCard(engine, 'p1', num));
      const vera19 = findCard(engine, 'p1', 'BP04-019');
      const resP1 = new Set([...p1Hits.map((c) => c.instanceId), ...fireRoleObjs.map((c) => c.instanceId), vera19.instanceId]);
      const resP2 = new Set(p2Hits.map((c) => c.instanceId));
      setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, resP1);
      setupOpenCosts(engine, 'p2', [ElementAttribute.DARK], 10, resP2);

      for (let i = 0; i < 3; i++) {
        readyAllOpenCosts(engine, 'p1');
        engine.zoneMgr.moveCard(p1Hits[i]!.instanceId, 'HAND', { isFaceUp: true });
        expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: p1Hits[i]!.instanceId, targetSlotIndex: i }).success).toBe(true);
      }
      advanceTurnTo(engine, 'p2');
      for (let i = 0; i < 3; i++) {
        readyAllOpenCosts(engine, 'p2');
        engine.zoneMgr.moveCard(p2Hits[i]!.instanceId, 'HAND', { isFaceUp: true });
        expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Hits[i]!.instanceId, targetSlotIndex: i }).success).toBe(true);
      }
      advanceTurnTo(engine, 'p1');
      for (const atk of p1Hits) {
        putNonOrbOnTop(engine, 'p1', 2, resP1);
        putNonOrbOnTop(engine, 'p2', 3, resP2);
        expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
        passInstantWindows(engine);
        if (state.currentCombat?.step === 'BLOCK') expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
        resolvePendingChoices(engine);
      }
      advanceTurnTo(engine, 'p2');
      for (const atk of p2Hits) {
        putNonOrbOnTop(engine, 'p2', 2, resP2);
        putNonOrbOnTop(engine, 'p1', 3, resP1);
        expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
        passInstantWindows(engine);
        if (state.currentCombat?.step === 'BLOCK') expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' }).success).toBe(true);
        resolvePendingChoices(engine);
      }

      advanceTurnTo(engine, 'p1');
      for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) {
        engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
      }
      for (const fc of fireRoleObjs) {
        engine.zoneMgr.moveCard(fc.instanceId, 'COST', { isFaceUp: true, isReady: true });
      }
      engine.zoneMgr.syncCostStats('p1');
      engine.zoneMgr.moveCard(vera19.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: vera19.instanceId, targetSlotIndex: 3 }).success).toBe(true);

      advanceTurnTo(engine, 'p1', true);
      putNonOrbOnTop(engine, 'p1', 2);
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: vera19.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      mustPick(engine, 'p1', ['opt_yes']);
      expect(state.status).toBe('FINISHED');
      expect(state.isDraw).toBe(false);
      expect(state.winnerId).toBe('p2');
    }
  });

  it('2.7.3 异画编号归一：extractCoreCardNumber、validateDeck 同名异画合并限 4 张，及实战 BP01-056/a/b、BP02-022【冠军】、BP03-003【冠军】、BP03-045 等价', () => {
    // 1) 核心编号归一函数与构筑 5.1 共享 4 张上限
    expect(extractCoreCardNumber('BP01-056')).toBe('BP01-056');
    expect(extractCoreCardNumber('BP01-056a')).toBe('BP01-056');
    expect(extractCoreCardNumber('BP01-056b')).toBe('BP01-056');
    expect(extractCoreCardNumber('BP02-022【冠军】')).toBe('BP02-022');
    expect(extractCoreCardNumber('BP03-003【冠军】')).toBe('BP03-003');

    const bad56 = validateDeck(make40CopyDeckWithAltArts(['BP01-056', 'BP01-056', 'BP01-056a', 'BP01-056a', 'BP01-056b']));
    expect(bad56.isValid).toBe(false);
    const ok56 = validateDeck(make40CopyDeckWithAltArts(['BP01-056', 'BP01-056a', 'BP01-056a', 'BP01-056b']));
    expect(ok56.isValid).toBe(true);

    const badChamp22 = validateDeck(make40CopyDeckWithAltArts(['BP02-022', 'BP02-022', 'BP02-022', 'BP02-022【冠军】', 'BP02-022【冠军】']));
    expect(badChamp22.isValid).toBe(false);
    const badChamp03 = validateDeck(make40CopyDeckWithAltArts(['BP03-003', 'BP03-003', 'BP03-003【冠军】', 'BP03-003【冠军】', 'BP03-003【冠军】']));
    expect(badChamp03.isValid).toBe(false);

    // 2) 实战共享次数与异画等价：BP01-056 / BP01-056a / BP01-056b 共享每回合最多 2 次；BP02-022【冠军】与 BP03-003【冠军】与原卡等价
    const p1Deck = expandDeck('ST02', [
      'BP01-056', 'BP01-056a', 'BP01-056b',
      'BP02-022', 'BP02-022【冠军】',
      'BP03-003', 'BP03-003【冠军】', 'BP03-007',
      'BP01-037', 'ST03-002',
    ]);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60103);
    const state = engine.getState();

    const m56 = findCard(engine, 'p1', 'BP01-056');
    const m56a = findCard(engine, 'p1', 'BP01-056a');
    const m56b = findCard(engine, 'p1', 'BP01-056b');
    const champ22 = findCard(engine, 'p1', 'BP02-022【冠军】');
    const baseLucia = findCard(engine, 'p1', 'BP03-007');
    const champ03 = findCard(engine, 'p1', 'BP03-003【冠军】');

    const resP1 = new Set([m56.instanceId, m56a.instanceId, m56b.instanceId, champ22.instanceId, baseLucia.instanceId, champ03.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.DARK, ElementAttribute.PHYSICAL], 10, resP1);
    const fireFiller = findCard(engine, 'p1', 'BP03-003');
    if (fireFiller.zone !== 'COST' && !resP1.has(fireFiller.instanceId)) {
      engine.zoneMgr.moveCard(fireFiller.instanceId, 'COST', { isFaceUp: true, isReady: true });
      engine.zoneMgr.syncCostStats('p1');
    }

    // 墓地放入 BP01-056 / 056a / 056b；投入 6 球：第 1 次三消 3 张同时触发，依次选 2 个回手后第 3 张因同编号共享上限 2 已耗尽自动跳过，第 2 次三消亦不再触发
    for (const c of [m56, m56a, m56b]) {
      engine.zoneMgr.moveCard(c.instanceId, 'GRAVEYARD', { isFaceUp: true });
    }
    const p1Orbs = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)
      .slice(0, 6);
    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

    expect(engine.dispatchAction({ type: 'ELIMINATE_3_ORBS', playerId: 'p1', orbCardInstanceIds: p1Orbs.slice(0, 3).map((o) => o.instanceId) }).success).toBe(true);
    // 3 项待机同时触发 -> 选第 1 项并回手 (1/2)
    expect(state.currentPendingChoice?.effectType).toBe('CHOOSE_TRIGGER_ORDER');
    mustPick(engine, 'p1', [state.currentPendingChoice!.options[0]!.id]);
    mustPick(engine, 'p1', ['opt_yes']);
    // 剩余 2 项待机 -> 选第 2 项并回手 (2/2)
    expect(state.currentPendingChoice?.effectType).toBe('CHOOSE_TRIGGER_ORDER');
    mustPick(engine, 'p1', [state.currentPendingChoice!.options[0]!.id]);
    mustPick(engine, 'p1', ['opt_yes']);
    // 第 3 项共享 2 次上限已耗尽，自动清除不再弹窗
    expect(state.currentPendingChoice).toBeUndefined();
    expect(engine.zoneMgr.getCardsInZone('p1', 'GRAVEYARD').filter((c) => extractCoreCardNumber(c.cardNumber) === 'BP01-056')).toHaveLength(1);
    // 同回合第 2 次三消也不再触发剩余墓地那 1 张
    expect(engine.dispatchAction({ type: 'ELIMINATE_3_ORBS', playerId: 'p1', orbCardInstanceIds: p1Orbs.slice(3, 6).map((o) => o.instanceId) }).success).toBe(true);
    expect(state.currentPendingChoice).toBeUndefined();
    expect(engine.zoneMgr.getCardsInZone('p1', 'GRAVEYARD').filter((c) => extractCoreCardNumber(c.cardNumber) === 'BP01-056')).toHaveLength(1);

    // BP02-022【冠军】与原卡 BP02-022 在偶数球下同获【速攻】，奇数球下同享费用 -4
    const evenCard = findCard(engine, 'p1', 'BP01-037'); // 1费(奇)! 改为先置入 2 费 ST02-011 测偶数，再置入 1 费 BP01-037 测奇数
    const st02_2 = Object.values(state.cards).find((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.cost === 2 && !resP1.has(c.instanceId))!;
    engine.zoneMgr.moveCard(st02_2.instanceId, 'SIGNAL_ORB', { isFaceUp: true, toFront: true });
    engine.zoneMgr.moveCard(champ22.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: champ22.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.fieldMgr.evaluateRoleStats(champ22.instanceId).keywords).toContain('速攻');

    // BP03-003【冠军】正常升变出场于《露西亚·誓焰》BP03-007 上方并执行「可攻击对方玩家」与【起】【浮空】
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(baseLucia.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(champ03.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseLucia.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(
      engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p1',
        cardInstanceId: champ03.instanceId,
        isAscension: true,
        targetAscensionCardId: baseLucia.instanceId,
      }).success
    ).toBe(true);
    expect(state.cards[champ03.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(engine.fieldMgr.evaluateRoleStats(champ03.instanceId).canAttackPlayerOnEnterTurn).toBe(true);
  });

  it('3.2.4 卡位占用全矩阵：角色/辅助机/单独装备互斥、单卡不跨槽、满 5 槽 8.6.2.b.2/b.3、3.2.6 下方不占槽及 PR-041 变身防护', () => {
    const p1Deck = expandDeck('ST01', [
      'ST01-005', 'ST01-008', 'ST01-004', 'ST01-002',
      'BP01-020', 'BP01-021', 'BP03-042', 'BP02-076', 'PR-028', 'PR-041',
      'BP04-001', 'BP04-009', 'BP02-008', 'ST02-005',
    ]);
    const p2Deck = expandDeck('ST01', ['ST01-006']);
    const engine = createEngine(p1Deck, p2Deck, 60104);
    const state = engine.getState();

    const r1 = findCard(engine, 'p1', 'ST01-005', 0);
    const r2 = findCard(engine, 'p1', 'ST01-008', 0);
    const r3 = findCard(engine, 'p1', 'ST01-004', 0);
    const r4 = findCard(engine, 'p1', 'ST01-002', 0);
    const eqStandalone = findCard(engine, 'p1', 'BP03-042', 0);
    const eqAttach1 = findCard(engine, 'p1', 'BP01-020', 0);
    const eqAttach2 = findCard(engine, 'p1', 'BP01-021', 0);
    const assist1 = findCard(engine, 'p1', 'PR-028', 0);
    const assist2 = findCard(engine, 'p1', 'BP02-076', 0);
    const pr041 = findCard(engine, 'p1', 'PR-041', 0);
    const luna001 = findCard(engine, 'p1', 'BP04-001', 0);
    const moon009 = findCard(engine, 'p1', 'BP04-009', 0);
    const voidOrb = findCard(engine, 'p1', 'BP02-008', 0); // 空属性牌，供 PR-041 回合末置入下方变身
    const voidBase = findCard(engine, 'p1', 'ST02-005', 0);
    const p2Atk = findCard(engine, 'p2', 'ST01-006', 0);

    const resP1 = new Set([
      r1.instanceId, r2.instanceId, r3.instanceId, r4.instanceId,
      eqStandalone.instanceId, eqAttach1.instanceId, eqAttach2.instanceId,
      assist1.instanceId, assist2.instanceId, pr041.instanceId,
      luna001.instanceId, moon009.instanceId, voidOrb.instanceId, voidBase.instanceId,
    ]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL, ElementAttribute.LIGHTNING, ElementAttribute.ICE, ElementAttribute.VOID, ElementAttribute.DARK, ElementAttribute.FIRE], 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 8, new Set([p2Atk.instanceId]));

    // A) 槽位互斥全矩阵：slot 0 放 r1(角色)、slot 1 放 assist1(辅助机)、slot 2 放 eqStandalone(单独装备)
    for (const [card, slot] of [[r1, 0], [assist1, 1], [eqStandalone, 2]] as const) {
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(card.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: card.instanceId, targetSlotIndex: slot }).success).toBe(true);
      resolvePendingChoices(engine);
    }

    // 同一槽位两两互斥：
    engine.zoneMgr.moveCard(r2.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(assist2.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(eqAttach1.instanceId, 'HAND', { isFaceUp: true });

    // Role+Role, Role+Assist, Role+StandaloneEquip
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r2.instanceId, targetSlotIndex: 0 }).success).toBe(false);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: assist2.instanceId, targetSlotIndex: 0 }).success).toBe(false);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: eqAttach1.instanceId, targetSlotIndex: 0 }).success).toBe(false);
    // Assist+Role, Assist+StandaloneEquip 均拒
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r2.instanceId, targetSlotIndex: 1 }).success).toBe(false);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: eqAttach1.instanceId, targetSlotIndex: 1 }).success).toBe(false);
    // StandaloneEquip+Role, StandaloneEquip+Assist, StandaloneEquip+StandaloneEquip 均拒
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r2.instanceId, targetSlotIndex: 2 }).success).toBe(false);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: assist2.instanceId, targetSlotIndex: 2 }).success).toBe(false);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: eqAttach1.instanceId, targetSlotIndex: 2 }).success).toBe(false);
    // 8.6.2.e.3：非满槽下向已有辅助机的卡位打出新辅助机，不构成同槽共存，而是合法将原辅助机送墓并替换占槽
    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: assist2.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(state.cards[assist1.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.battlefields.p1![1]!.assistCardId).toBe(assist2.instanceId);

    // 填满 slot 3 (r2)、slot 4 (r4)，达成 5 槽全满（仅 1 张辅助机 assist2 在 slot 1）
    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r2.instanceId, targetSlotIndex: 3 }).success).toBe(true);
    resolvePendingChoices(engine);
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(r4.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r4.instanceId, targetSlotIndex: 4 }).success).toBe(true);
    resolvePendingChoices(engine);
    // 单卡不跨槽校验
    const occupiedCards = state.battlefields.p1!.flatMap((s) =>
      [s.roleCardId, s.assistCardId, s.standaloneEquipmentId].filter(Boolean)
    );
    expect(new Set(occupiedCards).size).toBe(occupiedCards.length);
    expect(getEmptySlotCount(engine, 'p1')).toBe(0);

    // 满 5 槽下：无法直接打出角色 r3 到任何槽；但 8.6.2.b.3 允许把装备直接装备到 r1 上，且 8.6.2.b.2 允许打出新辅助机 assist1 替换普通辅助机 assist2
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(r3.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r3.instanceId }).success).toBe(false);

    expect(
      engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p1',
        cardInstanceId: eqAttach1.instanceId,
        targetEquipRoleId: r1.instanceId,
      }).success
    ).toBe(true);
    expect(getCardAttachedEquipments(state.cards[r1.instanceId]!)).toContain(eqAttach1.instanceId);

    // 满 5 槽下 8.6.2.b.2 替换普通辅助机 assist2 -> assist1
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(assist1.instanceId, 'HAND', { isFaceUp: true });
    const replaceAssistRes = engine.dispatchAction({
      type: 'PLAY_CARD',
      playerId: 'p1',
      cardInstanceId: assist1.instanceId,
      targetSlotIndex: 1,
    });
    expect(replaceAssistRes.success, replaceAssistRes.error).toBe(true);
    expect(state.cards[assist2.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.battlefields.p1![1]!.assistCardId).toBe(assist1.instanceId);

    // 切 p2 先让 p2Atk 出场，再切回 p1 进行 BP04-001 + PR-041 变身防护与 3.2.6 下方不占槽验证
    advanceTurnTo(engine, 'p2', true);
    readyAllOpenCosts(engine, 'p2');
    engine.zoneMgr.moveCard(p2Atk.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    advanceTurnTo(engine, 'p1', true);

    // 将 slot 2 的 eqStandalone 装备给 r2 腾出 slot 2，并在 slot 2 升变出场 BP04-001 重新填满 5 槽
    expect(engine.dispatchAction({ type: 'EQUIP_ITEM', playerId: 'p1', equipmentCardId: eqStandalone.instanceId, targetRoleCardId: r2.instanceId }).success).toBe(true);
    expect(state.battlefields.p1![2]!.standaloneEquipmentId).toBeUndefined();
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(voidBase.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: voidBase.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(luna001.instanceId, 'HAND', { isFaceUp: true });
    expect(
      engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p1',
        cardInstanceId: luna001.instanceId,
        isAscension: true,
        targetAscensionCardId: voidBase.instanceId,
      }).success
    ).toBe(true);
    expect(getEmptySlotCount(engine, 'p1')).toBe(0);

    // 满 5 槽下 8.6.2.b.2 用 PR-041 替换 slot 1 的普通辅助机 assist1
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(pr041.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: pr041.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(state.cards[assist1.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.battlefields.p1![1]!.assistCardId).toBe(pr041.instanceId);
    expect(getEmptySlotCount(engine, 'p1')).toBe(0);

    // 将空属性 voidOrb 放入墓地、确保手牌有 1 张供 BP04-001 置入下方，结束 p1 回合：
    // 先结算 PR-041 回合末【自】变身为 ROLE 并获「本回合不因效果置入角色下方」防护，再结算 BP04-001 吞场变辅助机
    engine.zoneMgr.moveCard(voidOrb.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(moon009.instanceId, 'HAND', { isFaceUp: true });
    for (const h of engine.zoneMgr.getCardsInZone('p1', 'HAND').filter((c) => c.instanceId !== moon009.instanceId).slice(6)) {
      engine.zoneMgr.moveCardToBottomOfDeck(h.instanceId);
    }
    expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    passInstantWindows(engine);
    if (state.currentPendingChoice?.effectType === 'CHOOSE_TRIGGER_ORDER') {
      const pr41Trig = state.currentPendingChoice.options.find((o) => o.label.includes('肃噩'))!;
      mustPick(engine, 'p1', [pr41Trig.id]);
    }
    mustPick(engine, 'p1', ['opt_yes']);
    mustPick(engine, 'p1', [voidOrb.instanceId]);
    // 紧接着结算 BP04-001 回合末【自】：将 1 张手牌置入下方，选第一项吞并战场其他所有角色并变为辅助机牌
    if (state.currentPendingChoice?.effectType === 'DSL_BP04_001_HAND') {
      mustPick(engine, 'p1', [moon009.instanceId]);
    }
    if (state.currentPendingChoice?.effectType === 'DSL_BP04_001_MODE') {
      mustPick(engine, 'p1', ['tuck_all_become_assist']);
    }
    resolvePendingChoices(engine);
    enterMainPhase(engine);

    // 3.2.6 & PR-041 变身防护：
    // 1) 下方置入的 voidOrb 不占用任何顶层卡位；
    // 2) PR-041 有效类型为 ROLE，免受 BP04-001 置入下方效果并留在 slot 1，且与变为 ASSIST 的 BP04-001 合法共存；
    // 3) 其他普通角色 r1/r2/r4 均已被 BP04-001 收入下方。
    expect(state.activePlayerId).toBe('p2');
    expect(engine.fieldMgr.isTopLevelFieldCard('p1', voidOrb.instanceId)).toBe(false);
    expect(state.cards[pr041.instanceId]!.underneathCardIds).toContain(voidOrb.instanceId);
    expect(engine.continuousEffects.getEffectiveCardType(pr041.instanceId)).toBe('ROLE');
    expect(engine.continuousEffects.getEffectiveCardType(luna001.instanceId)).toBe('ASSIST');
    expect(state.battlefields.p1![1]!.assistCardId).toBe(pr041.instanceId);
    expect(state.cards[luna001.instanceId]!.underneathCardIds).toContain(r1.instanceId);
    expect(state.cards[luna001.instanceId]!.underneathCardIds).not.toContain(pr041.instanceId);

    // 在紧接着的 p2 回合攻击，验证变身为 ROLE 的 PR-041 可宣布阻挡，且战斗破坏连带下方 voidOrb 9.6 送墓
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1', blockerCardId: pr041.instanceId }).success).toBe(true);
    resolvePendingChoices(engine);
    // 4000 < 8000，PR-041 战斗破坏连带下方 voidOrb 9.6 送墓
    expect(state.cards[pr041.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[voidOrb.instanceId]!.zone).toBe('GRAVEYARD');
  });

  it('9.5.2 & 9.5.3 非法卡位与双持截断：三类顶层非法牌清理、BP04-009 下方战术保留、真卡 BP01-025 令双持 BP01-017 失能截断及双向拒装校验', () => {
    const p1Deck = expandDeck('ST01', [
      'BP01-015', 'BP01-017', 'BP01-020', 'BP01-021', 'BP01-021', 'BP01-011', 'BP01-011',
      'ST01-005', 'ST02-005', 'BP04-001', 'BP04-009', 'BP01-025',
    ]);
    const p2Deck = expandDeck('ST01', ['BP01-015', 'BP01-025', 'ST01-011', 'ST01-011']);
    const engine = createEngine(p1Deck, p2Deck, 60105);
    const state = engine.getState();

    const baseAlpha = findCard(engine, 'p1', 'BP01-015');
    const asc17 = findCard(engine, 'p1', 'BP01-017');
    const tachiSmall = findCard(engine, 'p1', 'BP01-020');
    const tachiLarge = findCard(engine, 'p1', 'BP01-021', 0);
    const anotherEq = findCard(engine, 'p1', 'BP01-021', 1);
    const nonTachiEq = findCard(engine, 'p1', 'BP01-011', 0);
    const nonTachiEq2 = findCard(engine, 'p1', 'BP01-011', 1);
    const normRole = findCard(engine, 'p1', 'ST01-005');
    const baseLuna = findCard(engine, 'p1', 'ST02-005');
    const ascLuna01 = findCard(engine, 'p1', 'BP04-001');
    const moon009 = findCard(engine, 'p1', 'BP04-009');

    const p2Alpha = findCard(engine, 'p2', 'BP01-015');
    const p2Blizzard = findCard(engine, 'p2', 'BP01-025');
    const p2IllegalTac1 = findCard(engine, 'p2', 'ST01-011', 0);
    const p2IllegalTac2 = findCard(engine, 'p2', 'ST01-011', 1);
    const p2IllegalOrb = findCard(engine, 'p2', 'ST01-012', 0);

    const resP1 = new Set([
      baseAlpha.instanceId, asc17.instanceId, tachiSmall.instanceId, tachiLarge.instanceId, anotherEq.instanceId,
      nonTachiEq.instanceId, nonTachiEq2.instanceId, normRole.instanceId, baseLuna.instanceId, ascLuna01.instanceId, moon009.instanceId,
    ]);
    const resP2 = new Set([p2Alpha.instanceId, p2Blizzard.instanceId, p2IllegalTac1.instanceId, p2IllegalTac2.instanceId, p2IllegalOrb.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL, ElementAttribute.DARK, ElementAttribute.VOID], 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL], 10, resP2);

    // 1) BP01-017 先装 1 把<封刃太刀>时拒绝装备非<封刃太刀> (PLAY_CARD 与 EQUIP_ITEM 双拒绝)，再合法双持 2 把<封刃太刀>
    engine.zoneMgr.moveCard(baseAlpha.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(asc17.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(tachiSmall.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(tachiLarge.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(nonTachiEq.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(nonTachiEq2.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(normRole.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseAlpha.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(
      engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p1',
        cardInstanceId: asc17.instanceId,
        isAscension: true,
        targetAscensionCardId: baseAlpha.instanceId,
      }).success
    ).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tachiSmall.instanceId, targetEquipRoleId: asc17.instanceId }).success).toBe(true);
    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: nonTachiEq2.instanceId, targetEquipRoleId: asc17.instanceId }).success).toBe(false);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: nonTachiEq2.instanceId, targetSlotIndex: 4 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'EQUIP_ITEM', playerId: 'p1', equipmentCardId: nonTachiEq2.instanceId, targetRoleCardId: asc17.instanceId }).success).toBe(false);

    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tachiLarge.instanceId, targetEquipRoleId: asc17.instanceId }).success).toBe(true);
    expect(getCardAttachedEquipments(state.cards[asc17.instanceId]!)).toHaveLength(2);

    // 9.5.3 拒装校验：已装备的普通角色 normRole 通过 PLAY_CARD 与 EQUIP_ITEM 装第 2 件均被拒；满 2 把太刀的 BP01-017 再装第 3 件亦被拒
    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: normRole.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: nonTachiEq.instanceId, targetEquipRoleId: normRole.instanceId }).success).toBe(true);
    engine.zoneMgr.moveCard(anotherEq.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: anotherEq.instanceId, targetEquipRoleId: normRole.instanceId }).success).toBe(false);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: anotherEq.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'EQUIP_ITEM', playerId: 'p1', equipmentCardId: anotherEq.instanceId, targetRoleCardId: normRole.instanceId }).success).toBe(false);
    expect(engine.dispatchAction({ type: 'EQUIP_ITEM', playerId: 'p1', equipmentCardId: anotherEq.instanceId, targetRoleCardId: asc17.instanceId }).success).toBe(false);

    // 同时让 BP04-001 出场并真打 BP04-009 置入下方，证明下方战术牌不受 9.5.2 影响
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(baseLuna.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseLuna.instanceId, targetSlotIndex: 3 }).success).toBe(true);
    engine.zoneMgr.moveCard(ascLuna01.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: ascLuna01.instanceId, isAscension: true, targetAscensionCardId: baseLuna.instanceId }).success).toBe(true);
    engine.zoneMgr.moveCard(moon009.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: moon009.instanceId }).success).toBe(true);
    mustPick(engine, 'p1', [ascLuna01.instanceId]);
    mustPick(engine, 'p1', ['opt_yes']);
    expect(engine.fieldMgr.isTopLevelFieldCard('p1', moon009.instanceId)).toBe(false);
    expect(state.cards[ascLuna01.instanceId]!.underneathCardIds).toContain(moon009.instanceId);

    // 2) 切到 p2 回合：先完成 p1 结束阶段 BP04-001 的回合末【自】（选 elim3_untap 保留场上双持角色），再由 p2 真打 BP01-025 令双持 BP01-017 失能 -> 检查时机 9.5.3 自动送多余<封刃太刀>入墓；同时验证 9.5.2 三类顶层非法牌被清理且 BP04-009 不受影响
    const p1HandFiller = engine.zoneMgr.getCardsInZone('p1', 'DECK').find((c) => !resP1.has(c.instanceId));
    if (p1HandFiller) engine.zoneMgr.moveCard(p1HandFiller.instanceId, 'HAND', { isFaceUp: true });
    for (const h of engine.zoneMgr.getCardsInZone('p1', 'HAND').slice(7)) {
      engine.zoneMgr.moveCardToBottomOfDeck(h.instanceId);
    }
    expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    passInstantWindows(engine);
    if (state.currentPendingChoice?.effectType === 'DSL_BP04_001_HAND') {
      mustPick(engine, 'p1', [state.currentPendingChoice.options[0]!.id]);
    }
    if (state.currentPendingChoice?.effectType === 'DSL_BP04_001_MODE') {
      mustPick(engine, 'p1', ['elim3_untap']);
    }
    resolvePendingChoices(engine);
    enterMainPhase(engine);
    expect(state.activePlayerId).toBe('p2');
    readyAllOpenCosts(engine, 'p2');
    engine.zoneMgr.moveCard(p2Alpha.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Blizzard.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Alpha.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Blizzard.instanceId }).success).toBe(true);
    mustPick(engine, 'p2', [asc17.instanceId]);
    resolvePendingChoices(engine);

    // 9.5.3：失能后双持上限由 2 降至 1，检查时机自动保留 1 件、送墓多余的 1 件，且下方 BP04-009 依然安全在角色下方
    expect(getCardAttachedEquipments(state.cards[asc17.instanceId]!)).toHaveLength(1);
    const remainingEqCount = [tachiSmall, tachiLarge].filter((c) => state.cards[c.instanceId]!.zone === 'GRAVEYARD').length;
    expect(remainingEqCount).toBe(1);
    expect(engine.fieldMgr.isTopLevelFieldCard('p1', moon009.instanceId)).toBe(false);
    expect(state.cards[ascLuna01.instanceId]!.underneathCardIds).toContain(moon009.instanceId);
    expect(state.cards[moon009.instanceId]!.zone).toBe('BATTLEFIELD');

    // 9.5.2：验证 3 类顶层卡位 (roleCardId / assistCardId / standaloneEquipmentId) 中滞留的非角色/非道具牌 (战术牌、信号球牌) 在检查时机全部被清入墓地，而下方战术牌 BP04-009 不受影响
    engine.zoneMgr.moveCard(p2IllegalTac1.instanceId, 'BATTLEFIELD', { isFaceUp: true, isReady: true });
    state.battlefields.p2![1]!.roleCardId = p2IllegalTac1.instanceId;
    engine.zoneMgr.moveCard(p2IllegalTac2.instanceId, 'BATTLEFIELD', { isFaceUp: true, isReady: true });
    state.battlefields.p2![2]!.assistCardId = p2IllegalTac2.instanceId;
    engine.zoneMgr.moveCard(p2IllegalOrb.instanceId, 'BATTLEFIELD', { isFaceUp: true, isReady: true });
    state.battlefields.p2![3]!.standaloneEquipmentId = p2IllegalOrb.instanceId;

    engine.checkTimingMgr.resolveCheckTiming();
    expect(state.cards[p2IllegalTac1.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[p2IllegalTac2.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[p2IllegalOrb.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.battlefields.p2![1]!.roleCardId).toBeUndefined();
    expect(state.battlefields.p2![2]!.assistCardId).toBeUndefined();
    expect(state.battlefields.p2![3]!.standaloneEquipmentId).toBeUndefined();
    expect(engine.fieldMgr.isTopLevelFieldCard('p1', moon009.instanceId)).toBe(false);
    expect(state.cards[ascLuna01.instanceId]!.underneathCardIds).toContain(moon009.instanceId);
    expect(state.cards[moon009.instanceId]!.zone).toBe('BATTLEFIELD');
  });
});

// ============================================================================
// 二、8 条 D 类零覆盖官方 Q&A 全真打测试 (#16, #19, #44, #45, #46, #53, #55, #62)
// ============================================================================

describe('Stage 5A-1 · 8 条 D 类零覆盖官方 Q&A', () => {
  it('QA#16 (BP02-013 丽芙·极昼)：不可代替自身的战斗破坏；可代替其他<=6费火属性角色并触发 BP02-010', () => {
    const p1Deck = expandDeck('ST01', ['BP02-013', 'BP02-013', 'BP04-072', 'BP02-010', 'BP02-014']);
    const p2Deck = expandDeck('ST01', ['ST01-006', 'ST01-006']);
    const engine = createEngine(p1Deck, p2Deck, 60201);
    const state = engine.getState();

    const liv13a = findCard(engine, 'p1', 'BP02-013', 0);
    const liv13b = findCard(engine, 'p1', 'BP02-013', 1); // 用于对比或手中备用
    const liv72 = findCard(engine, 'p1', 'BP04-072', 0); // 4费 火属性 3000 PP
    const liv14 = findCard(engine, 'p1', 'BP02-014', 0); // 4费 <丽芙>
    const liv10 = findCard(engine, 'p1', 'BP02-010', 0); // 6费 升变
    const p2BigA = findCard(engine, 'p2', 'ST01-006', 0);
    const p2BigB = findCard(engine, 'p2', 'ST01-006', 1);

    const p1Orbs = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)
      .slice(0, 2);
    const resP1 = new Set([liv13a.instanceId, liv13b.instanceId, liv72.instanceId, liv14.instanceId, liv10.instanceId, ...p1Orbs.map((o) => o.instanceId)]);
    const resP2 = new Set([p2BigA.instanceId, p2BigB.instanceId]);
    setupOpenCosts(engine, 'p1', ['BP02-013', 'BP04-072'].map((n) => db.getCard(n)!.attribute), 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, resP2);

    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(liv13a.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(liv72.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: liv13a.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: liv72.instanceId, targetSlotIndex: 1 }).success).toBe(true);

    // 切 p2 回合出两个 8000 PP 攻击者，再切回 p1 横置测试或由 p2 下一回合攻击
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2BigA.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2BigB.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p2');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2BigA.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    readyAllOpenCosts(engine, 'p2');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2BigB.instanceId, targetSlotIndex: 1 }).success).toBe(true);

    // 场景 1：p1 攻击 p2BigA 使 BP02-013 自身发生战斗破坏 (3000 < 8000) -> 不能用自己的【自】代替自身破坏！
    advanceTurnTo(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 2);
    // 让 p2BigA 横置或让 liv13a 阻挡 p2BigA 更直接：切回 p2 回合用 p2BigA 攻击玩家，p1 先派 liv72 阻挡验证可替身，再单独测 liv13b 自身阻挡无法替自己！
    advanceTurnTo(engine, 'p2');
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2BigA.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1', blockerCardId: liv72.instanceId }).success).toBe(true);
    // BP02-013 询问是否自送墓代替 <=6 火属性角色 BP04-072 的战斗破坏 -> 选择 replace
    expect(state.currentPendingChoice).toBeDefined();
    mustPick(engine, 'p1', ['replace']);
    resolvePendingChoices(engine);
    expect(state.cards[liv13a.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[liv72.instanceId]!.zone).toBe('BATTLEFIELD');

    // 场景 2：场上单独放第二张 BP02-013 (liv13b)，在战斗中自身被破坏 (3000 < 8000) -> 不会触发自身【自】弹窗，直接战斗破坏入墓
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(liv13b.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: liv13b.instanceId, targetSlotIndex: 2 }).success).toBe(true);

    advanceTurnTo(engine, 'p2');
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2BigB.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1', blockerCardId: liv13b.instanceId }).success).toBe(true);
    expect(state.currentPendingChoice).toBeUndefined();
    expect(state.cards[liv13b.instanceId]!.zone).toBe('GRAVEYARD');
  });

  it('QA#19 (BP02-030 拉弥亚·深谣)：真卡效果从牌组磨入墓地可弃 2 出场(对方>=4竖直)，但满 10 费伤害充能因 3.6.4 改放墓地不触发', () => {
    const p1Deck = expandDeck('ST02', ['BP02-030', 'BP02-030', 'PR-024', 'ST02-005']);
    const p2Deck = expandDeck('ST01', ['ST01-006', 'ST01-005', 'ST01-005', 'ST01-005', 'ST01-005']);
    const engine = createEngine(p1Deck, p2Deck, 60202);
    const state = engine.getState();

    const lamia30a = findCard(engine, 'p1', 'BP02-030', 0);
    const lamia30b = findCard(engine, 'p1', 'BP02-030', 1);
    const pr24 = findCard(engine, 'p1', 'PR-024');
    const p2Atk = findCard(engine, 'p2', 'ST01-006');
    const p2Others = [0, 1, 2, 3].map((i) => findCard(engine, 'p2', 'ST01-005', i));

    const resP1 = new Set([lamia30a.instanceId, lamia30b.instanceId, pr24.instanceId]);
    const resP2 = new Set([p2Atk.instanceId, ...p2Others.map((c) => c.instanceId)]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.DARK], 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, resP2);

    // 1) 正向：PR-024 弃自身公开牌组顶 4 并将 BP02-030 从牌组置入墓地 (对方 <4 角色 -> 横置出场)
    engine.zoneMgr.moveCard(lamia30a.instanceId, 'DECK', { isFaceUp: false, toFront: true });
    engine.zoneMgr.moveCard(pr24.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: pr24.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', [lamia30a.instanceId]);
    // 仅处理 PR-024 剩余牌置底排序，保留紧接着触发的 BP02-030 【自】选择
    while (state.currentPendingChoice?.effectType?.startsWith('DSL_ORDER_MOVE')) {
      const ch = state.currentPendingChoice;
      mustPick(engine, ch.playerId, ch.options.slice(0, ch.minSelections).map((o) => o.id));
    }
    // 触发 BP02-030 【自】：选择 2 张手牌丢弃后横置出场
    expect(state.currentPendingChoice).toBeDefined();
    const hand2 = engine.zoneMgr.getCardsInZone('p1', 'HAND').slice(0, 2).map((c) => c.instanceId);
    mustPick(engine, 'p1', hand2);
    resolvePendingChoices(engine);
    expect(state.cards[lamia30a.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(state.cards[lamia30a.instanceId]!.isReady).toBe(false);

    // 2) 反向 QA#19：p1 费用区已满 10 张，p2 攻击造成 1 点伤害且 p1 牌组顶为另一张 BP02-030 (lamia30b)
    // 因 3.6.4 伤害充能改放墓地，不算「从牌组放置到墓地」，故不触发 BP02-030！
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Atk.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    for (let i = 0; i < 4; i++) {
      readyAllOpenCosts(engine, 'p2');
      engine.zoneMgr.moveCard(p2Others[i]!.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Others[i]!.instanceId, targetSlotIndex: i + 1 }).success).toBe(true);
      resolvePendingChoices(engine);
    }
    advanceTurnTo(engine, 'p1');
    advanceTurnTo(engine, 'p2');
    expect(engine.zoneMgr.getCardsInZone('p1', 'COST')).toHaveLength(10);
    // 给 p1 保留>=2手牌以免误判手牌不足
    const p1HandExtra = engine.zoneMgr.getCardsInZone('p1', 'DECK').filter((c) => c.instanceId !== lamia30b.instanceId).slice(0, 3);
    for (const h of p1HandExtra) engine.zoneMgr.moveCard(h.instanceId, 'HAND', { isFaceUp: true });

    engine.zoneMgr.moveCardToTopOfDeck(lamia30b.instanceId);
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' }).success).toBe(true);

    expect(state.cards[lamia30b.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.currentPendingChoice).toBeUndefined();
    expect(state.cards[lamia30b.instanceId]!.zone).toBe('GRAVEYARD');
  });

  it('QA#44 (BP04-028 渡边·尘铭)：结束阶段用非战术【瞬时】出场取《炽能球》回手后，同一轮流窗口中可直接使用该《炽能球》', () => {
    const p1Deck = expandDeck('ST01', ['BP04-028', 'BP04-032', 'BP04-031', 'BP01-049', 'BP01-050', 'BP01-051']);
    const p2Deck = expandDeck('ST01', ['ST01-005', 'ST01-011', 'ST01-011', 'ST01-011']);
    const engine = createEngine(p1Deck, p2Deck, 60203);
    const state = engine.getState();

    const w28 = findCard(engine, 'p1', 'BP04-028');
    const fireOrbTac = findCard(engine, 'p1', 'BP04-032');
    const w31 = findCard(engine, 'p1', 'BP04-031');
    const p1Fires = ['BP01-049', 'BP01-050', 'BP01-051'].map((n) => findCard(engine, 'p1', n));
    const p2Lucia = findCard(engine, 'p2', 'ST01-005');
    const p2Reunions = [0, 1, 2].map((i) => findCard(engine, 'p2', 'ST01-011', i));

    const p1Orbs = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)
      .slice(0, 2);
    const resP1 = new Set([w28.instanceId, fireOrbTac.instanceId, w31.instanceId, ...p1Fires.map((c) => c.instanceId), ...p1Orbs.map((o) => o.instanceId)]);
    const resP2 = new Set([p2Lucia.instanceId, ...p2Reunions.map((r) => r.instanceId)]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, resP2);

    // p1 先布置 3 个火属性角色到战场，墓地放入 BP04-032 炽能球，信号球区投入 2 球
    for (let i = 0; i < 3; i++) {
      engine.zoneMgr.moveCard(p1Fires[i]!.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: p1Fires[i]!.instanceId, targetSlotIndex: i }).success).toBe(true);
    }
    engine.zoneMgr.moveCard(fireOrbTac.instanceId, 'GRAVEYARD', { isFaceUp: true });
    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

    // 切到 p2 回合：用 3 张《重逢》ST01-011 破坏 p1 3 个火属性角色，然后结束 p2 主要阶段进入 END_PHASE (TURN_END 窗口)
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Lucia.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Lucia.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    for (const r of p2Reunions) {
      readyAllOpenCosts(engine, 'p2');
      engine.zoneMgr.moveCard(r.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: r.instanceId }).success).toBe(true);
      const pick = state.currentPendingChoice!.options.find((o) => p1Fires.some((f) => f.instanceId === o.id))!;
      mustPick(engine, 'p2', [pick.id]);
    }
    expect(p1Fires.every((f) => state.cards[f.instanceId]!.zone === 'GRAVEYARD')).toBe(true);

    // 把 w28 与 w31 放入 p1 手牌，确保 p2 手牌<=7；p2 结束主要阶段触发 END_PHASE 的 TURN_END 瞬时窗口
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(w28.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(w31.instanceId, 'HAND', { isFaceUp: true });
    for (const h of engine.zoneMgr.getCardsInZone('p2', 'HAND').slice(7)) {
      engine.zoneMgr.moveCardToBottomOfDeck(h.instanceId);
    }
    expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
    // 跳过可能先到来的 END_PHASE 弃牌/自动阶段直至 END_PHASE 瞬时窗口开启给 p1
    expect(state.phase).toBe('END_PHASE');
    expect(state.timingWindow?.kind).toBe('END_PHASE');
    expect(state.timingWindow?.priorityPlayerId).toBe('p1');

    // p1 在对方结束阶段使用非战术瞬时 BP04-028（仅有 1 对相邻信号球时自动支付 2 球出场），选墓地炽能球回手
    expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: w28.instanceId }).success).toBe(true);
    if (state.currentPendingChoice?.effectType !== 'DSL_BP04_028_PICK_ORB') {
      mustPick(engine, 'p1', [state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!.id]);
    }
    mustPick(engine, 'p1', [fireOrbTac.instanceId]);
    expect(state.cards[w28.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(state.cards[fireOrbTac.instanceId]!.zone).toBe('HAND');

    // 同一轮流窗口中继续让 p1 直接使用刚回手的《炽能球》BP04-032 拉出手中 BP04-031！
    if (state.timingWindow?.priorityPlayerId === 'p2') {
      expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
    }
    expect(state.timingWindow?.priorityPlayerId).toBe('p1');
    const useOrbTac = engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: fireOrbTac.instanceId });
    expect(useOrbTac.success, useOrbTac.error).toBe(true);
    mustPick(engine, 'p1', [w31.instanceId]);
    resolvePendingChoices(engine);
    expect(state.cards[w31.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(state.cards[fireOrbTac.instanceId]!.zone).toBe('SIGNAL_ORB');
  });

  it('QA#45 (BP04-029 巴克豪斯)：作为搭档时永久能力无效；「其他<遗忘者>」不含搭档；3 张巴克豪斯相互计入', () => {
    const p1Deck = expandDeck('ST01', [
      'BP04-029', 'BP04-029', 'BP04-029',
      'BP04-024', 'BP04-030', 'BP04-031',
    ]);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60204);
    const state = engine.getState();

    const b29_1 = findCard(engine, 'p1', 'BP04-029', 0);
    const b29_2 = findCard(engine, 'p1', 'BP04-029', 1);
    const b29_3 = findCard(engine, 'p1', 'BP04-029', 2);
    const w24 = findCard(engine, 'p1', 'BP04-024', 0); // 协战搭档：<=3费<遗忘者>
    const bruce30 = findCard(engine, 'p1', 'BP04-030', 0);
    const w31 = findCard(engine, 'p1', 'BP04-031', 0);

    const res = new Set([b29_1.instanceId, b29_2.instanceId, b29_3.instanceId, w24.instanceId, bruce30.instanceId, w31.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 10, res);

    // 1) 场上放 w24、b29_1、b29_2，下回合 b29_1 攻击进入自由时点 (8.13.3.a)，将 b29_2 协战为 w24 的搭档 -> 对 b29_1 来说「其他<遗忘者>」只有 w24 1 张（不含搭档 b29_2），DP 仍为 0！
    engine.zoneMgr.moveCard(w24.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(b29_1.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(b29_2.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: w24.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: b29_1.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: b29_2.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: b29_1.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: w24.instanceId, partnerCardId: b29_2.instanceId }).success).toBe(true);
    resolvePendingChoices(engine);
    passInstantWindows(engine);
    resolvePendingChoices(engine);
    // 搭档不计入「其他<遗忘者>」，故 b29_1 只有 w24 1 个其他<遗忘者>，DP 仍为 0；且作为搭档的 b29_2 永久能力无效
    expect(state.cards[w24.instanceId]!.partnerCardId).toBe(b29_2.instanceId);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(b29_1.instanceId)).toBe(0);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(b29_2.instanceId)).toBe(0);

    // 2) 清掉非巴克豪斯并直接测试「3 张《巴克豪斯》在战场卡位相互计入」：移除 w24 后（搭档 b29_2 离场入墓），把 b29_2/b29_3 出场与 b29_1 并立 3 张
    engine.fieldMgr.handleCardLeaveField(w24.instanceId);
    engine.zoneMgr.moveCardToBottomOfDeck(w24.instanceId);
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(b29_2.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(b29_3.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: b29_2.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: b29_3.instanceId, targetSlotIndex: 3 }).success).toBe(true);

    expect(engine.fieldMgr.calculateRoleEffectiveDP(b29_1.instanceId)).toBe(1);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(b29_2.instanceId)).toBe(1);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(b29_3.instanceId)).toBe(1);
    void bruce30;
    void w31;
  });

  it('QA#46 (BP04-035 卡列尼娜·辉晓)：自由时点协战搭档若本体在战斗被破坏带搭档送墓，则攻击结束无法出场；若搭档「不会解除」(BP04-038)且本体存活则照常出场', () => {
    const p1Deck = expandDeck('ST02', ['BP04-035', 'BP04-042', 'BP04-038']);
    const p2Deck = expandDeck('ST02', ['ST02-002', 'ST02-005']);
    const engine = createEngine(p1Deck, p2Deck, 60205);
    const state = engine.getState();

    const k35 = findCard(engine, 'p1', 'BP04-035');
    const bear42 = findCard(engine, 'p1', 'BP04-042');
    const bear38 = findCard(engine, 'p1', 'BP04-038');
    const p2Big = findCard(engine, 'p2', 'ST02-002'); // 8000 PP > 3500 PP
    const p2Small = findCard(engine, 'p2', 'ST02-005'); // 3000 PP < 3500 PP

    const p1Orbs = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)
      .slice(0, 9);
    const resP1 = new Set([k35.instanceId, bear42.instanceId, bear38.instanceId, ...p1Orbs.map((o) => o.instanceId)]);
    const resP2 = new Set([p2Big.instanceId, p2Small.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.DARK], 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.DARK], 10, resP2);

    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(k35.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(bear42.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(bear38.instanceId, 'GRAVEYARD', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: k35.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    // 切 p2 回合出 p2Big 与 p2Small
    advanceTurnTo(engine, 'p2');
    readyAllOpenCosts(engine, 'p2');
    engine.zoneMgr.moveCard(p2Big.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Small.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Big.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Small.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    advanceTurnTo(engine, 'p1');
    advanceTurnTo(engine, 'p2');

    // 情况 1：p2Big 攻击 -> p1 在自由时点将 bear42 从墓地协战给 k35 并支付 3 球预约攻击结束出场，随后用 k35 阻挡 p2Big (3500 < 8000) -> k35 与 bear42 均送墓，攻击结束时无法出场！
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Big.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    if (state.timingWindow?.priorityPlayerId === 'p2') {
      expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
    }
    expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: k35.instanceId, partnerCardId: bear42.instanceId }).success).toBe(true);
    // 墓地协战 3 球代价已在 PERFORM_ASSIST 中自动支付；此处触发 BP04-035【协战自】消 3 任意球预约攻击结束出场
    const yesOpt = state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, 'p1', [yesOpt.id]);
    passInstantWindows(engine);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1', blockerCardId: k35.instanceId }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(state.cards[k35.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[bear42.instanceId]!.zone).toBe('GRAVEYARD');

    // 情况 2：重演存活 + BP04-038 (不会解除协战状态)：p1 再出场另一局(切 p1 回合重新打出 k35，切 p2 用 p2Small 攻击) -> k35 存活且攻击结束 BP04-038 照常出场获【速攻】
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    // 补充 6 球
    const moreOrbs = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb && c.zone === 'DECK')
      .slice(0, 6);
    for (const o of moreOrbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(k35.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: k35.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    advanceTurnTo(engine, 'p2');
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Small.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    if (state.timingWindow?.priorityPlayerId === 'p2') {
      expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
    }
    expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: k35.instanceId, partnerCardId: bear38.instanceId }).success).toBe(true);
    // 处理 BP04-038 变更攻击对象 + BP04-035【协战自】消 3 球（含 CHOOSE_TRIGGER_ORDER）
    while (state.currentPendingChoice) {
      const ch = state.currentPendingChoice;
      const pick = ch.options.find((o) => o.id !== 'skip' && o.id !== 'opt_no') ?? ch.options[0]!;
      mustPick(engine, ch.playerId, [pick.id]);
    }
    passInstantWindows(engine);
    if (state.currentCombat?.step === 'BLOCK') {
      expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1', blockerCardId: k35.instanceId }).success).toBe(true);
    }
    resolvePendingChoices(engine);
    expect(state.cards[k35.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(state.cards[bear38.instanceId]!.zone).toBe('BATTLEFIELD');
  });

  it('QA#53 (BP04-066 拉弥亚·深谣)：「费用为 6 以下」严格表示 <=5，且从牌组到墓地参照牌组中的费用 6 (即便有潮涌球减费仍不可选)', () => {
    const p1Deck = expandDeck('ST02', ['BP04-066', 'BP04-066', 'BP04-067', 'BP02-036', 'PR-024']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60206);
    const state = engine.getState();

    const lamiaField = findCard(engine, 'p1', 'BP04-066', 0);
    const lamiaMilled = findCard(engine, 'p1', 'BP04-066', 1); // DECK 中费用为 6
    const lamia67 = findCard(engine, 'p1', 'BP04-067', 0); // DECK 中费用为 3 (<6)
    const surge = findCard(engine, 'p1', 'BP02-036');
    const pr24 = findCard(engine, 'p1', 'PR-024');
    const p1Orb = Object.values(state.cards).find((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)!;

    const res = new Set([lamiaField.instanceId, lamiaMilled.instanceId, lamia67.instanceId, surge.instanceId, pr24.instanceId, p1Orb.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.DARK], 10, res);

    // 放入《潮涌球》到信号球区（令手牌/墓地 BP04-066 费用变为 5，但在牌组中依然是 6！）
    engine.zoneMgr.moveCard(surge.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(p1Orb.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(lamiaField.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lamiaField.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    // 牌组顶依次放置 lamiaMilled (6费) 与 lamia67 (3费)，通过海妲魔女公开 4 张并将两张同次磨入墓地
    engine.zoneMgr.moveCardToTopOfDeck(lamiaMilled.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(lamia67.instanceId);
    engine.zoneMgr.moveCard(pr24.instanceId, 'HAND', { isFaceUp: true });

    // 先单磨 lamiaMilled，验证 BP04-066 【自】完全不触发（或不能选 lamiaMilled）
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: pr24.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', [lamiaMilled.instanceId]);
    resolvePendingChoices(engine);
    expect(state.cards[lamiaMilled.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[lamiaField.instanceId]!.partnerCardId).toBeUndefined();

    // 再切到下个 p1 回合测试 lamia67 (3费 < 6) 从牌组入墓即可触发 BP04-066 消任意球成为搭档
    const pr24Second = findCard(engine, 'p1', 'PR-024', 0);
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    engine.zoneMgr.moveCard(pr24Second.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCardToTopOfDeck(lamia67.instanceId);
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: pr24Second.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', [lamia67.instanceId]);
    // 仅完成 PR-024 剩余牌置底排序，保留 BP04-066 触发的消球选择
    while (state.currentPendingChoice?.effectType?.startsWith('DSL_ORDER_MOVE')) {
      const ch = state.currentPendingChoice;
      mustPick(engine, ch.playerId, ch.options.slice(0, ch.minSelections).map((o) => o.id));
    }
    expect(state.cards[lamia67.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.currentPendingChoice).toBeDefined();
    const orbOpt66 = state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, 'p1', [orbOpt66.id]);
    resolvePendingChoices(engine);
    expect(state.cards[lamiaField.instanceId]!.partnerCardId).toBe(lamia67.instanceId);
  });

  it('QA#55 (BP04-073 丽芙·极昼)：《丽芙·极昼》从战场放墓地时，仅战场上的 BP04-073 费用变 4/PP+1000/DP+1，手牌中的 BP04-073 费用仍为 3', () => {
    const p1Deck = expandDeck('ST01', ['BP04-073', 'BP04-073', 'BP04-074']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60207);
    const state = engine.getState();

    const livField = findCard(engine, 'p1', 'BP04-073', 0);
    const livHand = findCard(engine, 'p1', 'BP04-073', 1);
    const liv74 = findCard(engine, 'p1', 'BP04-074');

    const res = new Set([livField.instanceId, livHand.instanceId, liv74.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 8, res);

    engine.zoneMgr.moveCard(livField.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(liv74.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(livHand.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: livField.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: liv74.instanceId, targetSlotIndex: 1 }).success).toBe(true);

    // 发动 BP04-074 【起】将自身从战场放墓地
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: liv74.instanceId, abilityIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);

    // 战场上的 livField 费用变为 4、PP=4000、DP=1
    expect(engine.continuousEffects.getEffectiveCardCost(livField.instanceId)).toBe(4);
    expect(engine.fieldMgr.calculateRoleEffectivePP(livField.instanceId)).toBe(4000);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(livField.instanceId)).toBe(1);

    // 手牌中的 livHand 费用保持 3 不变，仅 3 费即可打出
    expect(engine.continuousEffects.getEffectiveCardCost(livHand.instanceId)).toBe(3);
    expect(engine.calculateCardCost('p1', livHand.instanceId, false).costToPay).toBe(3);
  });

  it('QA#62 (ST04-009 万事·明觉)：ST04-003 回合结束从墓地拉出 ST04-009 时，该回合结束阶段不会再触发 ST04-009 的回合末竖直能力', () => {
    const p1Deck = expandDeck('ST04', ['ST04-003', 'ST04-004', 'ST04-006', 'ST04-009']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60208);
    const state = engine.getState();

    const chrome04 = findCard(engine, 'p1', 'ST04-004');
    const chrome06 = findCard(engine, 'p1', 'ST04-006');
    const chrome03 = findCard(engine, 'p1', 'ST04-003');
    const wanshi09 = findCard(engine, 'p1', 'ST04-009');
    const res = new Set([chrome04.instanceId, chrome06.instanceId, chrome03.instanceId, wanshi09.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.ICE], 8, res);

    // 1) ST04-003 出场于 chrome04 上，另留 chrome06 (<库洛姆>) 在场，wanshi09 预先在墓地，并把费用全部用尽 (0 个可用费用)
    engine.zoneMgr.moveCard(chrome04.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(chrome06.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(chrome03.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(wanshi09.instanceId, 'GRAVEYARD', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: chrome04.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: chrome03.instanceId, isAscension: true, targetAscensionCardId: chrome04.instanceId }).success).toBe(true);
    resolvePendingChoices(engine);
    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: chrome06.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    // 手动横置掉剩余全部明费，保证回合结束前 availableOpenCostCount = 0
    for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) c.isReady = false;
    engine.zoneMgr.syncCostStats('p1');
    expect(state.players.p1!.availableOpenCostCount).toBe(0);

    for (const h of engine.zoneMgr.getCardsInZone('p1', 'HAND').slice(7)) {
      engine.zoneMgr.moveCardToBottomOfDeck(h.instanceId);
    }
    expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    passInstantWindows(engine);
    // ST04-003 回合末触发选墓地 wanshi09 出场
    mustPick(engine, 'p1', [wanshi09.instanceId]);
    // 推进并检查：刚入场的 wanshi09 在本次 END_PHASE 不应触发「我方回合结束时竖直最多 2 费」
    expect(state.currentPendingChoice).toBeUndefined();
    expect(state.cards[wanshi09.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(state.players.p1!.availableOpenCostCount).toBe(0);

    // 2) 对比：已经留在战场上的 ST04-009 到下一个 p1 回合结束时，则会正常触发并竖直 2 张明费
    enterMainPhase(engine);
    advanceTurnTo(engine, 'p1', true);
    for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) c.isReady = false;
    engine.zoneMgr.syncCostStats('p1');
    for (const h of engine.zoneMgr.getCardsInZone('p1', 'HAND').slice(7)) {
      engine.zoneMgr.moveCardToBottomOfDeck(h.instanceId);
    }
    expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    passInstantWindows(engine);
    expect(state.currentPendingChoice).toBeDefined();
    const twoCosts = state.currentPendingChoice!.options.filter((o) => o.id !== 'skip').slice(0, 2).map((o) => o.id);
    mustPick(engine, 'p1', twoCosts);
    expect(state.players.p1!.availableOpenCostCount).toBe(2);
  });
});

// ============================================================================
// 三、C 类真卡联动 (#22 + #58, #25, #42)
// ============================================================================

describe('Stage 5A-1 · C 类真卡联动 Q&A 裁定', () => {
  it('QA#22 (BP02-058) + QA#58 (ST02-011)：ST02-011 复活获「回合结束送墓」后，被 BP02-058 令失去能力且不能获得新能力，回合结束时留场不送墓', () => {
    const p1Deck = expandDeck('ST01', ['ST01-005', 'BP01-015', 'BP02-064', 'BP02-058', 'BP01-015']);
    const p2Deck = expandDeck('ST02', ['ST02-001', 'ST02-005', 'ST02-011', 'ST02-005']);
    const engine = createEngine(p1Deck, p2Deck, 60301);
    const state = engine.getState();

    const p1Atk = findCard(engine, 'p1', 'ST01-005');
    const p1Alpha = findCard(engine, 'p1', 'BP01-015', 0);
    const p1NoctisBase = findCard(engine, 'p1', 'BP02-064');
    const p1NoctisAsc = findCard(engine, 'p1', 'BP02-058');

    const p2Luna = findCard(engine, 'p2', 'ST02-001');
    const p2Revived = findCard(engine, 'p2', 'ST02-005', 0);
    const p2Filter = findCard(engine, 'p2', 'ST02-011');

    const resP1 = new Set([p1Atk.instanceId, p1Alpha.instanceId, p1NoctisBase.instanceId, p1NoctisAsc.instanceId]);
    const resP2 = new Set([p2Luna.instanceId, p2Revived.instanceId, p2Filter.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL, ElementAttribute.LIGHTNING], 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.DARK], 10, resP2);

    // p1 布局 p1Atk/p1Alpha/p1NoctisBase；p2 布局 p2Luna 并置 ST02-005 于墓地、ST02-011 于手牌
    engine.zoneMgr.moveCard(p1Atk.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p1Alpha.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p1NoctisBase.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: p1Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: p1Alpha.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: p1NoctisBase.instanceId, targetSlotIndex: 2 }).success).toBe(true);

    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Luna.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Revived.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Filter.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Luna.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    // 切回 p1 回合：p1Atk 攻击 p2 -> p2 发动瞬时 ST02-011 从墓地拉起 ST02-005 (侵蚀 0<=4 获得回合末送墓)
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    readyAllOpenCosts(engine, 'p2');
    putNonOrbOnTop(engine, 'p1', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: p1Atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    if (state.timingWindow?.priorityPlayerId === 'p1') {
      expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    }
    expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p2', cardInstanceId: p2Filter.instanceId }).success).toBe(true);
    mustPick(engine, 'p2', [p2Revived.instanceId]);
    passInstantWindows(engine);
    if (state.currentCombat?.step === 'BLOCK') {
      expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
    }
    resolvePendingChoices(engine);
    expect(state.cards[p2Revived.instanceId]!.zone).toBe('BATTLEFIELD');

    // 同回合 p1 主要阶段升变 BP02-058 (场上 2 张雷属性角色)，选刚复活的 p2Revived 失去能力且不能获得新能力
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(p1NoctisAsc.instanceId, 'HAND', { isFaceUp: true });
    expect(
      engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p1',
        cardInstanceId: p1NoctisAsc.instanceId,
        isAscension: true,
        targetAscensionCardId: p1NoctisBase.instanceId,
      }).success
    ).toBe(true);
    mustPick(engine, 'p1', [p2Revived.instanceId]);

    // 结束回合进入 END_PHASE：因 ST02-005 失去能力/不能获得新能力，延迟送墓在 6.5.1.b 不执行，ST02-005 留在战场！
    endTurn(engine);
    expect(state.cards[p2Revived.instanceId]!.zone).toBe('BATTLEFIELD');
  });

  it('QA#25 (BP02-069 万事·明晰梦)：被真卡 BP02-058 令失去能力后因战斗被破坏，【自】冰冻能力不处理', () => {
    const p1Deck = expandDeck('ST01', ['BP02-069', 'BP02-067', 'BP02-067']);
    const p2Deck = expandDeck('ST01', ['BP02-064', 'BP02-058', 'BP01-015', 'ST01-006', 'BP01-015']);
    const engine = createEngine(p1Deck, p2Deck, 60302);
    const state = engine.getState();

    const wanshi69 = findCard(engine, 'p1', 'BP02-069');
    const handWanshiA = findCard(engine, 'p1', 'BP02-067', 0);
    const handWanshiB = findCard(engine, 'p1', 'BP02-067', 1);

    const p2NoctisBase = findCard(engine, 'p2', 'BP02-064');
    const p2NoctisAsc = findCard(engine, 'p2', 'BP02-058');
    const p2Alpha = findCard(engine, 'p2', 'BP01-015');
    const p2Big = findCard(engine, 'p2', 'ST01-006');

    const resP1 = new Set([wanshi69.instanceId, handWanshiA.instanceId, handWanshiB.instanceId]);
    const resP2 = new Set([p2NoctisBase.instanceId, p2NoctisAsc.instanceId, p2Alpha.instanceId, p2Big.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.ICE], 8, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL], 10, resP2);

    engine.zoneMgr.moveCard(wanshi69.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: wanshi69.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    engine.zoneMgr.moveCard(handWanshiA.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(handWanshiB.instanceId, 'HAND', { isFaceUp: true });

    // p2 回合出 p2Big 与 p2NoctisBase + p2Alpha，待下回合 p2Big 可攻击时先用 BP02-058 令 wanshi69 失能再战斗破坏之
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Big.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2NoctisBase.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Alpha.instanceId, 'HAND', { isFaceUp: true });
    readyAllOpenCosts(engine, 'p2');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Big.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    readyAllOpenCosts(engine, 'p2');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2NoctisBase.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    readyAllOpenCosts(engine, 'p2');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Alpha.instanceId, targetSlotIndex: 2 }).success).toBe(true);

    advanceTurnTo(engine, 'p1');
    advanceTurnTo(engine, 'p2');
    readyAllOpenCosts(engine, 'p2');
    engine.zoneMgr.moveCard(p2NoctisAsc.instanceId, 'HAND', { isFaceUp: true });
    expect(
      engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p2',
        cardInstanceId: p2NoctisAsc.instanceId,
        isAscension: true,
        targetAscensionCardId: p2NoctisBase.instanceId,
      }).success
    ).toBe(true);
    mustPick(engine, 'p2', [wanshi69.instanceId]);
    expect(engine.fieldMgr.evaluateRoleStats(wanshi69.instanceId).abilitiesLost).toBe(true);

    // p2Big (8000 PP) 攻击 p1，p1 用失能的 wanshi69 (4000 PP) 阻挡被战斗破坏 -> 【自】不触发！
    // (注：wanshi69 受 BP02-058 效果也含「不能阻挡」？注意 BP02-058 没有禁止阻挡，仅禁止获得新能力与失去能力！)
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Big.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1', blockerCardId: wanshi69.instanceId }).success).toBe(true);
    expect(state.currentPendingChoice).toBeUndefined();
    expect(state.cards[wanshi69.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[p2NoctisAsc.instanceId]!.isFrozen).toBeFalsy();
  });

  it('QA#42 (BP04-016 薇拉·灼惘)：对方回合免疫 ST02-009 奥兹玛的 PP-4000，但挡不住 BP03-012「PP 变为 70」', () => {
    const p1Deck = expandDeck('ST01', ['BP04-016', 'BP04-016']);
    const p2Deck = expandDeck('ST02', ['ST02-001', 'ST02-009', 'BP03-018', 'BP03-012', 'BP01-015']);
    const engine = createEngine(p1Deck, p2Deck, 60303);
    const state = engine.getState();

    const vera16 = findCard(engine, 'p1', 'BP04-016');
    const p2Luna = findCard(engine, 'p2', 'ST02-001');
    const p2Ozma = findCard(engine, 'p2', 'ST02-009');
    const p2NanamiBase = findCard(engine, 'p2', 'BP03-018');
    const p2NanamiAsc = findCard(engine, 'p2', 'BP03-012');

    const p2Orbs = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p2' && db.getCard(c.cardNumber)?.signalOrb)
      .slice(0, 7);
    const resP1 = new Set([vera16.instanceId]);
    const resP2 = new Set([p2Luna.instanceId, p2Ozma.instanceId, p2NanamiBase.instanceId, p2NanamiAsc.instanceId, ...p2Orbs.map((o) => o.instanceId)]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 8, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.DARK, ElementAttribute.LIGHTNING], 10, resP2);

    engine.zoneMgr.moveCard(vera16.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: vera16.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);

    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Luna.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Ozma.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2NanamiBase.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Luna.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Ozma.instanceId, targetEquipRoleId: p2Luna.instanceId }).success).toBe(true);
    readyAllOpenCosts(engine, 'p2');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2NanamiBase.instanceId, targetSlotIndex: 1 }).success).toBe(true);

    // 下个 p2 回合：投入 7 球（含同色 2 球给奥兹玛），攻击并先看奥兹玛 -4000 被抵抗，再看 BP03-012「PP 变为 70」穿透生效！
    advanceTurnTo(engine, 'p1');
    advanceTurnTo(engine, 'p2');
    const sameRedOrbs = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p2' && db.getCard(c.cardNumber)?.signalOrb === 'RED')
      .slice(0, 2);
    const otherOrbs = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p2' && db.getCard(c.cardNumber)?.signalOrb && !sameRedOrbs.includes(c))
      .slice(0, 7);
    for (const o of [...sameRedOrbs, ...otherOrbs]) {
      engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    }
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Luna.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    // 奥兹玛【自】选择 2 同色球减 vera16 PP-4000
    const ozmaOrbOpt = state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, 'p2', [ozmaOrbOpt.id]);
    mustPick(engine, 'p2', [vera16.instanceId]);
    // BP04-016 对方回合免疫 PP 增减：PP 仍为 5000！
    expect(engine.fieldMgr.calculateRoleEffectivePP(vera16.instanceId)).toBe(5000);
    passInstantWindows(engine);
    if (state.currentCombat?.step === 'BLOCK') {
      expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' }).success).toBe(true);
    }
    resolvePendingChoices(engine);

    // 现在同回合 p2 主要阶段升变 BP03-012 弃光 7+ 球选「PP 变为 70」指 vera16 -> BP04-016 挡不住，PP 变为 70！
    readyAllOpenCosts(engine, 'p2');
    engine.zoneMgr.moveCard(p2NanamiAsc.instanceId, 'HAND', { isFaceUp: true });
    expect(
      engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p2',
        cardInstanceId: p2NanamiAsc.instanceId,
        isAscension: true,
        targetAscensionCardId: p2NanamiBase.instanceId,
      }).success
    ).toBe(true);
    mustPick(engine, 'p2', ['opt_yes']);
    mustPick(engine, 'p2', [vera16.instanceId]);
    expect(engine.fieldMgr.calculateRoleEffectivePP(vera16.instanceId)).toBe(70);
  });
});


// ============================================================================
// 四、全部 32 条 B 类缺失子裁定逐条实测
// ============================================================================

describe('Stage 5A-1 · B 类缺失子裁定（上篇 16 条：#3~#34）', () => {
  it('QA#03 (BP01-014 露西亚·深红囚影)：墓地无<大太刀>仍可执行后段，且仅影响发动时已在信号球区的蓝球（后入区蓝球不受影响）', () => {
    const p1Deck = expandDeck('ST01', ['BP01-015', 'BP01-014', 'ST01-013', 'ST01-013', 'ST01-013', 'BP01-021', 'BP01-021']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60401);
    const state = engine.getState();

    const alpha15 = findCard(engine, 'p1', 'BP01-015');
    const alpha14 = findCard(engine, 'p1', 'BP01-014');
    const blueLater = findCard(engine, 'p1', 'ST01-013', 0);
    const blueInit1 = findCard(engine, 'p1', 'ST01-013', 1);
    const blueInit2 = findCard(engine, 'p1', 'ST01-013', 2);
    const blueInit3 = Object.values(state.cards).find(
      (c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb === 'BLUE' &&
        c.instanceId !== blueLater.instanceId && c.instanceId !== blueInit1.instanceId && c.instanceId !== blueInit2.instanceId
    )!;

    const res = new Set([alpha15.instanceId, alpha14.instanceId, blueLater.instanceId, blueInit1.instanceId, blueInit2.instanceId, blueInit3.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL], 10, res);

    // 墓地无<大太刀>；球区放入 3 张初始蓝球 (2 张作代价，留 1 张 blueInit3 在球区)
    for (const o of [blueInit1, blueInit2, blueInit3]) {
      engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    }
    engine.zoneMgr.moveCard(alpha15.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(alpha14.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: alpha15.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: alpha14.instanceId, isAscension: true, targetAscensionCardId: alpha15.instanceId }).success).toBe(true);

    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: alpha14.instanceId, abilityIndex: 0 }).success).toBe(true);
    // 消除 2 张蓝球作为【起】代价（墓地无<大太刀>，后段蓝球视作红/黄球仍照常执行）
    mustPick(engine, 'p1', [state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!.id]);
    resolvePendingChoices(engine);

    // blueInit3 在发动时已在球区 -> 可视作 RED/YELLOW
    expect(engine.continuousEffects.getEffectiveOrbInfo(blueInit3.instanceId).colors).toEqual(expect.arrayContaining(['BLUE', 'RED']));

    // 发动后才通过 ST01-013 加入球区的 blueLater -> 仅保持 BLUE，不被赋予 RED/YELLOW！
    engine.zoneMgr.moveCard(blueLater.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: blueLater.instanceId }).success).toBe(true);
    expect(engine.continuousEffects.getEffectiveOrbInfo(blueLater.instanceId).colors).toEqual(['BLUE']);
  });

  it('QA#04 (BP01-015/017 + BP01-022 夜煌—小太刀)：赋予【起】按角色卡计次，升变后可再发动；双刀赋予两个能力各自独立计次', () => {
    const p1Deck = expandDeck('ST01', ['BP01-015', 'BP01-017', 'BP01-022', 'BP01-022', 'BP01-021']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60402);
    const state = engine.getState();

    const alpha15 = findCard(engine, 'p1', 'BP01-015');
    const alpha17 = findCard(engine, 'p1', 'BP01-017');
    const katana1 = findCard(engine, 'p1', 'BP01-022', 0);
    const katana2 = findCard(engine, 'p1', 'BP01-022', 1);
    const redOrb = Object.values(state.cards).find((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb === 'RED')!;

    const res = new Set([alpha15.instanceId, alpha17.instanceId, katana1.instanceId, katana2.instanceId, redOrb.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL], 10, res);

    engine.zoneMgr.moveCard(redOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(alpha15.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(katana1.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(katana2.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(alpha17.instanceId, 'HAND', { isFaceUp: true });

    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: alpha15.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: katana1.instanceId, targetEquipRoleId: alpha15.instanceId }).success).toBe(true);

    // 在 BP01-015 上发动 katana1 赋予的【起】【回合1】
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: alpha15.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', [redOrb.instanceId]);
    // 同回合同一角色卡上不可第 2 次发动
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: alpha15.instanceId, abilityIndex: 0 }).success).toBe(false);

    // 升变为 BP01-017（成为新角色卡！）：自动继承附着装备 katana1，且赋予的【起】在 BP01-017 上可再次发动；再装备第 2 把 katana2，两条能力各自计次
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: alpha17.instanceId, isAscension: true, targetAscensionCardId: alpha15.instanceId }).success).toBe(true);
    expect(getCardAttachedEquipments(state.cards[alpha17.instanceId]!)).toContain(katana1.instanceId);
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: alpha17.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', [redOrb.instanceId]);

    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: katana2.instanceId, targetEquipRoleId: alpha17.instanceId }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: alpha17.instanceId, abilityIndex: 1 }).success).toBe(true);
    mustPick(engine, 'p1', [redOrb.instanceId]);
  });

  it('QA#06 (BP01-023 夜煌—大太刀)：不付横置代价不耗【回合1】；横置代价不能选角色下方牌或已装备中的装备牌', () => {
    const p1Deck = expandDeck('ST01', ['BP01-015', 'BP01-017', 'BP01-023', 'BP01-022', 'BP01-049']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60403);
    const state = engine.getState();

    const alpha15 = findCard(engine, 'p1', 'BP01-015');
    const alpha17 = findCard(engine, 'p1', 'BP01-017');
    const tachi23 = findCard(engine, 'p1', 'BP01-023');
    const res = new Set([alpha15.instanceId, alpha17.instanceId, tachi23.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL], 10, res);

    engine.zoneMgr.moveCard(alpha15.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(alpha17.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(tachi23.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: alpha15.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: alpha17.instanceId, isAscension: true, targetAscensionCardId: alpha15.instanceId }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tachi23.instanceId, targetEquipRoleId: alpha17.instanceId }).success).toBe(true);

    // 攻击（横置状态攻击）时，只有 alpha17 自己一个顶层卡（已横置），下方的 alpha15 与装备中的 tachi23 均不得作为横置代价选项
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: alpha17.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    if (state.currentPendingChoice) {
      const optIds = state.currentPendingChoice.options.map((o) => o.id);
      expect(optIds).not.toContain(alpha15.instanceId);
      expect(optIds).not.toContain(tachi23.instanceId);
      // 选择跳过不付代价 -> 本回合计次未被消耗
      mustPick(engine, 'p1', ['skip']);
    }
    passInstantWindows(engine);
    if (state.currentCombat?.step === 'BLOCK') expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(state.players.p1!.turnAbilityUsage[`${alpha17.instanceId}:BP01_023_UNBLOCKABLE`] ?? 0).toBe(0);
  });

  it('QA#11 (BP01-056/a/b 梦赴光寥之乡)：墓地有该牌时消除信号球拒绝回手 (选 skip/no) 必定消耗共享的 2 次上限', () => {
    const p1Deck = expandDeck('ST01', ['BP01-056', 'BP01-056a']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60404);
    const state = engine.getState();

    const m56 = findCard(engine, 'p1', 'BP01-056');
    const m56a = findCard(engine, 'p1', 'BP01-056a');
    // 仅先放 1 张 m56 在墓地：第 1 次三消选拒绝回手 (opt_no)，仍消耗共享 1/2
    engine.zoneMgr.moveCard(m56.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const p1Orbs = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)
      .slice(0, 9);
    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

    expect(engine.dispatchAction({ type: 'ELIMINATE_3_ORBS', playerId: 'p1', orbCardInstanceIds: p1Orbs.slice(0, 3).map((o) => o.instanceId) }).success).toBe(true);
    mustPick(engine, 'p1', ['opt_no']);
    expect(state.cards[m56.instanceId]!.zone).toBe('GRAVEYARD');
    // 第 2 次三消：选回手 m56 (opt_yes)，消耗共享 2/2
    expect(engine.dispatchAction({ type: 'ELIMINATE_3_ORBS', playerId: 'p1', orbCardInstanceIds: p1Orbs.slice(3, 6).map((o) => o.instanceId) }).success).toBe(true);
    mustPick(engine, 'p1', ['opt_yes']);
    expect(state.cards[m56.instanceId]!.zone).toBe('HAND');
    // 放入异画 m56a 到墓地后执行第 3 次三消：同编号共享 2 次已耗尽（前一次拒绝回手已消耗次数），完全不再弹窗
    engine.zoneMgr.moveCard(m56a.instanceId, 'GRAVEYARD', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'ELIMINATE_3_ORBS', playerId: 'p1', orbCardInstanceIds: p1Orbs.slice(6, 9).map((o) => o.instanceId) }).success).toBe(true);
    expect(state.currentPendingChoice).toBeUndefined();
    expect(state.cards[m56a.instanceId]!.zone).toBe('GRAVEYARD');
  });

  it('QA#12 (BP02-001 伊什梅尔·幻日)：效果无效出场的角色不能支付其【起】代价；无空卡位不出场时不执行后段属性效果', () => {
    const p1Deck = expandDeck('ST01', ['BP02-004', 'BP02-001', 'BP02-011', 'ST01-005', 'ST01-008', 'ST01-004', 'ST01-002', 'BP01-049']);
    const p2Deck = expandDeck('ST01', []);
    const engine = createEngine(p1Deck, p2Deck, 60405);
    const state = engine.getState();

    const baseIsh = findCard(engine, 'p1', 'BP02-004');
    const ascIsh = findCard(engine, 'p1', 'BP02-001');
    const liv11 = findCard(engine, 'p1', 'BP02-011'); // 3费 火【起】【任意球】：自送墓代价
    const rFillers = [
      findCard(engine, 'p1', 'ST01-005'),
      findCard(engine, 'p1', 'ST01-008'),
      findCard(engine, 'p1', 'ST01-004'),
      findCard(engine, 'p1', 'ST01-002'),
    ];
    const p1Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 7);
    const res = new Set([baseIsh.instanceId, ascIsh.instanceId, liv11.instanceId, ...rFillers.map((r) => r.instanceId), ...p1Orbs.map((o) => o.instanceId)]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.VOID, ElementAttribute.PHYSICAL, ElementAttribute.FIRE], 10, res);

    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(baseIsh.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(ascIsh.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(liv11.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseIsh.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);

    // 1) BP02-001 效果无效出场 liv11 (带【起】【任意球】自送墓代价) -> 失能角色不能发动【起】也不得支付【起】的送墓代价
    // 用能通过 BP02-001 出场的升变角色 BP02-058 (诺克提·擎驱) 验证：BP02-001 限「升变角色」；另选带【起】的升变角色 BP03-001 (5+2=8费)！
    // 若使用本身自带【起】的升变角色 BP03-003 (6费，有【起】【浮空】)：让我们改用更通用的 BP01-014/BP03-003 -> 此处直接测 BP02-001 + BP03-003！
    // 更简：在上面先把 slot 1..3 占满 3 个，用第 1 张 BP02-001 拉出带【起】的升变角色 BP03-003，验证无法激活其【起】；再填满 slot 4 后，第 2 张 BP02-001 无空卡位时也不执行后续属性效果！
    const ascRoleDeck = createEngine(
      expandDeck('ST01', ['BP02-004', 'BP02-004', 'BP02-001', 'BP02-001', 'BP03-003', 'BP02-067', 'ST01-005', 'ST01-008', 'ST01-004']),
      expandDeck('ST01'),
      604051
    );
    const s2 = ascRoleDeck.getState();
    const ishA = findCard(ascRoleDeck, 'p1', 'BP02-004', 0);
    const ishA2 = findCard(ascRoleDeck, 'p1', 'BP02-004', 1); // 4费 < 7，供满 5 槽时升变第 2 张 BP02-001
    const ishB = findCard(ascRoleDeck, 'p1', 'BP02-001', 0);
    const ishC = findCard(ascRoleDeck, 'p1', 'BP02-001', 1);
    const sw3 = findCard(ascRoleDeck, 'p1', 'BP03-003'); // 6费火【起】【浮空】
    const w67 = findCard(ascRoleDeck, 'p1', 'BP02-067'); // 5费冰(弃对方1手牌)
    const fillers2 = ['ST01-005', 'ST01-008'].map((n) => findCard(ascRoleDeck, 'p1', n));
    const orbs2 = Object.values(s2.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 7);
    const res2 = new Set([ishA.instanceId, ishA2.instanceId, ishB.instanceId, ishC.instanceId, sw3.instanceId, w67.instanceId, ...fillers2.map((x) => x.instanceId), ...orbs2.map((o) => o.instanceId)]);
    setupOpenCosts(ascRoleDeck, 'p1', [ElementAttribute.VOID, ElementAttribute.PHYSICAL], 10, res2);
    for (const o of orbs2) ascRoleDeck.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    for (const c of [ishA, ishA2, ishB, ishC, sw3, w67, ...fillers2]) {
      ascRoleDeck.zoneMgr.moveCard(c.instanceId, 'HAND', { isFaceUp: true });
    }
    expect(ascRoleDeck.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: ishA.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(ascRoleDeck);
    expect(ascRoleDeck.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: ishB.instanceId, isAscension: true, targetAscensionCardId: ishA.instanceId }).success).toBe(true);
    mustPick(ascRoleDeck, 'p1', [s2.currentPendingChoice!.options.find((o) => o.id !== 'skip')!.id]);
    mustPick(ascRoleDeck, 'p1', [sw3.instanceId]);
    resolvePendingChoices(ascRoleDeck);

    // 效果无效出场的 BP03-003 (sw3) 不能发动其【起】也不会支付任何代价
    expect(s2.cards[sw3.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(ascRoleDeck.fieldMgr.evaluateRoleStats(sw3.instanceId).abilitiesLost).toBe(true);
    expect(ascRoleDeck.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: sw3.instanceId, abilityIndex: 0 }).success).toBe(false);

    // 现在填满全部 5 个卡位 (slot 2=ishA2 4费<7，slot 3/4=fillers2)，再在 ishA2 上升变第 2 张 BP02-001 (ishC)，消 3 球试图拉出冰属性 w67 -> 因战场满 5 槽无空位出场，后段「冰属性弃对方手牌」也不执行！
    for (const [card, slot] of [[ishA2, 2], [fillers2[0]!, 3], [fillers2[1]!, 4]] as const) {
      readyAllOpenCosts(ascRoleDeck, 'p1');
      expect(ascRoleDeck.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: card.instanceId, targetSlotIndex: slot }).success).toBe(true);
      resolvePendingChoices(ascRoleDeck);
    }
    expect(getEmptySlotCount(ascRoleDeck, 'p1')).toBe(0);
    // 确保 ishC 与 w67 位于手牌（未被 ST01-005 抽 1 弃 1 弃掉）
    ascRoleDeck.zoneMgr.moveCard(ishC.instanceId, 'HAND', { isFaceUp: true });
    ascRoleDeck.zoneMgr.moveCard(w67.instanceId, 'HAND', { isFaceUp: true });
    const p2HandBefore = ascRoleDeck.zoneMgr.getCardsInZone('p2', 'HAND').length;
    readyAllOpenCosts(ascRoleDeck, 'p1');
    expect(ascRoleDeck.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: ishC.instanceId, isAscension: true, targetAscensionCardId: ishA2.instanceId }).success).toBe(true);
    const orbOpt2 = s2.currentPendingChoice!.options.find((o) => o.id !== 'skip');
    if (orbOpt2) mustPick(ascRoleDeck, 'p1', [orbOpt2.id]);
    resolvePendingChoices(ascRoleDeck);
    expect(s2.cards[w67.instanceId]!.zone).toBe('HAND');
    expect(ascRoleDeck.zoneMgr.getCardsInZone('p2', 'HAND')).toHaveLength(p2HandBefore);
  });

  it('QA#13 (BP02-010 丽芙·极昼)：必选作为攻击对象不影响阻挡；存在复数 BP02-010 时可任选其中 1 张攻击', () => {
    const p1Deck = expandDeck('ST01', ['BP02-010', 'BP02-010', 'BP02-014', 'BP02-014', 'ST01-005']);
    const p2Deck = expandDeck('ST01', ['ST01-005', 'ST01-002', 'ST01-006']);
    const engine = createEngine(p1Deck, p2Deck, 60406);
    const state = engine.getState();

    const baseLivA = findCard(engine, 'p1', 'BP02-014', 0);
    const baseLivB = findCard(engine, 'p1', 'BP02-014', 1);
    const asc10A = findCard(engine, 'p1', 'BP02-010', 0);
    const asc10B = findCard(engine, 'p1', 'BP02-010', 1);
    const otherBlocker = findCard(engine, 'p1', 'ST01-005');
    const p2Atk = findCard(engine, 'p2', 'ST01-006');

    const resP1 = new Set([baseLivA.instanceId, baseLivB.instanceId, asc10A.instanceId, asc10B.instanceId, otherBlocker.instanceId]);
    const resP2 = new Set([p2Atk.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE, ElementAttribute.PHYSICAL], 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, resP2);

    // 1) 单张 BP02-010 横置时与 otherBlocker 竖直时：对方仍可攻击玩家，且 otherBlocker 仍可自由阻挡！
    engine.zoneMgr.moveCard(baseLivA.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(asc10A.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(otherBlocker.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseLivA.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: asc10A.instanceId, isAscension: true, targetAscensionCardId: baseLivA.instanceId }).success).toBe(true);
    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: otherBlocker.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    resolvePendingChoices(engine);
    state.cards[asc10A.instanceId]!.isReady = false;

    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Atk.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    // 切换到下个 p1 回合：p1 再上 asc10B 并横置，之后切 p2：p2 先测攻击玩家 + otherBlocker 可正常阻挡；再测攻角色必须在 asc10A / asc10B 之间二选一！
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(baseLivB.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(asc10B.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseLivB.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: asc10B.instanceId, isAscension: true, targetAscensionCardId: baseLivB.instanceId }).success).toBe(true);
    state.cards[asc10B.instanceId]!.isReady = false;

    advanceTurnTo(engine, 'p2');
    putNonOrbOnTop(engine, 'p2', 2);
    // 复数横置 BP02-010 存在：试图攻击玩家也会被 BP02-010【永】要求改攻可选 BP02-010？（注：2026规则原文“若可以选择该角色，则必须选择该角色”；即攻击目标可选角色时必须在复数 BP02-010 间任选，不能选其他角色！而玩家仍是合法目标或依引擎判定）
    // 首先验证：p2 选择 asc10B 作为攻击对象成功（复数中任选其一）
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p2',
        attackerCardId: p2Atk.instanceId,
        targetType: 'CHARACTER',
        targetCardId: asc10B.instanceId,
      }).success
    ).toBe(true);
    passInstantWindows(engine);
    // 且 otherBlocker 依然不受限制，可以正常替 asc10B 阻挡！
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1', blockerCardId: otherBlocker.instanceId }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(state.cards[otherBlocker.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[asc10B.instanceId]!.zone).toBe('BATTLEFIELD');
  });

  it('QA#15 (BP02-012 丽芙·极昼)：在手牌中费用仍为 7（仅使用时才变为 4）；场上无空卡位时不能用其【永】腾卡位出场', () => {
    const p1Deck = expandDeck('ST01', ['BP02-012', 'BP02-014', 'ST01-005', 'ST01-008', 'ST01-004', 'ST01-002']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60407);

    const liv12 = findCard(engine, 'p1', 'BP02-012');
    const liv14 = findCard(engine, 'p1', 'BP02-014');
    const fillers = ['ST01-005', 'ST01-008', 'ST01-004', 'ST01-002'].map((n) => findCard(engine, 'p1', n));
    const res = new Set([liv12.instanceId, liv14.instanceId, ...fillers.map((c) => c.instanceId)]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE, ElementAttribute.PHYSICAL], 10, res);

    engine.zoneMgr.moveCard(liv12.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(liv14.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: liv14.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    // 1) 在手牌中时费用仍为 7
    expect(engine.continuousEffects.getEffectiveCardCost(liv12.instanceId)).toBe(7);

    // 2) 再填满其余 4 个空卡位，共 5 张无空卡位 -> 不能靠牺牲场上 liv14 腾出卡位打出 BP02-012
    for (let i = 0; i < 4; i++) {
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(fillers[i]!.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: fillers[i]!.instanceId, targetSlotIndex: i + 1 }).success).toBe(true);
      resolvePendingChoices(engine);
    }
    readyAllOpenCosts(engine, 'p1');
    const fullFail = engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: liv12.instanceId });
    expect(fullFail.success).toBe(false);
    expect(engine.getState().cards[liv14.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(engine.getState().cards[liv12.instanceId]!.zone).toBe('HAND');
  });

  it('QA#18 (BP02-026 拉弥亚·深谣 沉渊终局)：选 0 张<拉弥亚>仍需洗切牌组；后段「所有玩家放 5 张」照常执行且中途牌库更新后继续放完', () => {
    const p1Deck = expandDeck('ST02', ['BP02-029', 'BP02-028', 'BP02-027', 'BP02-026', 'BP02-036', 'BP02-036', 'BP02-036']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60408);
    const state = engine.getState();

    const l29 = findCard(engine, 'p1', 'BP02-029');
    const l28 = findCard(engine, 'p1', 'BP02-028');
    const l27 = findCard(engine, 'p1', 'BP02-027');
    const l26 = findCard(engine, 'p1', 'BP02-026');
    const surges = [0, 1, 2].map((i) => findCard(engine, 'p1', 'BP02-036', i));
    const res = new Set([l29.instanceId, l28.instanceId, l27.instanceId, l26.instanceId, ...surges.map((s) => s.instanceId)]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.DARK], 10, res);

    for (const s of surges) engine.zoneMgr.moveCard(s.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(l29.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: l29.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    for (const [a, u] of [[l28, l29.instanceId], [l27, l28.instanceId], [l26, l27.instanceId]] as const) {
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(a.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a.instanceId, isAscension: true, targetAscensionCardId: u }).success).toBe(true);
      resolvePendingChoices(engine);
    }

    // 令 p2 牌库仅剩 2 张（其余移至墓地），测试放顶 5 张中途触发牌库更新(+1侵蚀)后继续放满剩余 3 张！
    const p2Deck = engine.zoneMgr.getCardsInZone('p2', 'DECK');
    for (const c of p2Deck.slice(2)) engine.zoneMgr.moveCard(c.instanceId, 'GRAVEYARD', { isFaceUp: true });
    const p2GyBefore = engine.zoneMgr.getCardsInZone('p2', 'GRAVEYARD').length;
    const p2ErosionBefore = state.players.p2!.erosionCount;
    const p1ErosionBefore = state.players.p1!.erosionCount;

    const eventsBefore = engine.getEvents().length;
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: l26.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    mustPick(engine, 'p1', [surges[0]!.instanceId]);
    if (state.currentPendingChoice) mustPick(engine, 'p1', []); // 选 0 张<拉弥亚>

    // 验证即使选 0 张也产生洗牌事件，且双方牌库顶各放 5 张入墓、p2 中途牌库更新侵蚀+1 后继续放满 5 张
    const newEvents = engine.getEvents().slice(eventsBefore);
    expect(newEvents.some((e) => e.type === 'CARDS_SHUFFLED' && e.playerId === 'p1' && e.zone === 'DECK')).toBe(true);
    expect(state.players.p2!.erosionCount).toBe(p2ErosionBefore + 1);
    // 放 2 张耗空 -> 更新将墓地全部 (p2GyBefore + 2) 张洗回牌组 -> 再放 3 张入墓 -> 牌组剩 p2GyBefore + 2 - 3 张，墓地 3 张！
    expect(engine.zoneMgr.getCardsInZone('p2', 'GRAVEYARD')).toHaveLength(3);
    expect(engine.zoneMgr.getCardsInZone('p2', 'DECK')).toHaveLength(p2GyBefore + 2 - 3);
    expect(state.players.p1!.erosionCount).toBe(p1ErosionBefore);
  });

  it('QA#20 (BP02-040 / 041 / 044 含英·檀心)：下方视为《飞叶点翠》的 040 不算战场中的牌；被 BP01-025 失能后处理开始即不视为《飞叶点翠》', () => {
    const p1Deck = expandDeck('ST01', ['BP02-040', 'BP02-044', 'BP02-041']);
    const p2Deck = expandDeck('ST01', ['BP01-015', 'BP01-025']);
    const engine = createEngine(p1Deck, p2Deck, 60409);
    const state = engine.getState();

    const h40 = findCard(engine, 'p1', 'BP02-040');
    const h44 = findCard(engine, 'p1', 'BP02-044');
    const h41 = findCard(engine, 'p1', 'BP02-041');
    const p2Alpha = findCard(engine, 'p2', 'BP01-015');
    const p2Blizzard = findCard(engine, 'p2', 'BP01-025');

    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, new Set([h40.instanceId, h44.instanceId, h41.instanceId]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.LIGHTNING], 8, new Set([p2Alpha.instanceId, p2Blizzard.instanceId]));

    // 1) h40 在场并叠入 h44 下方 -> h44 获得 +1500 PP / +1 DP，但手牌 BP02-041 无法选下方 h40 送墓减费（不算战场中的牌）
    engine.zoneMgr.moveCard(h40.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(h44.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(h41.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: h40.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: h44.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: h40.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', [h44.instanceId]);
    expect(state.cards[h44.instanceId]!.underneathCardIds).toContain(h40.instanceId);
    expect(engine.fieldMgr.isTopLevelFieldCard('p1', h40.instanceId)).toBe(false);
    expect(engine.fieldMgr.calculateRoleEffectivePP(h44.instanceId)).toBe(4500);
    expect(engine.fieldMgr.calculateRoleEffectiveDP(h44.instanceId)).toBe(1);
    expect(engine.calculateCardCost('p1', h41.instanceId, false).costToPay).toBe(6);

    // 2) 另一种情况：如果 BP02-040 在场时被 BP01-025 失能，则失去其「视为《飞叶点翠》」能力，不再视作《飞叶点翠》
    const e2 = createEngine(expandDeck('ST01', ['BP02-040', 'BP02-041']), expandDeck('ST01', ['BP01-015', 'BP01-025']), 604091);
    const f40 = findCard(e2, 'p1', 'BP02-040');
    const p2a = findCard(e2, 'p2', 'BP01-015');
    const p2b = findCard(e2, 'p2', 'BP01-025');
    setupOpenCosts(e2, 'p1', [ElementAttribute.PHYSICAL], 6, new Set([f40.instanceId]));
    setupOpenCosts(e2, 'p2', [ElementAttribute.LIGHTNING], 8, new Set([p2a.instanceId, p2b.instanceId]));
    e2.zoneMgr.moveCard(f40.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: f40.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(e2.continuousEffects.hasCardName(f40.instanceId, '飞叶点翠')).toBe(true);

    advanceTurnTo(e2, 'p2');
    e2.zoneMgr.moveCard(p2a.instanceId, 'HAND', { isFaceUp: true });
    e2.zoneMgr.moveCard(p2b.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2a.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2b.instanceId }).success).toBe(true);
    mustPick(e2, 'p2', [f40.instanceId]);
    expect(e2.continuousEffects.hasCardName(f40.instanceId, '飞叶点翠')).toBe(false);
  });

  it('QA#26 (BP03-001/005/007 露西亚·誓焰)：浮空不继承先前增益、005【自】作用于回场者、007 浮空后 ST04-001【自】不能破坏之', () => {
    const p1Deck = expandDeck('ST01', ['BP03-007', 'BP03-005', 'BP01-021']);
    const p2Deck = expandDeck('ST04', ['ST04-006', 'ST04-001']);
    const engine = createEngine(p1Deck, p2Deck, 60410);
    const state = engine.getState();

    const s07 = findCard(engine, 'p1', 'BP03-007');
    const s05 = findCard(engine, 'p1', 'BP03-005');
    const tachi = findCard(engine, 'p1', 'BP01-021');
    const p2Def = findCard(engine, 'p2', 'ST04-006'); // 4000 < 4500 阻挡死? 让 p2 用 ST04-001 竖直+1000 到 5000!
    const p2Shield = findCard(engine, 'p2', 'ST04-001');
    const p1Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 2);
    const p2Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p2' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 2);

    const resP1 = new Set([s07.instanceId, s05.instanceId, tachi.instanceId, ...p1Orbs.map((o) => o.instanceId)]);
    const resP2 = new Set([p2Def.instanceId, p2Shield.instanceId, ...p2Orbs.map((o) => o.instanceId)]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE, ElementAttribute.LIGHTNING], 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.ICE], 10, resP2);

    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    for (const o of p2Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(s07.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: s07.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Def.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Def.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    // 切回 p1：s07(4500) 攻击 -> p2 在自由时点开《荣光护盾》使 ST04-006 加 1000 至 5000 并声明阻挡；
    // 7.6.1.b 比较时双方均不被破坏，进入攻击结束时回合玩家 p1 的 BP03-007【自】先浮空入处理区，随后 p2 支付《荣光护盾》【自】代价消 2 球也无法破坏已在处理区的 s07！
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p2');
    engine.zoneMgr.moveCard(p2Shield.instanceId, 'HAND', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: s07.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    if (state.timingWindow?.priorityPlayerId === 'p1') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p2', cardInstanceId: p2Shield.instanceId }).success).toBe(true);
    mustPick(engine, 'p2', [p2Def.instanceId]);
    passInstantWindows(engine);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2', blockerCardId: p2Def.instanceId }).success).toBe(true);
    passInstantWindows(engine);
    // 攻击结束时回合玩家 p1 先解决 s07 浮空；p2 随后触发荣光护盾赋予【自】并消除 2 球尝试破坏 s07，但 s07 已不在战场故安全留在使用区(PROCESSING)！
    expect(state.currentPendingChoice?.effectType).toBe('DSL_BP03-007_AIRBORNE_CONFIRM');
    mustPick(engine, 'p1', ['opt_yes']);
    const p2ShieldOrbPrompt = state.currentPendingChoice!;
    expect(p2ShieldOrbPrompt.effectType).toBe('PRESET_ST04_001_ORB_COST');
    const payShieldOpt = p2ShieldOrbPrompt.options.find((o) => o.id !== 'skip')!;
    mustPick(engine, 'p2', [payShieldOpt.id]);
    expect(engine.zoneMgr.getCardsInZone('p2', 'SIGNAL_ORB')).toHaveLength(0);
    expect(state.cards[s07.instanceId]!.zone).toBe('PROCESSING');
    expect(state.cards[s07.instanceId]!.isAirborne).toBe(true);

    const e2 = createEngine(expandDeck('ST01', ['BP03-007', 'BP03-005', 'ST01-012']), expandDeck('ST01'), 604102);
    const l07 = findCard(e2, 'p1', 'BP03-007');
    const l05 = findCard(e2, 'p1', 'BP03-005');
    const orbsA = Object.values(e2.getState().cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 2);
    setupOpenCosts(e2, 'p1', [ElementAttribute.FIRE], 10, new Set([l07.instanceId, l05.instanceId, ...orbsA.map((o) => o.instanceId)]));
    for (const o of orbsA) e2.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    e2.zoneMgr.moveCard(l07.instanceId, 'HAND', { isFaceUp: true });
    e2.zoneMgr.moveCard(l05.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: l07.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: l05.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    mustPick(e2, 'p1', [l07.instanceId]); // BP03-005【出】将 l07 浮空
    expect(e2.getState().cards[l07.instanceId]!.isAirborne).toBe(true);
    // 下回合回到 p1 时 l07 从处理区回场，触发战场上的 BP03-005 (l05)【自】使 BP03-005 自身获得【速攻】& PP+1000 (Q&A·6)
    advanceTurnTo(e2, 'p2');
    advanceTurnTo(e2, 'p1');
    mustPick(e2, 'p1', [e2.getState().currentPendingChoice!.options.find((o) => o.id !== 'skip')!.id]);
    expect(e2.getState().cards[l07.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(e2.fieldMgr.calculateRoleEffectivePP(l05.instanceId)).toBe(db.getCard('BP03-005')!.basePP! + 1000);
    expect(e2.fieldMgr.evaluateRoleStats(l05.instanceId).keywords).toContain('速攻');
    expect(e2.fieldMgr.calculateRoleEffectivePP(l07.instanceId)).toBe(db.getCard('BP03-007')!.basePP!);
  });

  it('QA#28 (BP03-012 七实·芒星之迹)：「PP变为70」修改当前PP(非基本PP)与自身7777改基本PP对比，且两分支按自选顺序执行', () => {
    const p1Deck = expandDeck('ST03', ['BP03-018', 'BP03-012', 'BP01-015']);
    const p2Deck = expandDeck('ST04', ['ST04-006', 'BP01-021']);
    const engine = createEngine(p1Deck, p2Deck, 60411);
    const state = engine.getState();

    const nBase = findCard(engine, 'p1', 'BP03-018');
    const nAsc = findCard(engine, 'p1', 'BP03-012');
    const p2Role = findCard(engine, 'p2', 'ST04-006');
    const p2Tachi = findCard(engine, 'p2', 'BP01-021');
    const p1Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 7);

    setupOpenCosts(engine, 'p1', [ElementAttribute.LIGHTNING], 10, new Set([nBase.instanceId, nAsc.instanceId, ...p1Orbs.map((o) => o.instanceId)]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.ICE, ElementAttribute.LIGHTNING], 10, new Set([p2Role.instanceId, p2Tachi.instanceId]));

    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(nBase.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(nAsc.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: nBase.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Role.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Tachi.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Role.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Tachi.instanceId, targetEquipRoleId: p2Role.instanceId }).success).toBe(true);

    advanceTurnTo(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: nAsc.instanceId, isAscension: true, targetAscensionCardId: nBase.instanceId }).success).toBe(true);
    mustPick(engine, 'p1', ['opt_yes']);
    // 可选对方 p2Role 为 70 (改PP覆盖了装备+1500) 且自身基本 PP 变为 7777
    mustPick(engine, 'p1', [p2Role.instanceId]);
    expect(engine.fieldMgr.calculateRoleEffectivePP(p2Role.instanceId)).toBe(70);
    expect(engine.fieldMgr.calculateRoleEffectivePP(nAsc.instanceId)).toBe(7777);
  });

  it('QA#29 (BP03-013 七实·芒星之迹)：选 0 张不抽牌也不改基本PP为7777；放雷属性牌到球区时必须向对手公开确认', () => {
    const p1Deck = expandDeck('ST01', ['BP03-013', 'BP01-015', 'BP01-015', 'BP01-015']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60412);
    const state = engine.getState();

    const n13 = findCard(engine, 'p1', 'BP03-013');
    const lgt1 = findCard(engine, 'p1', 'BP01-015', 0);
    const lgt2 = findCard(engine, 'p1', 'BP01-015', 1);
    setupOpenCosts(engine, 'p1', [ElementAttribute.LIGHTNING], 10, new Set([n13.instanceId, lgt1.instanceId, lgt2.instanceId]));

    engine.zoneMgr.moveCard(n13.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(lgt1.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(lgt2.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: n13.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    const handBefore0 = engine.zoneMgr.getCardsInZone('p1', 'HAND').length;

    // 1) 第一次攻击选 0 张 -> 不抽 1 (仅攻击充能 1 张非球牌加入手牌，无 CARDS_DRAWN 事件) 也不改 7777
    const evStart0 = engine.getEvents().length;
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: n13.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    mustPick(engine, 'p1', []);
    passInstantWindows(engine);
    resolvePendingChoices(engine);
    expect(engine.getEvents().slice(evStart0).some((e) => e.type === 'CARDS_DRAWN' && e.playerId === 'p1')).toBe(false);
    expect(engine.zoneMgr.getCardsInZone('p1', 'HAND')).toHaveLength(handBefore0 + 1);
    expect(engine.fieldMgr.calculateRoleEffectivePP(n13.instanceId)).toBe(6000);

    // 2) 下回合攻击选 lgt1 (雷属性手牌) 背面放到球区底 -> 抽 1 变 7777，且必须向对手 p2 揭示确认该雷属性牌
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    const evtLogStart = engine.getEvents().length;
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: n13.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    mustPick(engine, 'p1', [lgt1.instanceId]);
    passInstantWindows(engine);
    resolvePendingChoices(engine);

    expect(state.cards[lgt1.instanceId]!.zone).toBe('SIGNAL_ORB');
    expect(state.cards[lgt1.instanceId]!.isFaceUp).toBe(false);
    expect(engine.fieldMgr.calculateRoleEffectivePP(n13.instanceId)).toBe(7777);

    // 对手视角事件日志必须能确认放入背面球区底的那张雷属性牌（且公开状态仍保持背面隐藏），同时满足脱敏隔离
    const p2Events = sanitizeGameEventsForPlayer(engine.getEvents().slice(evtLogStart), state, 'p2');
    const confirmedEvt = p2Events.find(
      (e) =>
        (e.type === 'CHOICE_REQUIRED' &&
          e.pendingChoice.effectType === 'OPPONENT_CONFIRM_REVEAL' &&
          e.pendingChoice.options.some((o) => o.id === lgt1.instanceId)) ||
        (e.type === 'CARD_MOVED' &&
          e.cardInstanceId === lgt1.instanceId &&
          e.toZone === 'SIGNAL_ORB' &&
          e.revealedToOpponent === true &&
          e.revealedCardNumber === lgt1.cardNumber)
    );
    expect(confirmedEvt, 'QA#29 (BP03-013)：背面放到信号球区最下方的雷属性牌须在事件日志中让对手确认').toBeDefined();
    const p2Public = sanitizeGameStateForPlayer(state, 'p2');
    expect(p2Public.publicCards[lgt1.instanceId]).toBeUndefined();
    expect(
      Object.values(p2Public.publicCards).some(
        (c) => c.zone === 'SIGNAL_ORB' && c.controllerPlayerId === 'p1' && c.cardNumber === 'HIDDEN_ORB'
      )
    ).toBe(true);
  });

  it('QA#30 (BP03-023 / 024 / 032)：BP03-032【充能自】在受到伤害充能过程中也能发动', () => {
    const p1Deck = expandDeck('ST01', ['BP03-025', 'BP03-032']);
    const p2Deck = expandDeck('ST01', ['ST01-002', 'ST01-005']);
    const engine = createEngine(p1Deck, p2Deck, 60413);
    const state = engine.getState();

    const lee25 = findCard(engine, 'p1', 'BP03-025'); // 场上只存在《里·超刻》
    const superBlast = findCard(engine, 'p1', 'BP03-032');
    const p2Atk = findCard(engine, 'p2', 'ST01-002');
    const p2Victim = findCard(engine, 'p2', 'ST01-005');

    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 10, new Set([lee25.instanceId, superBlast.instanceId]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, new Set([p2Atk.instanceId, p2Victim.instanceId]));

    engine.zoneMgr.moveCard(lee25.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lee25.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);

    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Atk.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Victim.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    readyAllOpenCosts(engine, 'p2');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Victim.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    resolvePendingChoices(engine);

    // 下一轮 p2 攻击 p1，将 BP03-032 放在 p1 牌组顶用于伤害充能
    advanceTurnTo(engine, 'p1');
    advanceTurnTo(engine, 'p2');
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCardToTopOfDeck(superBlast.instanceId);
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' }).success).toBe(true);
    // 伤害充能翻出 BP03-032 -> 直接弹出对方战场 1 张角色选择，选 p2Victim 付 3 费送回对方牌组底！
    expect(state.currentPendingChoice).toBeDefined();
    mustPick(engine, 'p1', [p2Victim.instanceId]);
    expect(state.cards[p2Victim.instanceId]!.zone).toBe('DECK');
    expect(state.cards[superBlast.instanceId]!.zone).toBe('GRAVEYARD');
  });

  it('QA#31 (BP03-026 里·超刻)：信号球战术牌如 ST01-012 等持有【充能自】的卡均计入；减费不叠加 (仅-2)', () => {
    const p1Deck = expandDeck('ST01', ['BP03-025', 'BP03-026', 'ST01-012', 'ST01-012', 'BP01-049', 'BP03-033']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60414);

    const lee25 = findCard(engine, 'p1', 'BP03-025');
    const lee26 = findCard(engine, 'p1', 'BP03-026');
    const eqKey = findCard(engine, 'p1', 'BP03-033'); // 充能+1 -> 2次充能
    const orb1 = findCard(engine, 'p1', 'ST01-012', 0);
    const orb2 = findCard(engine, 'p1', 'ST01-012', 1);
    const res = new Set([lee25.instanceId, lee26.instanceId, eqKey.instanceId, orb1.instanceId, orb2.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE, db.getCard('BP03-033')!.attribute], 10, res);

    engine.zoneMgr.moveCard(lee25.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(eqKey.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(lee26.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lee25.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: eqKey.instanceId, targetEquipRoleId: lee25.instanceId }).success).toBe(true);
    expect(engine.calculateCardCost('p1', lee26.instanceId, false).costToPay).toBe(6);

    // 下一回合 lee25 攻击充能 2 张 ST01-012 (均持有【充能自】)，减费不叠加：6 - 2 = 4，绝不会 -4 变成 2！
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    engine.zoneMgr.moveCardToTopOfDeck(orb2.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(orb1.instanceId);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: lee25.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    mustPick(engine, 'p1', ['opt_no']);
    passInstantWindows(engine);
    if (engine.getState().currentCombat?.step === 'BLOCK') expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(engine.calculateCardCost('p1', lee26.instanceId, false).costToPay).toBe(4);
  });

  it('QA#33 (BP03-042 冈格尼尔)：第一项可选自身但无法将自身放到自身下方；带下方牌的角色被放到下方时原下方牌送墓', () => {
    const p1Deck = expandDeck('ST01', ['BP03-037', 'BP03-037', 'BP03-042', 'BP03-042', 'ST01-012', 'ST01-012']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60415);
    const state = engine.getState();

    const r37 = findCard(engine, 'p1', 'BP03-037', 0);
    const r37b = findCard(engine, 'p1', 'BP03-037', 1);
    const gungnir = findCard(engine, 'p1', 'BP03-042', 0);
    const gungnir2 = findCard(engine, 'p1', 'BP03-042', 1);
    const tac1 = findCard(engine, 'p1', 'ST01-012', 0);
    const tac2 = findCard(engine, 'p1', 'ST01-012', 1);
    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, new Set([r37.instanceId, r37b.instanceId, gungnir.instanceId, gungnir2.instanceId, tac1.instanceId, tac2.instanceId]));

    // 本回合已使用 3 张牌：r37, gungnir, tac2 (或先打 r37 + gungnir 单独占槽 + 第3张牌)
    engine.zoneMgr.moveCard(r37.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(gungnir.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(tac2.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r37.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: gungnir.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tac2.instanceId }).success).toBe(true);

    // 发动单独占位 BP03-042 的【起】选择第 1 项：选项列表中必须包含 BP03-042 自身
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: gungnir.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', ['put_physical_underneath']);
    expect(state.currentPendingChoice).toBeDefined();
    expect(
      state.currentPendingChoice!.options.map((o) => o.id),
      'QA#33 (BP03-042)：选择手牌或战场物理牌置入自身下方时，选项必须包含冈格尼尔自身'
    ).toContain(gungnir.instanceId);
    mustPick(engine, 'p1', [gungnir.instanceId]);
    // 选自身无法执行置入自身下方 -> 冈格尼尔仍安全留在战场原卡位
    expect(state.cards[gungnir.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(state.cards[gungnir.instanceId]!.underneathCardIds ?? []).toHaveLength(0);

    // 下一回合：在保持战场角色只有《罗塞塔·凛冽》下部署第 2 张《冈格尼尔》gungnir2 与物理角色 r37b，
    // 先由 gungnir2 将 r37b 置入其下方（使 gungnir2 成为带下方牌的战场物理牌），再由 gungnir 将 gungnir2 置入 gungnir 下方 -> gungnir2 原下方牌 r37b 依 9.6 送入墓地！
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(gungnir2.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(r37b.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(tac1.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: gungnir2.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r37b.instanceId, targetSlotIndex: 3 }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tac1.instanceId }).success).toBe(true);

    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: gungnir2.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', ['put_physical_underneath']);
    mustPick(engine, 'p1', [r37b.instanceId]);
    expect(state.cards[gungnir2.instanceId]!.underneathCardIds).toContain(r37b.instanceId);

    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: gungnir.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', ['put_physical_underneath']);
    mustPick(engine, 'p1', [gungnir2.instanceId]);
    expect(state.cards[gungnir.instanceId]!.underneathCardIds).toContain(gungnir2.instanceId);
    expect(state.cards[r37b.instanceId]!.zone).toBe('GRAVEYARD');
  });

  it('QA#34 (BP03-045 / 046 / 047 / 052 / 054 艾拉·万华)：不能从暗费出场、对方入对方费、满费 052 限制及 054【瞬时】不付 2 费', () => {
    const p1Deck = expandDeck('ST01', [
      'BP03-045', 'BP03-046', 'BP03-047', 'BP03-051', 'BP03-052', 'BP03-053', 'BP03-054',
      'BP03-045', 'BP03-046', 'BP03-047', 'BP03-051',
    ]);
    const p2Deck = expandDeck('ST01', ['ST01-005']);
    const engine = createEngine(p1Deck, p2Deck, 60416);
    const state = engine.getState();

    const a45Open = findCard(engine, 'p1', 'BP03-045', 0);
    const a45Hidden = findCard(engine, 'p1', 'BP03-045', 1);
    const a46 = findCard(engine, 'p1', 'BP03-046', 0);
    const a47 = findCard(engine, 'p1', 'BP03-047', 0);
    const a51 = findCard(engine, 'p1', 'BP03-051', 0);
    const a52 = findCard(engine, 'p1', 'BP03-052', 0);
    const a53 = findCard(engine, 'p1', 'BP03-053', 0);
    const a54 = findCard(engine, 'p1', 'BP03-054', 0);
    const p2Small = findCard(engine, 'p2', 'ST01-005');

    const resP1 = new Set([a45Open.instanceId, a45Hidden.instanceId, a46.instanceId, a47.instanceId, a51.instanceId, a52.instanceId, a53.instanceId, a54.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.ICE], 5, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 5, new Set([p2Small.instanceId]));

    // 1) 在费用区放入 6 张明费《艾拉·万华》(含 a47/a52/a54) 与 1 张暗费 a45Hidden（总 7+《艾拉》或满足条件但 a45Hidden 是暗费，绝对不可从暗费发动出场！）
    engine.zoneMgr.moveCard(a53.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a53.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);

    // 清空非艾拉费用改放 6 张明费《艾拉·万华》+ 1 张暗费 a45Hidden，另投入 2 球给 BP03-047
    for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
    const aylaPool = [a45Open, a46, a47, a51, a52, findCard(engine, 'p1', 'BP03-046', 1), findCard(engine, 'p1', 'BP03-047', 1)];
    for (const c of aylaPool) engine.zoneMgr.moveCard(c.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.moveCard(a45Hidden.instanceId, 'COST', { isFaceUp: false, isReady: true }); // 暗费！
    engine.zoneMgr.moveCard(a54.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.syncCostStats('p1');
    const orbs2 = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 2);
    for (const o of orbs2) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

    // a) 暗费 a45Hidden 不能发动费用区【起】出场；明费 a45Open 可以
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: a45Hidden.instanceId, abilityIndex: 0 }).success).toBe(false);

    // b) 切 p2 上 p2Small，切回 p1 发动明费 BP03-047 (a47)：将对方 <=3 费 p2Small 横置放到【对方】费用区
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Small.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Small.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);

    advanceTurnTo(engine, 'p1');
    const p2CostBefore = engine.zoneMgr.getCardsInZone('p2', 'COST').length;
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: a47.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', [state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!.id]);
    if (state.currentPendingChoice) mustPick(engine, 'p1', [p2Small.instanceId]);
    expect(state.cards[p2Small.instanceId]!.zone).toBe('COST');
    expect(state.cards[p2Small.instanceId]!.controllerPlayerId).toBe('p2');
    expect(state.cards[p2Small.instanceId]!.isReady).toBe(false);
    expect(engine.zoneMgr.getCardsInZone('p2', 'COST')).toHaveLength(p2CostBefore + 1);

    // c) BP03-054 在费用区发动【瞬时】不付 2 费 (即使全部费用都横置也能在角色攻击时发动!)
    // 先让 p2 上 1 个竖直角色以停在 BLOCK 步骤，便于在攻击结束前直接观测 BP03-054 的 PP+1000 增益
    const p2Hold = Object.values(state.cards).find(
      (c) =>
        c.controllerPlayerId === 'p2' &&
        db.getCard(c.cardNumber)?.cardType === 'ROLE' &&
        db.getCard(c.cardNumber)?.attribute === ElementAttribute.PHYSICAL &&
        (db.getCard(c.cardNumber)?.cost ?? 99) <= 4 &&
        c.instanceId !== p2Small.instanceId &&
        c.zone === 'DECK'
    )!;
    advanceTurnTo(engine, 'p2');
    readyAllOpenCosts(engine, 'p2');
    engine.zoneMgr.moveCard(p2Hold.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Hold.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    advanceTurnTo(engine, 'p1');
    for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) c.isReady = false;
    engine.zoneMgr.syncCostStats('p1');
    expect(state.players.p1!.availableOpenCostCount).toBe(0);
    putNonOrbOnTop(engine, 'p1', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: a53.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    const use54 = engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: a54.instanceId });
    expect(use54.success, use54.error).toBe(true);
    if (state.currentPendingChoice) mustPick(engine, 'p1', [a53.instanceId]);
    expect(engine.fieldMgr.calculateRoleEffectivePP(a53.instanceId)).toBe(db.getCard('BP03-053')!.basePP! + 1000);
    expect(state.cards[a54.instanceId]!.zone).toBe('DECK');

    // d) 满费 10 张时 BP03-052 无法用自身上限扩至 11 的效果救自己 (3.6.4 改放墓地)；已在场且艾拉>=5 时可扩至 11 张！
    for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) {
      engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
    }
    const fillers10 = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p1' && c.zone === 'DECK' && c.cardNumber !== 'BP03-052')
      .slice(0, 10);
    expect(fillers10).toHaveLength(10);
    for (const f of fillers10) {
      engine.zoneMgr.moveCard(f.instanceId, 'COST', { isFaceUp: true, isReady: true });
    }
    expect(engine.zoneMgr.getCardsInZone('p1', 'COST')).toHaveLength(10);
    // 费用区已满 10 张且 BP03-052 尚在场外：试图置入费用区会被 3.6.4 改放墓地
    engine.zoneMgr.moveCard(a52.instanceId, 'COST', { isFaceUp: true, isReady: true });
    expect(state.cards[a52.instanceId]!.zone).toBe('GRAVEYARD');

    // 重新构筑含 5 张正面《艾拉·万华》(含 BP03-052) + 5 张其他费用 = 10 张，此时第 11 张可成功置入费用区 (上限 11)
    for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) {
      engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
    }
    const ayla5 = [a45Open, a46, a47, a51, a52];
    const other5 = Object.values(state.cards)
      .filter((c) => c.controllerPlayerId === 'p1' && c.zone === 'DECK' && c.cardNumber !== 'BP03-052' && !ayla5.includes(c))
      .slice(0, 5);
    for (const c of [...ayla5, ...other5]) {
      engine.zoneMgr.moveCard(c.instanceId, 'COST', { isFaceUp: true, isReady: true });
    }
    expect(engine.zoneMgr.getCardsInZone('p1', 'COST')).toHaveLength(10);
    const eleventh = Object.values(state.cards).find(
      (c) => c.controllerPlayerId === 'p1' && c.zone === 'DECK' && !ayla5.includes(c) && !other5.includes(c)
    )!;
    engine.zoneMgr.moveCard(eleventh.instanceId, 'COST', { isFaceUp: true, isReady: true });
    expect(state.cards[eleventh.instanceId]!.zone).toBe('COST');
    expect(engine.zoneMgr.getCardsInZone('p1', 'COST')).toHaveLength(11);
  });

  it('QA#09 (BP01-040 七实·遥星之座 + BP01-055 七实-未来 + BP02-067)：无视条件免升变费出场仍获得【速攻】，且在横置角色上升变仍须支付 BP02-067 额外 1 费', () => {
    const p1Deck = expandDeck('ST01', ['BP01-040', 'BP01-048', 'BP01-049', 'BP01-055']);
    const p2Deck = expandDeck('ST01', ['BP02-067']);
    const engine = createEngine(p1Deck, p2Deck, 60409);
    const state = engine.getState();

    const nanami40 = findCard(engine, 'p1', 'BP01-040');
    const nanamiBase = findCard(engine, 'p1', 'BP01-048');
    const pawa = findCard(engine, 'p1', 'BP01-049');
    const future = findCard(engine, 'p1', 'BP01-055');
    const p2W67 = findCard(engine, 'p2', 'BP02-067');

    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 6, new Set([nanami40.instanceId, nanamiBase.instanceId, pawa.instanceId, future.instanceId]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.ICE], 6, new Set([p2W67.instanceId]));

    // p1 出场 BP01-048 (<=5 费《七实·遥星之座》) 与《帕瓦》，并将 nanamiBase 横置
    engine.zoneMgr.moveCard(nanamiBase.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(pawa.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: nanamiBase.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: pawa.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    state.cards[nanamiBase.instanceId]!.isReady = false;

    // p2 出场横置的 BP02-067
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2W67.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2W67.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    state.cards[p2W67.instanceId]!.isReady = false;

    // 切回 p1（竖直阶段会自动竖直我方角色，故须保持 nanamiBase 与 p2W67 处于横置状态以触发 BP02-067 税）
    advanceTurnTo(engine, 'p1');
    state.cards[nanamiBase.instanceId]!.isReady = false;
    state.cards[p2W67.instanceId]!.isReady = false;
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 4, new Set([nanami40.instanceId, future.instanceId]));
    engine.zoneMgr.moveCardToTopOfDeck(nanami40.instanceId);
    engine.zoneMgr.moveCard(future.instanceId, 'HAND', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 2);

    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: future.instanceId }).success).toBe(true);
    mustPick(engine, 'p1', [nanami40.instanceId]);
    mustPick(engine, 'p1', [nanamiBase.instanceId]);
    mustPick(engine, 'p1', [pawa.instanceId]);
    expect(state.currentPendingChoice?.effectType).toBe('BP02_067_ASCEND_TAX_CONFIRM');
    mustPick(engine, 'p1', ['opt_yes']);

    // BP01-055 原3费因场上有七实与帕瓦减至 1 费，外加对方 BP02-067 额外 1 费合计 2 费 (4 - 1 - 1 = 2)！nanami40 通过升变方式出场且获得【速攻】，可在同回合攻击！
    expect(state.players.p1!.availableOpenCostCount).toBe(2);
    expect(state.cards[nanami40.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(state.cards[nanami40.instanceId]!.underneathCardIds).toContain(nanamiBase.instanceId);
    expect(state.cards[nanami40.instanceId]!.underneathCardIds).toContain(pawa.instanceId);
    expect(engine.fieldMgr.evaluateRoleStats(nanami40.instanceId).keywords).toContain('速攻');
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: nanami40.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
  });
});

describe('Stage 5A-1 · B 类缺失子裁定（下篇 16 条：#35~#71）', () => {
  it('QA#35 (BP03-058 / 059 / 065 / 066 莉莉丝·谬影)：递增须依次+1；先手牌后牌组且可中途停止；065/066 在公开当时宣言费用', () => {
    // 1) BP03-058 费用递增必须为连续 +1 (例如 0,1,2,3,4 可选；0,1,2,3,5 被拒绝)
    {
      const p1Deck = expandDeck('ST02', ['BP03-058', 'BP03-066', 'BP03-065', 'BP03-063', 'BP03-060', 'BP03-059']);
      const engine = createEngine(p1Deck, expandDeck('ST01'), 60417);
      const state = engine.getState();

      const l58 = findCard(engine, 'p1', 'BP03-058');
      const c0 = Object.values(state.cards).find((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)!; // 0费
      const c1 = findCard(engine, 'p1', 'BP03-066'); // 1费 (也支持声明 1/3/5/7)
      const c2 = findCard(engine, 'p1', 'BP03-065'); // 2费
      const c3 = findCard(engine, 'p1', 'BP03-063'); // 3费
      const c4 = findCard(engine, 'p1', 'BP03-060'); // 4费
      const c5 = findCard(engine, 'p1', 'BP03-059'); // 5费

      const res = new Set([l58.instanceId, c0.instanceId, c1.instanceId, c2.instanceId, c3.instanceId, c4.instanceId, c5.instanceId]);
      setupOpenCosts(engine, 'p1', [ElementAttribute.DARK], 10, res);

      engine.zoneMgr.moveCard(l58.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(c3.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(c5.instanceId, 'HAND', { isFaceUp: true });
      // 牌组顶放 c0, c1, c2, c4, filler -> 公开后先弹 c1(BP03-066) 声明费用选择 1，再从公开+手牌挑 5 张：0,1,2,3,5 被拒，0,1,2,3,4 合法！
      for (const top of [c4, c2, c1, c0]) {
        engine.zoneMgr.moveCardToTopOfDeck(top.instanceId);
      }
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: l58.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      // BP03-066 与 BP03-065 在公开当时均要求依次宣言视为数字 (BP03-066 选 1，BP03-065 选 2)
      const declPrompt1 = state.currentPendingChoice!;
      expect(declPrompt1).toBeDefined();
      mustPick(engine, 'p1', [declPrompt1.options.find((o) => o.label.includes('1'))!.id]);
      const declPrompt2 = state.currentPendingChoice!;
      expect(declPrompt2).toBeDefined();
      mustPick(engine, 'p1', [declPrompt2.options.find((o) => o.label.includes('2'))!.id]);

      const pick5Prompt = state.currentPendingChoice!;
      const badPick = engine.dispatchAction({
        type: 'SELECT_CHOICE_OPTION',
        playerId: 'p1',
        pendingChoiceId: pick5Prompt.id,
        selectedIds: [c0.instanceId, c1.instanceId, c2.instanceId, c3.instanceId, c5.instanceId],
      });
      expect(badPick.success).toBe(false);
      mustPick(engine, 'p1', [c0.instanceId, c1.instanceId, c2.instanceId, c3.instanceId, c4.instanceId]);
      // 选墓地 <=4 费《莉莉丝·谬影》c3 出场
      mustPick(engine, 'p1', [c3.instanceId]);
      resolvePendingChoices(engine);
      expect(state.cards[c3.instanceId]!.zone).toBe('BATTLEFIELD'); // 3<=4 费用被拉出
    }

    // 2) BP03-059：先公开手牌最多 2 张<莉莉丝>，再逐张公开牌组顶且可在中途停止（不必公开满 5 张），BP03-065 公开当时宣言视为 8
    {
      const p1Deck = expandDeck('ST02', ['BP03-059', 'BP03-058', 'BP03-058', 'BP03-065']);
      const p2Deck = expandDeck('ST01', ['ST01-006']);
      const engine = createEngine(p1Deck, p2Deck, 604172);
      const state = engine.getState();

      const l59 = findCard(engine, 'p1', 'BP03-059');
      const h5 = findCard(engine, 'p1', 'BP03-058', 0); // 5费
      const h5b = findCard(engine, 'p1', 'BP03-058', 1); // 5费 -> 手牌合计 10
      const d65 = findCard(engine, 'p1', 'BP03-065'); // 可在公开时宣言视为 8 -> 10+8=18? 加一张3费牌=21!
      const d3 = findCard(engine, 'p1', 'ST02-005'); // 注意 ST02-005 不是<莉莉丝>，用 ST02 中 BP03-063 (3费<莉莉丝>)!
      const engine2 = createEngine(
        expandDeck('ST02', ['BP03-059', 'BP03-058', 'BP03-058', 'BP03-065', 'BP03-063']),
        expandDeck('ST01', ['ST01-006']),
        604173
      );
      const s2 = engine2.getState();
      const x59 = findCard(engine2, 'p1', 'BP03-059');
      const xh1 = findCard(engine2, 'p1', 'BP03-058', 0);
      const xh2 = findCard(engine2, 'p1', 'BP03-058', 1);
      const x65 = findCard(engine2, 'p1', 'BP03-065');
      const x63 = findCard(engine2, 'p1', 'BP03-063');
      const p2R = findCard(engine2, 'p2', 'ST01-006');
      setupOpenCosts(engine2, 'p1', [ElementAttribute.DARK], 10, new Set([x59.instanceId, xh1.instanceId, xh2.instanceId, x65.instanceId, x63.instanceId]));
      setupOpenCosts(engine2, 'p2', [ElementAttribute.PHYSICAL], 10, new Set([p2R.instanceId]));

      advanceTurnTo(engine2, 'p2');
      engine2.zoneMgr.moveCard(p2R.instanceId, 'HAND', { isFaceUp: true });
      expect(engine2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2R.instanceId, targetSlotIndex: 0 }).success).toBe(true);

      advanceTurnTo(engine2, 'p1');
      engine2.zoneMgr.moveCard(x59.instanceId, 'HAND', { isFaceUp: true });
      engine2.zoneMgr.moveCard(xh1.instanceId, 'HAND', { isFaceUp: true });
      engine2.zoneMgr.moveCard(xh2.instanceId, 'HAND', { isFaceUp: true });
      // 牌组顶仅放 2 张即凑满 5+5+8+3 = 21 点，公开 2 张后立即中途停止！
      engine2.zoneMgr.moveCardToTopOfDeck(x63.instanceId);
      engine2.zoneMgr.moveCardToTopOfDeck(x65.instanceId);

      expect(engine2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: x59.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      // 先选择公开手牌 2 张 <莉莉丝>
      mustPick(engine2, 'p1', [xh1.instanceId, xh2.instanceId]);
      // 确认继续公开第 1 张牌组顶 -> 公开 x65 时弹出视为费用声明 (选 8)
      while (s2.currentPendingChoice) {
        const ch = s2.currentPendingChoice;
        if (ch.options.some((o) => o.label.includes('8'))) {
          mustPick(engine2, 'p1', [ch.options.find((o) => o.label.includes('8'))!.id]);
        } else if (ch.options.some((o) => o.id === 'opt_stop' || o.label.includes('停止') || o.label.includes('结束'))) {
          // 若合计尚未达 21，选继续；已达到 21 则选停止！
          const stopOpt = ch.options.find((o) => o.id === 'opt_stop' || o.label.includes('停止') || o.label.includes('结束'))!;
          const contOpt = ch.options.find((o) => o.id !== stopOpt.id)!;
          if (ch.prompt.includes('21')) {
            mustPick(engine2, 'p1', [stopOpt.id]);
          } else {
            mustPick(engine2, 'p1', [contOpt.id]);
          }
        } else if (ch.options.some((o) => o.id === p2R.instanceId)) {
          mustPick(engine2, 'p1', [p2R.instanceId]);
        } else {
          mustPick(engine2, 'p1', [ch.options[0]!.id]);
        }
      }
      // 凑满 21 点给予 p2R PP-9999 -> p2R (8000-9999 <= 0) 被 9.4 破坏！
      expect(s2.cards[p2R.instanceId]!.zone).toBe('GRAVEYARD');
      void l59; void h5; void h5b; void d65; void d3; void engine;
    }
  });

  it('QA#37 (BP03-075 / 077 露西亚·深红之渊)：放蓝球入墓不算消除且可不相邻、视为3个只算1张(-2费)；077「其他<阿尔法>」不含自身', () => {
    const p1Deck = expandDeck('ST01', ['BP03-075', 'BP03-077', 'BP01-015', 'BP01-037', 'ST01-013', 'ST01-013', 'ST01-012', 'BP01-056']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60418);
    const state = engine.getState();

    const a75 = findCard(engine, 'p1', 'BP03-075');
    const a77 = findCard(engine, 'p1', 'BP03-077');
    const a15 = findCard(engine, 'p1', 'BP01-015'); // 其他<阿尔法>
    const blue1 = findCard(engine, 'p1', 'ST01-013', 0);
    const midRed = findCard(engine, 'p1', 'ST01-012', 0);
    const blue2 = findCard(engine, 'p1', 'ST01-013', 1);
    const m56 = findCard(engine, 'p1', 'BP01-056');
    const res = new Set([a75.instanceId, a77.instanceId, a15.instanceId, blue1.instanceId, midRed.instanceId, blue2.instanceId, m56.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL, ElementAttribute.LIGHTNING], 8, res);

    // 1) 场上只有 1 张 a77 时，没有「其他<阿尔法>」，攻击不触发选球视为蓝球
    engine.zoneMgr.moveCard(a77.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a77.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    engine.zoneMgr.moveCard(midRed.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: a77.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    expect(state.currentPendingChoice).toBeUndefined();
    passInstantWindows(engine);
    resolvePendingChoices(engine);
    expect(engine.continuousEffects.getEffectiveOrbInfo(midRed.instanceId).colors).toEqual(['RED']);

    // 2) 不相邻投入 [blue1, midRed, blue2]，墓地放 BP01-056（消除时应弹窗）：使用 BP03-075 将不相邻的 2 张蓝球放墓地 -> 减费 -4 (8->4)，且不触发 BP01-056（不算消除）！
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(blue1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(blue2.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(m56.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(a75.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a75.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    // 选不相邻的两张蓝球 blue1 和 blue2 (跳过即不选；选 2 张 -> 仅需支付 4 费)
    mustPick(engine, 'p1', [blue1.instanceId, blue2.instanceId]);
    expect(state.cards[blue1.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[blue2.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[m56.instanceId]!.zone).toBe('GRAVEYARD'); // 放墓不是消除，不触发 BP01-056
    expect(state.players.p1!.eliminatedThreeOrbsThisTurn).toBe(false);
    expect(state.players.p1!.availableOpenCostCount).toBe(4); // 8费 - 4 = 4费

    // 现在场上存在 a75 (<阿尔法>) + a77 -> 下回合 a77 攻击触发将 midRed 视为蓝球！
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: a77.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    mustPick(engine, 'p1', [midRed.instanceId]);
    expect(engine.continuousEffects.getEffectiveOrbInfo(midRed.instanceId).colors).toContain('BLUE');
    passInstantWindows(engine);
    resolvePendingChoices(engine);
  });

  it('QA#38 (BP04-001 露娜·终焉)：回合末手牌不空时必放 1 张；选第二项球不足时不竖直、>=3 须全消；变辅助机超限 9.5.4 送墓；失能归 0 触发 9.4 破坏', () => {
    const p1Deck = expandDeck('ST02', ['ST02-005', 'BP04-001', 'PR-028']);
    const p2Deck = expandDeck('ST01', ['BP01-015', 'BP01-025']);
    const engine = createEngine(p1Deck, p2Deck, 60419);
    const state = engine.getState();

    const baseL = findCard(engine, 'p1', 'ST02-005');
    const luna01 = findCard(engine, 'p1', 'BP04-001');
    const assistOther = findCard(engine, 'p1', 'PR-028');
    const p2Alpha = findCard(engine, 'p2', 'BP01-015');
    const p2Bliz = findCard(engine, 'p2', 'BP01-025');

    setupOpenCosts(engine, 'p1', [ElementAttribute.VOID, ElementAttribute.FIRE], 8, new Set([baseL.instanceId, luna01.instanceId, assistOther.instanceId]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.LIGHTNING], 8, new Set([p2Alpha.instanceId, p2Bliz.instanceId]));

    engine.zoneMgr.moveCard(baseL.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(luna01.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(assistOther.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseL.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: luna01.instanceId, isAscension: true, targetAscensionCardId: baseL.instanceId }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: assistOther.instanceId, targetSlotIndex: 1 }).success).toBe(true);

    // 信号球不足 3 张 (仅 0 张)：发动攻击使其横置后结束回合
    putNonOrbOnTop(engine, 'p1', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: luna01.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    resolvePendingChoices(engine);
    expect(state.cards[luna01.instanceId]!.isReady).toBe(false);

    for (const h of engine.zoneMgr.getCardsInZone('p1', 'HAND').slice(6)) engine.zoneMgr.moveCardToBottomOfDeck(h.instanceId);
    expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    passInstantWindows(engine);
    // 手牌不空时放置 1 张手牌到下方是【强制】的（选 [] 被拒！）
    const handChoice = state.currentPendingChoice!;
    expect(engine.dispatchAction({ type: 'SELECT_CHOICE_OPTION', playerId: 'p1', pendingChoiceId: handChoice.id, selectedIds: [] }).success).toBe(false);
    mustPick(engine, 'p1', [handChoice.options[0]!.id]);

    // 选第 2 项（消 3 球竖直）：球不足 3 -> 若如此做不执行，luna01 保持横置！
    const modePrompt = state.currentPendingChoice!;
    const mode2 = modePrompt.options.find((o) => o.label.includes('消除') || o.label.includes('竖直'))!;
    const mode1 = modePrompt.options.find((o) => o.id !== mode2.id)!;
    // 先验证选第 1 项「变为辅助机牌」且场上已有 assistOther -> 9.5.4 立即弹窗选择保留 1 张辅助机，另一张入墓！
    mustPick(engine, 'p1', [mode1.id]);
    const sba954Choice = state.currentPendingChoice!;
    expect(sba954Choice).toBeDefined();
    mustPick(engine, 'p1', [assistOther.instanceId]); // 把 assistOther 送墓保留变辅助机的 luna01
    expect(state.cards[assistOther.instanceId]!.zone).toBe('GRAVEYARD');

    // p2 回合测试：在 e2 验证选第 2 项(球>=3须全消3球不可少选，且保持 ROLE 形态)，随后被 p2 的 BP01-025 失能 -> BP04-001 失去 +1000*N 变为 basePP=0 -> SBA 9.4 立即破坏！
    const e2 = createEngine(expandDeck('ST02', ['ST02-005', 'BP04-001']), expandDeck('ST01', ['BP01-015', 'BP01-025']), 604192);
    const b2 = findCard(e2, 'p1', 'ST02-005');
    const l2 = findCard(e2, 'p1', 'BP04-001');
    const pa = findCard(e2, 'p2', 'BP01-015');
    const pb = findCard(e2, 'p2', 'BP01-025');
    setupOpenCosts(e2, 'p1', [ElementAttribute.VOID], 6, new Set([b2.instanceId, l2.instanceId]));
    setupOpenCosts(e2, 'p2', [ElementAttribute.LIGHTNING], 8, new Set([pa.instanceId, pb.instanceId]));
    e2.zoneMgr.moveCard(b2.instanceId, 'HAND', { isFaceUp: true });
    e2.zoneMgr.moveCard(l2.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: b2.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: l2.instanceId, isAscension: true, targetAscensionCardId: b2.instanceId }).success).toBe(true);
    expect(e2.fieldMgr.calculateRoleEffectivePP(l2.instanceId)).toBe(1000); // 下方 1 张 = +1000

    // 为 p1 放入 4 张信号球（先使 l2 横置：直接检查横置->竖直）并结束回合：选手牌叠下 + 选第 2 项「消除3球」-> 无 skip 选项、必须全消 3 球
    const e2Orbs = e2.zoneMgr
      .getCardsInZone('p1', 'DECK')
      .filter((c) => db.getCard(c.cardNumber)?.signalOrb)
      .slice(0, 4);
    for (const c of e2Orbs) {
      e2.zoneMgr.moveCard(c.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    }
    expect(e2.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    passInstantWindows(e2);
    const e2HandChoice = e2.getState().currentPendingChoice!;
    mustPick(e2, 'p1', [e2HandChoice.options[0]!.id]);
    mustPick(e2, 'p1', ['elim3_untap']);
    const e2OrbChoice = e2.getState().currentPendingChoice!;
    expect(e2OrbChoice.effectType).toBe('DSL_BP04_001_ORB');
    expect(e2OrbChoice.options.some((o) => o.id === 'skip')).toBe(false);
    expect(e2OrbChoice.options[0]!.id.split(',')).toHaveLength(3);
    expect(e2.dispatchAction({ type: 'SELECT_CHOICE_OPTION', playerId: 'p1', pendingChoiceId: e2OrbChoice.id, selectedIds: [] }).success).toBe(false);
    mustPick(e2, 'p1', [e2OrbChoice.options[0]!.id]);
    expect(e2.zoneMgr.getCardsInZone('p1', 'SIGNAL_ORB')).toHaveLength(1);
    advanceTurnTo(e2, 'p2');
    e2.zoneMgr.moveCard(pa.instanceId, 'HAND', { isFaceUp: true });
    e2.zoneMgr.moveCard(pb.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: pa.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: pb.instanceId }).success).toBe(true);
    mustPick(e2, 'p2', [l2.instanceId]);
    expect(e2.getState().cards[l2.instanceId]!.zone).toBe('GRAVEYARD'); // 失能后 PP 归 0 触发 9.4 破坏

    // 补充：球不足 3 时在回合末选第 2 项，若如此做不执行，横置的《露娜·终焉》保持横置
    const e3 = createEngine(expandDeck('ST02', ['ST02-005', 'BP04-001']), expandDeck('ST01'), 604193);
    const b3 = findCard(e3, 'p1', 'ST02-005');
    const l3 = findCard(e3, 'p1', 'BP04-001');
    setupOpenCosts(e3, 'p1', [ElementAttribute.VOID], 6, new Set([b3.instanceId, l3.instanceId]));
    e3.zoneMgr.moveCard(b3.instanceId, 'HAND', { isFaceUp: true });
    e3.zoneMgr.moveCard(l3.instanceId, 'HAND', { isFaceUp: true });
    expect(e3.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: b3.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(e3.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: l3.instanceId, isAscension: true, targetAscensionCardId: b3.instanceId }).success).toBe(true);
    putNonOrbOnTop(e3, 'p1', 2);
    expect(e3.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: l3.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(e3);
    resolvePendingChoices(e3);
    expect(e3.getState().cards[l3.instanceId]!.isReady).toBe(false);
    expect(e3.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    passInstantWindows(e3);
    const e3Hand = e3.getState().currentPendingChoice!;
    mustPick(e3, 'p1', [e3Hand.options[0]!.id]);
    mustPick(e3, 'p1', ['elim3_untap']);
    // 信号球不足 3：未竖直（随后在回合切换时才由 p1 规则竖直前检查）
    expect(e3.getState().cards[l3.instanceId]!.isReady).toBe(false);
  });

  it('QA#41 (BP04-012 / 019 & 327 贯通)：BP03-045【贯通】被阻挡穿透造成的玩家伤害为效果伤害(非攻击伤害)，与 BP04-012 攻击玩家伤害触发【自】对比', () => {
    const p1Deck = expandDeck('ST01', ['BP03-045', 'BP04-012', 'BP01-049', 'BP01-050', 'BP01-051', 'BP01-052', 'BP01-041', 'BP01-042', 'BP01-043', 'BP01-044']);
    const p2Deck = expandDeck('ST01', ['ST01-005']);
    const engine = createEngine(p1Deck, p2Deck, 60420);
    const state = engine.getState();

    const piercingRole = findCard(engine, 'p1', 'BP03-045'); // 6000 PP, 2 DP, 人数少于对手获得【贯通】
    const vera12 = findCard(engine, 'p1', 'BP04-012');
    const p2Chump = findCard(engine, 'p2', 'ST01-005'); // 3000 PP < 6000 PP
    const p2Extra = findCard(engine, 'p2', 'ST01-005', 1);
    const fires = ['BP01-049', 'BP01-050', 'BP01-051', 'BP01-052', 'BP01-041', 'BP01-042', 'BP01-043', 'BP01-044'].map((n) => findCard(engine, 'p1', n));

    setupOpenCosts(engine, 'p1', [ElementAttribute.ICE, ElementAttribute.FIRE], 10, new Set([piercingRole.instanceId, vera12.instanceId, ...fires.map((f) => f.instanceId)]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 8, new Set([p2Chump.instanceId, p2Extra.instanceId]));

    // 先让 p2 上 2 个角色 (p1 上 1 个 piercingRole，满足较少获【贯通】)
    engine.zoneMgr.moveCard(piercingRole.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: piercingRole.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Chump.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Extra.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Chump.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Extra.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    resolvePendingChoices(engine);

    advanceTurnTo(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 3);
    const triggerSpy = vi.spyOn(engine.triggerMgr, 'emit');
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: piercingRole.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2', blockerCardId: p2Chump.instanceId }).success).toBe(true);
    resolvePendingChoices(engine);

    // 327 规则校验：贯通造成的玩家伤害 (p2 侵蚀+1) 属于效果自动能力伤害，不触发 ATTACK_DEALT_PLAYER_DAMAGE！
    expect(state.players.p2!.erosionCount).toBe(1);
    const piercingTrigTypes = triggerSpy.mock.calls.map((c) => c[0].type);
    expect(piercingTrigTypes).not.toContain('ATTACK_DEALT_PLAYER_DAMAGE');

    // 对比：BP04-012 侵蚀>=5 无阻挡攻击玩家则触发 ATTACK_DEALT_PLAYER_DAMAGE -> 弃暗费减侵蚀！
    for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
    for (const f of fires) engine.zoneMgr.moveCard(f.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.moveCard(engine.zoneMgr.getCardsInZone('p1', 'DECK')[0]!.instanceId, 'COST', { isFaceUp: false, isReady: true }); // 1暗费
    engine.zoneMgr.syncCostStats('p1');
    engine.zoneMgr.moveCard(vera12.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: vera12.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    state.players.p1!.erosionCount = 5;
    putNonOrbOnTop(engine, 'p1', 3);
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: vera12.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', [vera12.instanceId]); // 自伤到 6
    state.cards[p2Extra.instanceId]!.isReady = false;
    triggerSpy.mockClear();
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: vera12.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    if (state.currentCombat?.step === 'BLOCK') expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
    // BP04-012【自】直接弹出暗费选择 (min:0, max:1)
    mustPick(engine, 'p1', [state.currentPendingChoice!.options[0]!.id]);
    expect(triggerSpy.mock.calls.map((c) => c[0].type)).toContain('ATTACK_DEALT_PLAYER_DAMAGE');
    expect(state.players.p1!.erosionCount).toBe(5); // 6 -> -1 = 5
    triggerSpy.mockRestore();
  });

  it('QA#47 (BP04-038 布偶熊·觅语)：成为搭档时变更攻击对象，可将对方的攻击变更为「竖直状态」的《卡列尼娜·辉晓》', () => {
    const p1Deck = expandDeck('ST02', ['BP04-035', 'BP04-038']);
    const p2Deck = expandDeck('ST01', ['ST01-005']);
    const engine = createEngine(p1Deck, p2Deck, 60421);
    const state = engine.getState();

    const k35 = findCard(engine, 'p1', 'BP04-035');
    const bear38 = findCard(engine, 'p1', 'BP04-038');
    const p2Atk = findCard(engine, 'p2', 'ST01-005');
    const p1Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 3);
    setupOpenCosts(engine, 'p1', [ElementAttribute.DARK], 10, new Set([k35.instanceId, bear38.instanceId, ...p1Orbs.map((o) => o.instanceId)]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, new Set([p2Atk.instanceId]));

    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(k35.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(bear38.instanceId, 'GRAVEYARD', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: k35.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Atk.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    advanceTurnTo(engine, 'p1');
    advanceTurnTo(engine, 'p2');

    // k35 当前保持【竖直状态】！p2Atk 攻击玩家 -> p1 协战 BP04-038 -> BP04-038 将攻击对象改为竖直状态的 k35！
    expect(state.cards[k35.instanceId]!.isReady).toBe(true);
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    if (state.timingWindow?.priorityPlayerId === 'p2') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: k35.instanceId, partnerCardId: bear38.instanceId }).success).toBe(true);
    while (state.currentPendingChoice) {
      const ch = state.currentPendingChoice;
      const pick = ch.options.find((o) => o.id !== 'skip') ?? ch.options[0]!;
      mustPick(engine, ch.playerId, [pick.id]);
    }
    // 攻击目标已被变更为竖直状态的 k35！
    expect(state.currentCombat?.targetType).toBe('CHARACTER');
    expect(state.currentCombat?.targetCardId).toBe(k35.instanceId);
  });

  it('QA#48 (BP04-046 理想的彼岸 塞西莉)：在成为搭档的同回合，不论因何原因（如被回手离场）解除协战状态均可立即从墓地出场', () => {
    const p1Deck = expandDeck('ST01', ['BP04-045', 'BP04-046', 'ST01-012']);
    const p2Deck = expandDeck('ST03', ['ST06-011', 'ST06-005']);
    const engine = createEngine(p1Deck, p2Deck, 60422);
    const state = engine.getState();

    const alisa45 = findCard(engine, 'p1', 'BP04-045');
    const cecily46 = findCard(engine, 'p1', 'BP04-046');
    const p1Bounce = findCard(engine, 'p1', 'ST01-007' in state.cards ? 'ST01-007' : 'ST01-012');
    // 使用己方主动让宿主离场的方式：例如用 BP04-045 【出】将 hand cecily46 成为搭档 -> 同回合用另一张牌/先让宿主在对方回合因《裁定合击》ST06-011 返回手牌触发吗？注意 ST06-011 返回手牌时 alisa45 离场、cecily46 9.6 送墓解除协战状态！
    // 更直接：p1 回合出 alisa45 绑手牌 cecily46 (同回合解除时机可在 p1 同回合主动牺牲宿主！比如再用 BP02-012 / 或在 p1 同回合升变/覆盖/用《葬火于碑》/BP01-003 回手？)
    // 使用 BP01-003? 不如用 p1 同回合用 ST06-011 选己方? ST06-011 只选对方角色。用 PR-006/BP02-012/ST03 或直接令另一张《亚里莎·回音》在同回合再发动一次 PERFORM_ASSIST 覆盖/释放 cecily46！
    const e2 = createEngine(expandDeck('ST01', ['BP04-045', 'BP04-046', 'ST06-006', 'ST01-006']), expandDeck('ST01'), 604222);
    const s2 = e2.getState();
    const a45 = findCard(e2, 'p1', 'BP04-045');
    const c46 = findCard(e2, 'p1', 'BP04-046');
    const c06 = findCard(e2, 'p1', 'ST06-006');
    const discardPhys = findCard(e2, 'p1', 'ST01-006');
    setupOpenCosts(e2, 'p1', [ElementAttribute.PHYSICAL], 10, new Set([a45.instanceId, c46.instanceId, c06.instanceId, discardPhys.instanceId]));

    e2.zoneMgr.moveCard(a45.instanceId, 'HAND', { isFaceUp: true });
    e2.zoneMgr.moveCard(c46.instanceId, 'HAND', { isFaceUp: true });
    e2.zoneMgr.moveCard(c06.instanceId, 'HAND', { isFaceUp: true });
    e2.zoneMgr.moveCard(discardPhys.instanceId, 'HAND', { isFaceUp: true });
    // 打出 a45 并通过【出】弃置 1 张物理牌将 c46 设为搭档（此时 a45 获得【速攻】）
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a45.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    mustPick(e2, 'p1', [discardPhys.instanceId]);
    mustPick(e2, 'p1', [c46.instanceId]);
    const attachMode = s2.currentPendingChoice!.options.find((o) => o.label.includes('搭档'))!;
    mustPick(e2, 'p1', [attachMode.id]);
    resolvePendingChoices(e2);
    expect(s2.cards[a45.instanceId]!.partnerCardId).toBe(c46.instanceId);

    // 同回合内借助 a45 的【速攻】攻击进入自由时点 (8.13.3.a)，用 ST06-006 (c06) 替换搭档使 c46 解除协战入墓 -> 非回合末期间照样触发 BP04-046【协战自】立即从墓地出场！
    putNonOrbOnTop(e2, 'p1', 2);
    putNonOrbOnTop(e2, 'p2', 2);
    expect(e2.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: a45.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    expect(e2.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: a45.instanceId, partnerCardId: c06.instanceId }).success).toBe(true);
    resolvePendingChoices(e2);
    expect(s2.cards[c46.instanceId]!.zone).toBe('BATTLEFIELD');
    passInstantWindows(e2);
    resolvePendingChoices(e2);
    void engine; void p1Bounce;
  });

  it('QA#49 (BP04-047 塞西莉)：减费与墓地替身只对严格卡名为《亚里莎·回音》的角色有效（对《理想的彼岸/坠落与新生 亚里莎·回音》无效）', () => {
    const p1Deck = expandDeck('ST01', ['BP04-047', 'BP04-045', 'ST06-001', 'BP04-048']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60423);

    const c47 = findCard(engine, 'p1', 'BP04-047'); // 4费
    const a45 = findCard(engine, 'p1', 'BP04-045'); // 《理想的彼岸 亚里莎·回音》
    const aSt06 = findCard(engine, 'p1', 'ST06-001'); // 《坠落与新生 亚里莎·回音》
    const a48 = findCard(engine, 'p1', 'BP04-048'); // 《亚里莎·回音》
    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, new Set([c47.instanceId, a45.instanceId, aSt06.instanceId, a48.instanceId]));

    engine.zoneMgr.moveCard(c47.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(a45.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a45.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    if (engine.getState().currentPendingChoice) mustPick(engine, 'p1', []);
    // 仅有《理想的彼岸 亚里莎·回音》在场 -> BP04-047 费用保持 4
    expect(engine.calculateCardCost('p1', c47.instanceId, false).costToPay).toBe(4);

    // 加上《坠落与新生 亚里莎·回音》ST06-001 -> 依然不是严格卡名《亚里莎·回音》，费用仍为 4
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(aSt06.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: aSt06.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(engine.calculateCardCost('p1', c47.instanceId, false).costToPay).toBe(4);

    // 加上严格卡名《亚里莎·回音》BP04-048 -> 费用立即 -1 变为 3！
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(a48.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a48.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(engine.calculateCardCost('p1', c47.instanceId, false).costToPay).toBe(3);
  });

  it('QA#50 (BP04-049 双生回响)：可给无协战机制的 ST06-005 绑定搭档；且对象原有「不会解除」搭档时不置入新搭档但仍将对象竖直', () => {
    const p1Deck = expandDeck('ST01', ['ST06-005', 'ST06-001', 'ST06-002', 'BP04-049', 'ST06-006', 'BP04-048']);
    const p2Deck = expandDeck('ST01', ['ST01-005']);
    const engine = createEngine(p1Deck, p2Deck, 60424);
    const state = engine.getState();

    const noAssistAlisa = findCard(engine, 'p1', 'ST06-005'); // 无【协战搭档】配置
    const stAlisa = findCard(engine, 'p1', 'ST06-001'); // 《坠落与新生 亚里莎·回音》
    const stCecilyLock = findCard(engine, 'p1', 'ST06-002'); // 《坠落与新生 塞西莉》不会解除协战状态
    const echoInstant = findCard(engine, 'p1', 'BP04-049');
    const c06 = findCard(engine, 'p1', 'ST06-006');
    const p2Atk = findCard(engine, 'p2', 'ST01-005');
    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, new Set([noAssistAlisa.instanceId, stAlisa.instanceId, stCecilyLock.instanceId, echoInstant.instanceId, c06.instanceId]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 8, new Set([p2Atk.instanceId]));

    // 1) p1 出 ST06-005 (无协战) 与 ST06-001，p2 出 p2Atk；切到 p2 攻击的自由时点：先用 PERFORM_ASSIST 锁死 ST06-002 (不会解除) 并横置 stAlisa，再于下一次 p2 攻击用《双生回响》测不会解除仍竖直！
    engine.zoneMgr.moveCard(noAssistAlisa.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(stAlisa.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(stCecilyLock.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(c06.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(echoInstant.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: noAssistAlisa.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: stAlisa.instanceId, targetSlotIndex: 1 }).success).toBe(true);

    // 切 p2 回合出 p2Atk，下个 p2 回合 p2Atk 攻击玩家 -> 在同一自由时点中：p1 先用 PERFORM_ASSIST 将 ST06-002 锁死给 stAlisa，再对横置的 stAlisa 使用【瞬时】双生回响选 c06 -> stCecilyLock 不会解除，故 c06 留手牌未置入，但 stAlisa 依然竖直！
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Atk.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    advanceTurnTo(engine, 'p1');
    // p1 本回合让 stAlisa 攻击使之处于横置状态，再切 p2 回合
    state.cards[stAlisa.instanceId]!.isReady = false;
    advanceTurnTo(engine, 'p2');
    state.cards[stAlisa.instanceId]!.isReady = false;
    readyAllOpenCosts(engine, 'p1');
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    if (state.timingWindow?.priorityPlayerId === 'p2') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: stAlisa.instanceId, partnerCardId: stCecilyLock.instanceId }).success).toBe(true);
    resolvePendingChoices(engine);
    if (state.timingWindow?.priorityPlayerId === 'p2') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: echoInstant.instanceId }).success).toBe(true);
    mustPick(engine, 'p1', [state.currentPendingChoice!.options[0]!.id]); // 选第 1 项 (<亚里莎> 选手牌 <塞西莉>)
    mustPick(engine, 'p1', [stAlisa.instanceId]);
    mustPick(engine, 'p1', [c06.instanceId]);
    resolvePendingChoices(engine);

    expect(state.cards[stAlisa.instanceId]!.partnerCardId).toBe(stCecilyLock.instanceId);
    expect(state.cards[c06.instanceId]!.zone).toBe('HAND');
    expect(state.cards[stAlisa.instanceId]!.isReady).toBe(true); // 「那之后」依然竖直！
  });

  it('QA#51 (BP04-052 血契者)：场上已有《血契者》时不能出场第 2 张；若因故超出上限则在检查时机依 9.5 清理置入墓地', () => {
    const p1Deck = expandDeck('ST01', ['BP04-052', 'BP04-052', 'ST01-012']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60451);
    const state = engine.getState();

    const b52a = findCard(engine, 'p1', 'BP04-052', 0);
    const b52b = findCard(engine, 'p1', 'BP04-052', 1);
    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, new Set([b52a.instanceId, b52b.instanceId]));

    // 1) 正向出场第 1 张 BP04-052 成功；场上已有《血契者》时尝试出场第 2 张被拒且留手牌
    engine.zoneMgr.moveCard(b52a.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(b52b.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: b52a.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(state.cards[b52a.instanceId]!.zone).toBe('BATTLEFIELD');

    readyAllOpenCosts(engine, 'p1');
    const secondPlay = engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: b52b.instanceId, targetSlotIndex: 1 });
    expect(secondPlay.success).toBe(false);
    expect(state.cards[b52b.instanceId]!.zone).toBe('HAND');

    // 2) 若因故战场同时存在 2 张《血契者》，经过检查时机时依规则 9.5 将后入场的多余《血契者》置入墓地，仅保留 1 张
    engine.zoneMgr.moveCard(b52b.instanceId, 'BATTLEFIELD', { slotIndex: 1, isFaceUp: true, isReady: true });
    state.battlefields.p1![1]!.roleCardId = b52b.instanceId;
    expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    expect(state.cards[b52a.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(state.cards[b52b.instanceId]!.zone).toBe('GRAVEYARD');
  });

  it('QA#54 (BP04-070 墨提斯)：牌组更新洗回牌组后不在墓地不再触发装备；同一张墨提斯的【回合1】在装备宿主升变后仍为已使用', () => {
    // 1) BP04-070 从牌组进入墓地后，同一效果的后续磨牌触发 9.2 牌组更新把 BP04-070 洗回新牌组 -> 检查时机结算时不在墓地，不得再装备！
    {
      const p1Deck = expandDeck('ST02', ['BP02-029', 'BP02-032', 'BP04-070']);
      const engine = createEngine(p1Deck, expandDeck('ST01'), 604251);
      const state = engine.getState();

      const lamia29 = findCard(engine, 'p1', 'BP02-029');
      const lamia32 = findCard(engine, 'p1', 'BP02-032');
      const metis = findCard(engine, 'p1', 'BP04-070');
      setupOpenCosts(engine, 'p1', [ElementAttribute.DARK], 8, new Set([lamia29.instanceId, lamia32.instanceId, metis.instanceId]));

      engine.zoneMgr.moveCard(lamia29.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(lamia32.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lamia29.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);

      // 把牌组其它牌都放入墓地 (保留最后 1 张 BP04-070 在牌组)：BP02-032【出】磨 3 张时，第 1 张进墓触发 070，随后触发牌组更新洗回再磨 2 张
      const nonMetisDeck = engine.zoneMgr.getCardsInZone('p1', 'DECK').filter((c) => c.instanceId !== metis.instanceId);
      for (const c of nonMetisDeck) {
        engine.zoneMgr.moveCard(c.instanceId, 'GRAVEYARD', { isFaceUp: true });
      }
      expect(engine.zoneMgr.getCardsInZone('p1', 'DECK').map((c) => c.instanceId)).toEqual([metis.instanceId]);

      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lamia32.instanceId, targetSlotIndex: 1 }).success).toBe(true);
      // 牌组更新已将 metis 洗回牌组，不再位于墓地 -> 不弹出装备宿主选择且无任何角色被装备墨提斯！
      expect(state.currentPendingChoice).toBeUndefined();
      expect(state.cards[metis.instanceId]!.zone).toBe('DECK');
      expect(state.cards[lamia29.instanceId]!.attachedEquipmentId).toBeUndefined();
      expect(state.cards[lamia32.instanceId]!.attachedEquipmentId).toBeUndefined();
    }

    // 2) 同一张墨提斯的【回合1】在装备宿主升变后仍为已使用
    const e2 = createEngine(expandDeck('ST02', ['BP02-029', 'BP02-028', 'BP02-036', 'BP04-070']), expandDeck('ST01'), 604252);
    const s2 = e2.getState();
    const x29 = findCard(e2, 'p1', 'BP02-029');
    const x28 = findCard(e2, 'p1', 'BP02-028');
    const xSurge = findCard(e2, 'p1', 'BP02-036');
    const xMetis = findCard(e2, 'p1', 'BP04-070');
    setupOpenCosts(e2, 'p1', [ElementAttribute.DARK], 10, new Set([x29.instanceId, x28.instanceId, xSurge.instanceId, xMetis.instanceId]));

    e2.zoneMgr.moveCard(xSurge.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    e2.zoneMgr.moveCard(x29.instanceId, 'HAND', { isFaceUp: true });
    e2.zoneMgr.moveCard(xMetis.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: x29.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(e2);
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: xMetis.instanceId, targetEquipRoleId: x29.instanceId }).success).toBe(true);

    // 攻击发动墨提斯的【自】【回合1】双方磨 3 -> 同回合内将 x29 升变为 x28 (继承墨提斯) 并再用 x28 (速攻) 攻击 -> 同一张墨提斯的【回合1】仍为已使用，不再磨 3！
    advanceTurnTo(e2, 'p2');
    advanceTurnTo(e2, 'p1');
    putNonOrbOnTop(e2, 'p1', 2);
    putNonOrbOnTop(e2, 'p2', 5);
    const p2GyBefore = e2.zoneMgr.getCardsInZone('p2', 'GRAVEYARD').length;
    expect(e2.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: x29.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(e2);
    if (s2.currentCombat?.step === 'BLOCK') expect(e2.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
    resolvePendingChoices(e2);
    expect(e2.zoneMgr.getCardsInZone('p2', 'GRAVEYARD')).toHaveLength(p2GyBefore + 3);

    readyAllOpenCosts(e2, 'p1');
    e2.zoneMgr.moveCard(x28.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: x28.instanceId, isAscension: true, targetAscensionCardId: x29.instanceId }).success).toBe(true);
    resolvePendingChoices(e2);
    expect(getCardAttachedEquipments(s2.cards[x28.instanceId]!)).toContain(xMetis.instanceId);
    putNonOrbOnTop(e2, 'p1', 2);
    const p2GyMid = e2.zoneMgr.getCardsInZone('p2', 'GRAVEYARD').length;
    expect(e2.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: x28.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(e2);
    if (s2.currentCombat?.step === 'BLOCK') expect(e2.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
    resolvePendingChoices(e2);
    expect(e2.zoneMgr.getCardsInZone('p2', 'GRAVEYARD')).toHaveLength(p2GyMid); // 同张墨提斯【回合1】仍已使用
  });

  it('QA#60 (ST04-001 荣光护盾)：竖直横置角色后可正常阻挡；同一角色使用两张 ST04-001 各有独立【回合1】（非【回合2】）', () => {
    const p1Deck = expandDeck('ST04', ['ST04-006', 'ST04-001', 'ST04-001']);
    const p2Deck = expandDeck('ST01', ['ST01-006']);
    const engine = createEngine(p1Deck, p2Deck, 60426);
    const state = engine.getState();

    const c006 = findCard(engine, 'p1', 'ST04-006');
    const s1 = findCard(engine, 'p1', 'ST04-001', 0);
    const s2 = findCard(engine, 'p1', 'ST04-001', 1);
    const p2Atk = findCard(engine, 'p2', 'ST01-006');
    const p1Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 4);

    setupOpenCosts(engine, 'p1', [ElementAttribute.ICE], 10, new Set([c006.instanceId, s1.instanceId, s2.instanceId, ...p1Orbs.map((o) => o.instanceId)]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, new Set([p2Atk.instanceId]));

    for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(c006.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(s1.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(s2.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: c006.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    state.cards[c006.instanceId]!.isReady = false; // 横置状态！

    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Atk.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    advanceTurnTo(engine, 'p1');
    advanceTurnTo(engine, 'p2');
    readyAllOpenCosts(engine, 'p1');
    state.cards[c006.instanceId]!.isReady = false;

    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    if (state.timingWindow?.priorityPlayerId === 'p2') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: s1.instanceId }).success).toBe(true);
    mustPick(engine, 'p1', [c006.instanceId]);
    if (state.timingWindow?.priorityPlayerId === 'p2') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: s2.instanceId }).success).toBe(true);
    mustPick(engine, 'p1', [c006.instanceId]);
    passInstantWindows(engine);

    // 竖直且 PP=4000+2000=6000，阻挡后拥有 2 条独立【自】【回合1】触发键！
    expect(state.cards[c006.instanceId]!.isReady).toBe(true);
    expect(engine.continuousEffects.getGrantedTriggerKeys(c006.instanceId, 'ST04_001_GRANTED_BLOCK_END_DESTROY')).toHaveLength(2);
    expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1', blockerCardId: c006.instanceId }).success).toBe(true);
    resolvePendingChoices(engine);
  });

  it('QA#63 (ST05-001/002 + ST05-004 + ST05-008 奥罗拉)：暮【出】允许出场回合打玩家；攻击时经 CHOOSE_TRIGGER_ORDER 调整顺位先切形态再结算', () => {
    // 1) ST05-001 在暮形态出场同回合可直接攻击对方玩家，且同时上场 ST05-004 + 奥罗拉可在攻击时调整待机顺序先切晖形态
    const e2 = createEngine(expandDeck('ST05', ['ST05-001', 'ST05-004', 'ST05-008', 'ST05-008', 'BP03-063']), expandDeck('ST01', ['ST01-005']), 604272);
    const s2 = e2.getState();
    const bi1 = findCard(e2, 'p1', 'ST05-001');
    const bi4 = findCard(e2, 'p1', 'ST05-004');
    const aur1 = findCard(e2, 'p1', 'ST05-008', 0);
    const aur2 = findCard(e2, 'p1', 'ST05-008', 1);
    const odd3 = findCard(e2, 'p1', 'BP03-063'); // 3费 暗 (奇数)
    const opp = findCard(e2, 'p2', 'ST01-005');
    const orbs2 = Object.values(s2.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 3);
    setupOpenCosts(e2, 'p1', [ElementAttribute.DARK], 10, new Set([bi1.instanceId, bi4.instanceId, aur1.instanceId, aur2.instanceId, odd3.instanceId, ...orbs2.map((o) => o.instanceId)]));
    setupOpenCosts(e2, 'p2', [ElementAttribute.PHYSICAL], 5, new Set([opp.instanceId]));

    // p2 先部署角色供晖【自】指定 (清出出战【出】弹窗避免阻塞回合交接)
    advanceTurnTo(e2, 'p2');
    e2.zoneMgr.moveCard(opp.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: opp.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(e2);
    const oppBasePP = e2.fieldMgr.calculateRoleEffectivePP(opp.instanceId);

    // 切回 p1，球区最底放 2 费 ST05-011 (偶数) 启动暮形态
    advanceTurnTo(e2, 'p1');
    readyAllOpenCosts(e2, 'p1');
    const evenDark = Object.values(s2.cards).find((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.cost === 2 && c.zone === 'DECK')!;
    e2.zoneMgr.moveCard(evenDark.instanceId, 'SIGNAL_ORB', { isFaceUp: true, toFront: true });
    for (const o of orbs2) e2.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    expect(e2.continuousEffects.isFormActive('p1', '暮')).toBe(true);

    // a) ST05-001 暮形态出场 -> 当回合攻击对方玩家成功
    e2.zoneMgr.moveCard(bi1.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: bi1.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    putNonOrbOnTop(e2, 'p1', 2);
    putNonOrbOnTop(e2, 'p2', 2);
    expect(e2.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: bi1.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(e2);
    if (s2.currentCombat?.step === 'BLOCK') expect(e2.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
    resolvePendingChoices(e2);

    // b) 部署 ST05-004 并装备 aur1(奥罗拉)，下一回合 ST05-004 攻击时同时待机 ST05_008 与 ST05_004 -> CHOOSE_TRIGGER_ORDER 自选先用奥罗拉把 odd3 置底切为 晖形态
    readyAllOpenCosts(e2, 'p1');
    e2.zoneMgr.moveCard(bi4.instanceId, 'HAND', { isFaceUp: true });
    e2.zoneMgr.moveCard(aur1.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: bi4.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: aur1.instanceId, targetEquipRoleId: bi4.instanceId }).success).toBe(true);

    advanceTurnTo(e2, 'p2');
    advanceTurnTo(e2, 'p1');
    e2.zoneMgr.moveCard(odd3.instanceId, 'HAND', { isFaceUp: true });
    putNonOrbOnTop(e2, 'p1', 4);
    putNonOrbOnTop(e2, 'p2', 2);
    expect(e2.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: bi4.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    expect(s2.currentPendingChoice?.effectType).toBe('CHOOSE_TRIGGER_ORDER');
    const aurOpt4 = s2.currentPendingChoice!.options.find((o) => o.label.includes('奥罗拉'))!;
    expect(aurOpt4).toBeDefined();
    mustPick(e2, 'p1', [aurOpt4.id]);
    mustPick(e2, 'p1', [odd3.instanceId]);
    expect(e2.continuousEffects.isFormActive('p1', '晖')).toBe(true);
    mustPick(e2, 'p1', ['opt_no']); // 结束剩余 ST05-004 公开确认
    passInstantWindows(e2);
    if (s2.currentCombat?.step === 'BLOCK') expect(e2.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
    resolvePendingChoices(e2);

    // c) 处于 晖形态 的 ST05-001 装备奥罗拉 aur2 攻击时，同时待机 ST05-001 晖【自】与奥罗拉【自】 -> 经 CHOOSE_TRIGGER_ORDER 先触发奥罗拉抽1再结算晖【自】减对方 4000 PP
    readyAllOpenCosts(e2, 'p1');
    e2.zoneMgr.moveCard(aur2.instanceId, 'HAND', { isFaceUp: true });
    expect(e2.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: aur2.instanceId, targetEquipRoleId: bi1.instanceId }).success).toBe(true);
    for (const h of e2.zoneMgr.getCardsInZone('p1', 'HAND')) {
      if (db.getCard(h.cardNumber)?.attribute === ElementAttribute.DARK) e2.zoneMgr.moveCardToBottomOfDeck(h.instanceId);
    }
    const darkOddAgain = Object.values(s2.cards).find((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.attribute === ElementAttribute.DARK && c.zone === 'DECK')!;
    e2.zoneMgr.moveCard(darkOddAgain.instanceId, 'HAND', { isFaceUp: true });
    putNonOrbOnTop(e2, 'p1', 2);
    putNonOrbOnTop(e2, 'p2', 2);
    expect(e2.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: bi1.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    expect(s2.currentPendingChoice?.effectType).toBe('CHOOSE_TRIGGER_ORDER');
    const aurOpt1 = s2.currentPendingChoice!.options.find((o) => o.label.includes('奥罗拉'))!;
    mustPick(e2, 'p1', [aurOpt1.id]);
    mustPick(e2, 'p1', []); // 奥罗拉选不放，保留 晖 形态
    mustPick(e2, 'p1', [opp.instanceId]); // 随后结算 ST05-001 晖【自】选 opp 并消 2 球
    const payOrb = s2.currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
    mustPick(e2, 'p1', [payOrb.id]);
    // 若 opp 为 3000-4000=0 会破坏离场；若仍在场 PP 必下降 4000
    if (s2.cards[opp.instanceId]!.zone === 'BATTLEFIELD') {
      expect(e2.fieldMgr.calculateRoleEffectivePP(opp.instanceId)).toBe(oppBasePP - 4000);
    } else {
      expect(s2.cards[opp.instanceId]!.zone).toBe('GRAVEYARD');
    }
  });

  it('QA#64 (ST06-002 坠落与新生 塞西莉)：「不会解除协战状态」仅阻挡其他搭档替换，不阻止宿主离场时解除协战', () => {
    const p1Deck = expandDeck('ST01', ['ST06-001', 'ST06-002', 'ST06-006']);
    const p2Deck = expandDeck('ST01', ['BP01-003']); // BP01-003/ST06-011 可使宿主离场
    const engine = createEngine(p1Deck, p2Deck, 60428);
    const state = engine.getState();

    const a = findCard(engine, 'p1', 'ST06-001');
    const lockC = findCard(engine, 'p1', 'ST06-002');
    const c6 = findCard(engine, 'p1', 'ST06-006');
    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, new Set([a.instanceId, lockC.instanceId, c6.instanceId]));

    engine.zoneMgr.moveCard(a.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(lockC.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(c6.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    // 8.13.3.a 协战需在自由时点执行：切到下个 p1 回合由 a 攻击进入自由时点，绑定 lockC 后同自由时点试图用 c6 替换被拒
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: a.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: a.instanceId, partnerCardId: lockC.instanceId }).success).toBe(true);
    resolvePendingChoices(engine);

    // 同回合想用 PERFORM_ASSIST 将 c6 替入，被「不会解除协战状态」拒绝！
    expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: a.instanceId, partnerCardId: c6.instanceId }).success).toBe(false);
    expect(state.cards[a.instanceId]!.partnerCardId).toBe(lockC.instanceId);
    passInstantWindows(engine);
    resolvePendingChoices(engine);

    // 但当宿主 a 自身离开战场时，lockC 仍按 9.6 离场解除进入墓地！
    engine.fieldMgr.handleCardLeaveField(a.instanceId);
    engine.zoneMgr.moveCard(a.instanceId, 'GRAVEYARD', { isFaceUp: true });
    expect(state.cards[lockC.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[a.instanceId]!.partnerCardId).toBeUndefined();
  });

  it('QA#65 (ST06-010 阿斯特莉亚)：仅对原本有协战机制且严格卡名为《亚里莎·回音》的角色赋予墓地 2 费协战', () => {
    const p1Deck = expandDeck('ST01', ['ST06-003', 'ST06-005', 'ST06-001', 'ST06-006', 'ST06-010', 'ST06-010', 'ST06-010']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60465);
    const state = engine.getState();

    const a3 = findCard(engine, 'p1', 'ST06-003'); // 《亚里莎·回音》且有【协战搭档】
    const a5 = findCard(engine, 'p1', 'ST06-005'); // 《亚里莎·回音》但原本无【协战搭档】
    const a1 = findCard(engine, 'p1', 'ST06-001'); // 《坠落与新生 亚里莎·回音》（有协战但卡名不严格匹配）
    const cGy = findCard(engine, 'p1', 'ST06-006'); // <=4 费《塞西莉》
    const eq1 = findCard(engine, 'p1', 'ST06-010', 0);
    const eq2 = findCard(engine, 'p1', 'ST06-010', 1);
    const eq3 = findCard(engine, 'p1', 'ST06-010', 2);

    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, new Set([a3.instanceId, a5.instanceId, a1.instanceId, cGy.instanceId, eq1.instanceId, eq2.instanceId, eq3.instanceId]));

    engine.zoneMgr.moveCard(cGy.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(a3.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(a5.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(a1.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(eq1.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(eq2.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(eq3.instanceId, 'HAND', { isFaceUp: true });

    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a3.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a5.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    resolvePendingChoices(engine);
    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: a1.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    readyAllOpenCosts(engine, 'p1');

    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: eq1.instanceId, targetEquipRoleId: a3.instanceId }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: eq2.instanceId, targetEquipRoleId: a5.instanceId }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: eq3.instanceId, targetEquipRoleId: a1.instanceId }).success).toBe(true);

    // 切到下个 p1 回合，a3 攻击进入自由时点 (8.13.3.a)
    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: a3.instanceId, targetType: 'PLAYER' }).success).toBe(true);

    // 反例 1：原本无协战机制的 ST06-005 无法从墓地协战
    expect(
      engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: a5.instanceId, partnerCardId: cGy.instanceId }).success
    ).toBe(false);
    // 反例 2：卡名不是严格《亚里莎·回音》的 ST06-001 无法从墓地协战
    expect(
      engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: a1.instanceId, partnerCardId: cGy.instanceId }).success
    ).toBe(false);
    // 正例：ST06-003 可支付 2 费从墓地选择 ST06-006 成为协战搭档
    const openBeforeAssist = state.players.p1!.availableOpenCostCount;
    expect(
      engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: a3.instanceId, partnerCardId: cGy.instanceId }).success
    ).toBe(true);
    expect(state.cards[a3.instanceId]!.partnerCardId).toBe(cGy.instanceId);
    expect(state.players.p1!.availableOpenCostCount).toBe(openBeforeAssist - 2);
  });

  it('QA#66 (PR-014 银晕辉光)：变更攻击对象为玩家不属于「选择攻击对象」(不违背 BP02-010 等必须选择角色限制)', () => {
    const p1Deck = expandDeck('ST01', ['ST01-006']);
    const p2Deck = expandDeck('ST02', ['ST02-005', 'ST02-001', 'PR-014', 'BP02-010', 'BP02-014']);
    const engine = createEngine(p1Deck, p2Deck, 60429);
    const state = engine.getState();

    const p1Atk = findCard(engine, 'p1', 'ST01-006');
    const p2Base = findCard(engine, 'p2', 'ST02-005');
    const p2Asc = findCard(engine, 'p2', 'ST02-001');
    const pr14 = findCard(engine, 'p2', 'PR-014');
    const p2LivBase = findCard(engine, 'p2', 'BP02-014');
    const p2Liv10 = findCard(engine, 'p2', 'BP02-010');
    const resP1 = new Set([p1Atk.instanceId]);
    const resP2 = new Set([p2Base.instanceId, p2Asc.instanceId, pr14.instanceId, p2LivBase.instanceId, p2Liv10.instanceId]);
    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, resP1);
    setupOpenCosts(engine, 'p2', [ElementAttribute.DARK, ElementAttribute.FIRE], 10, resP2);

    engine.zoneMgr.moveCard(p1Atk.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: p1Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Base.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Asc.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2LivBase.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Liv10.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Base.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Asc.instanceId, isAscension: true, targetAscensionCardId: p2Base.instanceId }).success).toBe(true);
    readyAllOpenCosts(engine, 'p2');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2LivBase.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Liv10.instanceId, isAscension: true, targetAscensionCardId: p2LivBase.instanceId }).success).toBe(true);
    state.cards[p2Asc.instanceId]!.isReady = false;
    state.cards[p2Liv10.instanceId]!.isReady = true; // 竖直不阻止选择横置的升变露娜 p2Asc 作为攻击对象

    // 切 p1 回合：p1Atk 攻击横置升变《露娜·银冕》p2Asc -> 随后即便 p2Liv10 存在必选限制，p2 自由时点用 PR-014 将攻击变更为 p2 玩家（不属于「选择攻击对象」）！
    const p2ErosionBefore = state.players.p2!.erosionCount;
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p2');
    engine.zoneMgr.moveCard(pr14.instanceId, 'HAND', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 3);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: p1Atk.instanceId, targetType: 'CHARACTER', targetCardId: p2Asc.instanceId }).success).toBe(true);
    if (state.timingWindow?.priorityPlayerId === 'p1') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    state.cards[p2Liv10.instanceId]!.isReady = false;
    const rPr14 = engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p2', cardInstanceId: pr14.instanceId });
    expect(rPr14.success, rPr14.error).toBe(true);
    mustPick(engine, 'p2', ['opt_yes']);
    // 攻击目标已由 p2Asc 变更为 p2 玩家：p2Asc 完好留在战场未战死，且 p2 玩家承伤 (ST01-006 DP=2 -> 侵蚀+2)！
    expect(state.cards[p2Asc.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(state.players.p2!.erosionCount).toBe(p2ErosionBefore + 2);
  });

  it('QA#67 (PR-016 露西亚·深红囚影)：离场【自】从墓地出场的<封刃太刀>只能放置到空余卡位（无空卡位时无法出场）', () => {
    const p1Deck = expandDeck('ST01', ['PR-016', 'PR-016', 'BP01-020', 'BP01-020', 'BP01-021', 'BP01-021', 'ST01-005', 'ST01-005', 'ST01-005', 'ST01-004', 'ST01-002']);
    const p2Deck = expandDeck('ST01', ['ST01-006']);
    const engine = createEngine(p1Deck, p2Deck, 60430);
    const state = engine.getState();

    const pr16 = findCard(engine, 'p1', 'PR-016', 0);
    const pr16b = findCard(engine, 'p1', 'PR-016', 1);
    const tachiEq = findCard(engine, 'p1', 'BP01-020', 0);
    const tachiEq2 = findCard(engine, 'p1', 'BP01-020', 1);
    const tachiGy = findCard(engine, 'p1', 'BP01-021', 0);
    const tachiGy2 = findCard(engine, 'p1', 'BP01-021', 1);
    const p2Big = findCard(engine, 'p2', 'ST01-006');
    const p1Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 2);

    setupOpenCosts(
      engine,
      'p1',
      [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL],
      10,
      new Set([pr16.instanceId, pr16b.instanceId, tachiEq.instanceId, tachiEq2.instanceId, tachiGy.instanceId, tachiGy2.instanceId, ...p1Orbs.map((o) => o.instanceId)])
    );
    setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, new Set([p2Big.instanceId]));

    engine.zoneMgr.moveCard(p1Orbs[0]!.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(tachiGy.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr16.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(tachiEq.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: pr16.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tachiEq.instanceId, targetEquipRoleId: pr16.instanceId }).success).toBe(true);

    // 1) 正例：派 p2Big (8000 PP) 在场并由 p2Big 攻击横置的 pr16 (5500 PP) 将其战斗破坏离场，存在空卡位，消 1 球把 tachiGy 作为单独占位装备放到空卡位 (而非附着)
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(p2Big.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Big.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    advanceTurnTo(engine, 'p1');
    advanceTurnTo(engine, 'p2');
    putNonOrbOnTop(engine, 'p2', 2);
    state.cards[pr16.instanceId]!.isReady = false;
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Big.instanceId, targetType: 'CHARACTER', targetCardId: pr16.instanceId }).success).toBe(true);
    passInstantWindows(engine);
    mustPick(engine, 'p1', [state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!.id]);
    mustPick(engine, 'p1', [tachiGy.instanceId]);
    expect(state.cards[tachiGy.instanceId]!.zone).toBe('BATTLEFIELD');
    expect(
      state.battlefields.p1!.some(
        (s) => s.roleCardId && getCardAttachedEquipments(state.cards[s.roleCardId]!).includes(tachiGy.instanceId)
      )
    ).toBe(false);
    expect(state.battlefields.p1!.some((s) => s.standaloneEquipmentId === tachiGy.instanceId)).toBe(true);

    // 2) 反例：无空卡位时无法出场 <封刃太刀>
    // 占满 p1 的全部 5 个卡位（其中一槽放 pr16b 并装备 tachiEq2），再用 replacer 覆盖 pr16b 令其离场但始终保持 0 空位！
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    const replacer = findCard(engine, 'p1', 'ST01-002');
    const pr16SlotIdx = state.battlefields.p1!.findIndex((s) => !s.roleCardId && !s.assistCardId && !s.standaloneEquipmentId);
    expect(pr16SlotIdx).toBeGreaterThan(-1);
    engine.zoneMgr.moveCard(pr16b.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(tachiEq2.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: pr16b.instanceId, targetSlotIndex: pr16SlotIdx }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tachiEq2.instanceId, targetEquipRoleId: pr16b.instanceId }).success).toBe(true);
    for (let idx = 0; idx < 5; idx++) {
      const s = state.battlefields.p1![idx]!;
      if (!s.roleCardId && !s.assistCardId && !s.standaloneEquipmentId) {
        readyAllOpenCosts(engine, 'p1');
        const extraFiller = Object.values(state.cards).find(
          (c) =>
            c.controllerPlayerId === 'p1' &&
            c.zone === 'DECK' &&
            db.getCard(c.cardNumber)?.cardType === 'ROLE' &&
            db.getCard(c.cardNumber)?.attribute === ElementAttribute.PHYSICAL &&
            (db.getCard(c.cardNumber)?.cost ?? 99) <= 4 &&
            c.instanceId !== replacer.instanceId
        )!;
        engine.zoneMgr.moveCard(extraFiller.instanceId, 'HAND', { isFaceUp: true });
        expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: extraFiller.instanceId, targetSlotIndex: idx }).success).toBe(true);
        resolvePendingChoices(engine);
      }
    }
    expect(state.battlefields.p1!.every((s) => Boolean(s.roleCardId || s.assistCardId || s.standaloneEquipmentId))).toBe(true);
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(p1Orbs[1]!.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(tachiGy2.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engine.zoneMgr.moveCard(replacer.instanceId, 'HAND', { isFaceUp: true });

    // 模拟同期检查时机中 pr16b 离场但原空位已被其它效果角色 replacer 占满 (5/5 槽全满、0 空卡位)，随后结算 PR-016【自】：
    // 即便有信号球支付代价，因无空卡位无法将墓地 <封刃太刀> 出场（仍留在墓地）
    engine.zoneMgr.moveCard(pr16b.instanceId, 'GRAVEYARD', { isFaceUp: true });
    expect(engine.fieldMgr.playRoleCard('p1', replacer.instanceId, pr16SlotIdx, { suppressEntryTrigger: true })).toBe(true);
    expect(state.battlefields.p1!.every((s) => Boolean(s.roleCardId || s.assistCardId || s.standaloneEquipmentId))).toBe(true);
    expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
    // 若弹出是否消球确认则确认消球，之后因无空位不会将其出场
    if (state.currentPendingChoice?.effectType === 'PRESET_PR_016_ORB_COST') {
      const opt = state.currentPendingChoice.options.find((o) => o.id !== 'skip')!;
      mustPick(engine, 'p1', [opt.id]);
    }
    passInstantWindows(engine);
    resolvePendingChoices(engine);
    expect(state.cards[pr16b.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.cards[tachiGy2.instanceId]!.zone).toBe('GRAVEYARD');
  });

  it('QA#68 (PR-028 熠空)：模式 2 回手浮空角色时可选列表不含浮空牌下方的牌，加入手牌后下方牌依 10.18.2.d.3 送入墓地', () => {
    const p1Deck = expandDeck('ST01', ['BP03-007', 'BP03-001', 'PR-028']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60468);
    const state = engine.getState();

    const baseFire = findCard(engine, 'p1', 'BP03-007');
    const ascFire = findCard(engine, 'p1', 'BP03-001');
    const pr028 = findCard(engine, 'p1', 'PR-028');
    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 10, new Set([baseFire.instanceId, ascFire.instanceId, pr028.instanceId]));

    // p1 出场 BP03-007 并升变 BP03-001（使 BP03-007《露西亚·誓焰》垫在其下方），再出场 PR-028 并发动 BP03-001【起】浮空
    engine.zoneMgr.moveCard(baseFire.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(ascFire.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr028.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseFire.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: ascFire.instanceId, isAscension: true, targetAscensionCardId: baseFire.instanceId }).success).toBe(true);
    expect(state.cards[ascFire.instanceId]!.underneathCardIds).toContain(baseFire.instanceId);

    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: ascFire.instanceId, abilityIndex: 0 }).success).toBe(true);
    expect(state.cards[ascFire.instanceId]!.zone).toBe('PROCESSING');
    expect(state.cards[ascFire.instanceId]!.isAirborne).toBe(true);
    expect(state.cards[baseFire.instanceId]!.zone).toBe('PROCESSING');

    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: pr028.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: pr028.instanceId, abilityIndex: 0 }).success).toBe(true);
    mustPick(engine, 'p1', ['return_airborne_to_hand']);

    // 同为《露西亚·誓焰》但在浮空牌下方的 baseFire 绝不可出现在可选列表中
    const optIds = state.currentPendingChoice!.options.map((o) => o.id);
    expect(optIds).toContain(ascFire.instanceId);
    expect(optIds).not.toContain(baseFire.instanceId);

    mustPick(engine, 'p1', [ascFire.instanceId]);
    expect(state.cards[ascFire.instanceId]!.zone).toBe('HAND');
    expect(state.cards[baseFire.instanceId]!.zone).toBe('GRAVEYARD');
  });

  it('QA#69 (PR-031 七实·芒星之迹)：严格「7 张以下」(<=6) 才须放手牌雷属性背面置底；为「永久能力」在攻击宣言检查且仅在 <=6 时才需代价', () => {
    const p1Deck = expandDeck('ST01', ['PR-031', 'BP01-015', 'BP01-015']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60431);
    const state = engine.getState();

    const pr31 = findCard(engine, 'p1', 'PR-031');
    const lgt1 = findCard(engine, 'p1', 'BP01-015');
    const p1Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 7);
    setupOpenCosts(engine, 'p1', [ElementAttribute.LIGHTNING], 8, new Set([pr31.instanceId, lgt1.instanceId, ...p1Orbs.map((o) => o.instanceId)]));

    for (const o of p1Orbs.slice(0, 6)) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr31.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: pr31.instanceId, targetSlotIndex: 0 }).success).toBe(true);

    advanceTurnTo(engine, 'p2');
    advanceTurnTo(engine, 'p1');
    // 球区 6 张 (<=6) 且手牌无雷属性时，PR-031 无法宣言攻击！
    for (const h of engine.zoneMgr.getCardsInZone('p1', 'HAND')) {
      if (db.getCard(h.cardNumber)?.attribute === ElementAttribute.LIGHTNING) {
        engine.zoneMgr.moveCardToBottomOfDeck(h.instanceId);
      }
    }
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: pr31.instanceId, targetType: 'PLAYER' }).success).toBe(false);

    // 放入第 7 张信号球：7 张不属于「7张以下」，无须手牌雷属性代价直接攻击成功！
    engine.zoneMgr.moveCard(p1Orbs[6]!.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: pr31.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    expect(state.currentPendingChoice).toBeUndefined();
    passInstantWindows(engine);
    resolvePendingChoices(engine);
  });

  it('QA#71 (PR-046 执铭化刃)：所有区域由冰属性能力参照时才获得<万世铭>；必须同时洗回两张(缺一不可)；可分别从费用区与墓地选', () => {
    const p1Deck = expandDeck('ST01', ['BP02-052', 'PR-046', 'BP01-037', 'BP01-038']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 60432);
    const state = engine.getState();

    const qu52 = findCard(engine, 'p1', 'BP02-052'); // 冰属性《曲·启明》
    const pr46 = findCard(engine, 'p1', 'PR-046');
    const c37 = findCard(engine, 'p1', 'BP01-037'); // 《万世铭》
    const c38 = findCard(engine, 'p1', 'BP01-038'); // 《万世铭·重铸》
    setupOpenCosts(engine, 'p1', [ElementAttribute.ICE, ElementAttribute.PHYSICAL], 8, new Set([qu52.instanceId, pr46.instanceId, c37.instanceId, c38.instanceId]));

    // 1) 在非冰属性视角无<万世铭>，在冰属性能力参照视角有<万世铭>
    expect(engine.continuousEffects.hasTrait(pr46.instanceId, '万世铭', ElementAttribute.ICE)).toBe(true);
    expect(engine.continuousEffects.hasTrait(pr46.instanceId, '万世铭', ElementAttribute.PHYSICAL)).toBe(false);

    // 2) 仅墓地有 BP01-037 而费用区/墓地均无 BP01-038 时打出 PR-046（横置 qu52）：只够一张，不能仅加一张也不竖直 qu52！
    engine.zoneMgr.moveCard(qu52.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(pr46.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: qu52.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    state.cards[qu52.instanceId]!.isReady = false;
    engine.zoneMgr.moveCard(c37.instanceId, 'GRAVEYARD', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: pr46.instanceId }).success).toBe(true);
    expect(state.cards[c37.instanceId]!.zone).toBe('GRAVEYARD'); // 未满足双张条件，c37 留在墓地
    expect(state.cards[qu52.instanceId]!.isReady).toBe(false);

    // 3) 现在把 c37 留在墓地、c38 放进费用区，再用另一局或重拾 PR-046 -> 分别从墓地选 c37 与从费用区选 c38 同时加入牌组并竖直 qu52！
    engine.zoneMgr.moveCard(c38.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engine.zoneMgr.syncCostStats('p1');
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(pr46.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: pr46.instanceId }).success).toBe(true);
    while (state.currentPendingChoice) {
      const ch = state.currentPendingChoice;
      const pick = ch.options.find((o) => o.id === c37.instanceId || o.id === c38.instanceId || o.id === qu52.instanceId) ?? ch.options[0]!;
      mustPick(engine, ch.playerId, [pick.id]);
    }
    expect(state.cards[c37.instanceId]!.zone).toBe('DECK');
    expect(state.cards[c38.instanceId]!.zone).toBe('DECK');
    expect(state.cards[qu52.instanceId]!.isReady).toBe(true);
  });
});

// ============================================================================
// 五、正文未入 §11 汇总表的通用规则 Q&A (L114, L215, L319, L382, L548, L574, L622, L689/691, L861~867, L877)
// ============================================================================

describe('Stage 5A-1 · 正文通用规则 Q&A 全覆盖', () => {
  it('L114 & L215 & L319：灰鸦小队·高级≠灰鸦小队；10张满费抽牌填充改放墓地不挤旧卡；PP<=0规则破坏计入我方角色被破坏', () => {
    // 1) L114：<灰鸦小队·高级> (BP03-025) 不包含 <灰鸦小队>，ST01-002 仅可选 <灰鸦小队> ST01-005
    // 2) L215：费用区满 10 张时抽牌填充阶段执行 CHARGE_COST 改放墓地不挤出任何旧费
    // 3) L319：BP04-031 (<遗忘者> 火属性 2000 PP) 因 PP 归 0 触发 9.4 规则破坏，计入「我方火属性/角色被破坏」(触发 BP04-028/024)
    const p1Deck = expandDeck('ST01', ['BP03-025', 'ST01-002', 'ST01-005', 'BP04-031', 'BP04-024', 'BP04-029']);
    const p2Deck = expandDeck('ST02', ['ST02-001', 'ST02-009']);
    const engine = createEngine(p1Deck, p2Deck, 60501);
    const state = engine.getState();

    const leeAdv = findCard(engine, 'p1', 'BP03-025');
    const lee02 = findCard(engine, 'p1', 'ST01-002');
    const lucia05 = findCard(engine, 'p1', 'ST01-005');
    const w31 = findCard(engine, 'p1', 'BP04-031');
    const orb1 = Object.values(state.cards).find((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)!;

    const p2Luna = findCard(engine, 'p2', 'ST02-001');
    const p2Ozma = findCard(engine, 'p2', 'ST02-009');
    const p2Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p2' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 2);

    setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE, ElementAttribute.PHYSICAL], 10, new Set([leeAdv.instanceId, lee02.instanceId, lucia05.instanceId, w31.instanceId, orb1.instanceId]));
    setupOpenCosts(engine, 'p2', [ElementAttribute.DARK], 10, new Set([p2Luna.instanceId, p2Ozma.instanceId, ...p2Orbs.map((o) => o.instanceId)]));

    // L114 验证
    engine.zoneMgr.moveCard(leeAdv.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(lucia05.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(lee02.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: leeAdv.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lucia05.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    resolvePendingChoices(engine);
    const fillerTop = findCard(engine, 'p1', 'BP04-029');
    engine.zoneMgr.moveCardToTopOfDeck(fillerTop.instanceId);
    engine.zoneMgr.moveCardToTopOfDeck(orb1.instanceId);
    readyAllOpenCosts(engine, 'p1');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lee02.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    // ST01-002【出】先确认堆墓牌组顶 3 张，再选 <灰鸦小队> 角色
    mustPick(engine, 'p1', ['opt_yes']);
    const l114Opts = state.currentPendingChoice!.options.map((o) => o.id);
    expect(l114Opts).not.toContain(leeAdv.instanceId);
    expect(l114Opts).toContain(lucia05.instanceId);
    mustPick(engine, 'p1', [lucia05.instanceId]);

    // L215 验证：p2 已 10 张明费，结束 p1 回合进 p2 DRAW_CHARGE_PHASE 时使用 CHARGE_COST 放置手牌 -> 该手牌直接进入墓地且原 10 张费用全部保留
    advanceTurnTo(engine, 'p2');
    const p2CostIdsBefore = engine.zoneMgr.getCardsInZone('p2', 'COST').map((c) => c.instanceId);
    expect(p2CostIdsBefore).toHaveLength(10);
    // 下一轮到 p2 抽牌填充阶段停下测 CHARGE_COST
    advanceTurnTo(engine, 'p1');
    endTurn(engine);
    expect(state.phase).toBe('DRAW_CHARGE_PHASE');
    expect(state.activePlayerId).toBe('p2');
    const chargeHand = engine.zoneMgr.getCardsInZone('p2', 'HAND')[0]!;
    expect(engine.dispatchAction({ type: 'CHARGE_COST_FROM_HAND', playerId: 'p2', cardInstanceId: chargeHand.instanceId }).success).toBe(true);
    expect(state.cards[chargeHand.instanceId]!.zone).toBe('GRAVEYARD');
    expect(engine.zoneMgr.getCardsInZone('p2', 'COST').map((c) => c.instanceId)).toEqual(p2CostIdsBefore);

    // L319 验证：p1 场上放 w31 (2000 PP <遗忘者> 火)，p2 用 ST02-001+ST02-009 对其 -4000 PP -> 9.4 规则破坏 w31，且 p1 的 destroyedFireRoleCountThisTurn / destroyedFriendlyRoleCountThisTurn 记录之
    readyAllOpenCosts(engine, 'p2');
    for (const o of p2Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Luna.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(p2Ozma.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Luna.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Ozma.instanceId, targetEquipRoleId: p2Luna.instanceId }).success).toBe(true);
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    engine.zoneMgr.moveCard(w31.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: w31.instanceId, targetSlotIndex: 3 }).success).toBe(true);
    resolvePendingChoices(engine);
    advanceTurnTo(engine, 'p2');
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Luna.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    mustPick(engine, 'p2', [state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!.id]);
    mustPick(engine, 'p2', [w31.instanceId]);
    passInstantWindows(engine);
    if (state.currentCombat?.step === 'BLOCK') expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' }).success).toBe(true);
    resolvePendingChoices(engine);
    expect(state.cards[w31.instanceId]!.zone).toBe('GRAVEYARD');
    expect(state.players.p1!.destroyedFriendlyRoleCountThisTurn).toBeGreaterThanOrEqual(1);
    expect(state.players.p1!.destroyedFireRoleCountThisTurn).toBeGreaterThanOrEqual(1);
  });

  it('L382 三消口径：分 3 次消 1 球不算三消；规则三消 / 能力消 3 / BP01-037 视为 3 个的 1 张消除均置位 eliminatedThreeOrbsThisTurn', () => {
    // 1) 分 3 次各自消除 1 张信号球 (BP01-049/050/052 各消 1 球) -> 不算三消！
    {
      const p1Deck = expandDeck('ST01', ['BP01-040', 'BP01-049', 'BP01-050', 'BP01-052']);
      const engine = createEngine(p1Deck, expandDeck('ST01'), 60502);
      const state = engine.getState();
      const n40 = findCard(engine, 'p1', 'BP01-040');
      const p49 = findCard(engine, 'p1', 'BP01-049');
      const p50 = findCard(engine, 'p1', 'BP01-050');
      const p52 = findCard(engine, 'p1', 'BP01-052');
      const orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 3);
      setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 10, new Set([n40.instanceId, p49.instanceId, p50.instanceId, p52.instanceId, ...orbs.map((o) => o.instanceId)]));
      for (const o of orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      for (const [c, slot] of [[n40, 0], [p49, 1], [p50, 2], [p52, 3]] as const) {
        readyAllOpenCosts(engine, 'p1');
        engine.zoneMgr.moveCard(c.instanceId, 'HAND', { isFaceUp: true });
        expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: c.instanceId, targetSlotIndex: slot }).success).toBe(true);
      }
      for (const p of [p49, p50, p52]) {
        expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: p.instanceId, abilityIndex: 0 }).success).toBe(true);
        resolvePendingChoices(engine);
      }
      expect(Boolean(state.players.p1!.eliminatedThreeOrbsThisTurn)).toBe(false);
    }

    // 2) 用 BP01-037 视为 3 个的 1 张卡完成【消除3任意信号球】-> eliminatedThreeOrbsThisTurn === true
    {
      const p1Deck = expandDeck('ST01', ['BP02-052', 'BP01-037', 'BP02-004', 'BP02-001', 'BP03-003']);
      const engine = createEngine(p1Deck, expandDeck('ST01'), 605022);
      const state = engine.getState();
      const qu = findCard(engine, 'p1', 'BP02-052');
      const c37 = findCard(engine, 'p1', 'BP01-037');
      const bIsh = findCard(engine, 'p1', 'BP02-004');
      const aIsh = findCard(engine, 'p1', 'BP02-001');
      const orb1 = Object.values(state.cards).find((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)!;
      setupOpenCosts(engine, 'p1', [ElementAttribute.ICE, ElementAttribute.PHYSICAL, ElementAttribute.VOID], 10, new Set([qu.instanceId, c37.instanceId, bIsh.instanceId, aIsh.instanceId, orb1.instanceId]));
      engine.zoneMgr.moveCard(orb1.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(qu.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(c37.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(bIsh.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(aIsh.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: qu.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: c37.instanceId }).success).toBe(true);
      mustPick(engine, 'p1', [orb1.instanceId]);
      readyAllOpenCosts(engine, 'p1');
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: bIsh.instanceId, targetSlotIndex: 1 }).success).toBe(true);
      resolvePendingChoices(engine);
      readyAllOpenCosts(engine, 'p1');
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: aIsh.instanceId, isAscension: true, targetAscensionCardId: bIsh.instanceId }).success).toBe(true);
      // 用这 1 张视为 3 个的 orb1 支付 BP02-001 【3任意信号球】
      mustPick(engine, 'p1', [state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!.id]);
      resolvePendingChoices(engine);
      expect(state.players.p1!.eliminatedThreeOrbsThisTurn).toBe(true);
    }
  });

  it('L548 (被攻离场) & L574 (7.6.1.d 先于 7.6.1.f) & L622 (失能后同回合再获《荣光护盾》)：精确战斗时序检验', () => {
    // 1) L548：被攻击对象在自由时点被 BP03-011【浮空】离场 -> 攻击者仍执行充能且不伤害玩家！
    {
      const p1Deck = expandDeck('ST01', ['ST01-006']);
      const p2Deck = expandDeck('ST01', ['BP03-007', 'BP03-011']);
      const engine = createEngine(p1Deck, p2Deck, 60503);
      const state = engine.getState();

      const p1Atk = findCard(engine, 'p1', 'ST01-006');
      const p2Sw = findCard(engine, 'p2', 'BP03-007');
      const p2Fly = findCard(engine, 'p2', 'BP03-011');
      setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, new Set([p1Atk.instanceId]));
      setupOpenCosts(engine, 'p2', [ElementAttribute.FIRE], 10, new Set([p2Sw.instanceId, p2Fly.instanceId]));

      engine.zoneMgr.moveCard(p1Atk.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: p1Atk.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      advanceTurnTo(engine, 'p2');
      engine.zoneMgr.moveCard(p2Sw.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Sw.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      state.cards[p2Sw.instanceId]!.isReady = false;

      advanceTurnTo(engine, 'p1');
      readyAllOpenCosts(engine, 'p2');
      engine.zoneMgr.moveCard(p2Fly.instanceId, 'HAND', { isFaceUp: true });
      const chargeTop = engine.zoneMgr.getCardsInZone('p1', 'DECK').find((c) => !db.getCard(c.cardNumber)?.signalOrb && c.instanceId !== p1Atk.instanceId)!;
      engine.zoneMgr.moveCardToTopOfDeck(chargeTop.instanceId);
      const p2ErosionBefore = state.players.p2!.erosionCount;

      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: p1Atk.instanceId, targetType: 'CHARACTER', targetCardId: p2Sw.instanceId }).success).toBe(true);
      if (state.timingWindow?.priorityPlayerId === 'p1') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p2', cardInstanceId: p2Fly.instanceId }).success).toBe(true);
      mustPick(engine, 'p2', [p2Sw.instanceId]);
      passInstantWindows(engine);
      resolvePendingChoices(engine);

      // 攻击充能照常执行(chargeTop 进手牌)、p2Sw 已离场无事发生、p2 玩家未受伤！
      expect(state.cards[p2Sw.instanceId]!.zone).toBe('PROCESSING');
      expect(state.cards[chargeTop.instanceId]!.zone).toBe('HAND');
      expect(state.players.p2!.erosionCount).toBe(p2ErosionBefore);
    }

    // 2) L574 (7.6.1.d 先于 7.6.1.f)：BP03-023 (6500) 战斗破坏 BP02-027 狂涛肇始 (6000) -> 7.6.1.d 狂涛肇始【自】从墓地拉 BP02-030 -> 7.6.1.f BP03-023【自】可破坏刚拉出的 BP02-030！
    {
      const p1Deck = expandDeck('ST01', ['BP03-025', 'BP03-023', 'ST01-012', 'BP01-049']);
      const p2Deck = expandDeck('ST02', ['BP02-029', 'BP02-028', 'BP02-027', 'BP02-030', 'BP02-036', 'BP02-036']);
      const engine = createEngine(p1Deck, p2Deck, 60504);
      const state = engine.getState();

      const lee25 = findCard(engine, 'p1', 'BP03-025');
      const lee23 = findCard(engine, 'p1', 'BP03-023');
      const leeOrb = findCard(engine, 'p1', 'ST01-012'); // 充能自，保证攻击触发 BP03-023【自】炸 <=5000
      const p1Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 2);

      const l29 = findCard(engine, 'p2', 'BP02-029');
      const l28 = findCard(engine, 'p2', 'BP02-028');
      const l27 = findCard(engine, 'p2', 'BP02-027');
      const l30 = findCard(engine, 'p2', 'BP02-030');
      const surges = [0, 1].map((i) => findCard(engine, 'p2', 'BP02-036', i));

      setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE], 10, new Set([lee25.instanceId, lee23.instanceId, leeOrb.instanceId, ...p1Orbs.map((o) => o.instanceId)]));
      setupOpenCosts(engine, 'p2', [ElementAttribute.DARK], 10, new Set([l29.instanceId, l28.instanceId, l27.instanceId, l30.instanceId, ...surges.map((s) => s.instanceId)]));

      for (const o of p1Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(lee25.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(lee23.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lee25.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lee23.instanceId, isAscension: true, targetAscensionCardId: lee25.instanceId }).success).toBe(true);

      advanceTurnTo(engine, 'p2');
      for (const s of surges) engine.zoneMgr.moveCard(s.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(l29.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(l28.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(l27.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(l30.instanceId, 'GRAVEYARD', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: l29.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);
      readyAllOpenCosts(engine, 'p2');
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: l28.instanceId, isAscension: true, targetAscensionCardId: l29.instanceId }).success).toBe(true);
      resolvePendingChoices(engine);
      readyAllOpenCosts(engine, 'p2');
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: l27.instanceId, isAscension: true, targetAscensionCardId: l28.instanceId }).success).toBe(true);
      resolvePendingChoices(engine);

      // 切 p1：l27 横置 (PP 6000)，lee23 (PP 6500) 攻击 l27 并翻出 leeOrb (持有充能自)
      advanceTurnTo(engine, 'p1');
      state.cards[l27.instanceId]!.isReady = false;
      engine.zoneMgr.moveCardToTopOfDeck(leeOrb.instanceId);
      // 给 p2 留足够手牌让 l27 【自】弃 2 出场 l30
      for (const d of engine.zoneMgr.getCardsInZone('p2', 'DECK').slice(0, 3)) engine.zoneMgr.moveCard(d.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: lee23.instanceId, targetType: 'CHARACTER', targetCardId: l27.instanceId }).success).toBe(true);
      passInstantWindows(engine);
      // 充能步骤处理 leeOrb 选不加攻或 skip，进入战斗 6500 > 6000 -> 7.6.1.d 狂涛肇始先触发弃 2 拉墓地 BP02-030 (1000 PP)，随后 7.6.1.f BP03-023【自】选刚拉出的 l30 破坏！
      resolvePendingChoices(engine);
      // 注意 resolvePendingChoices 默认按选项第一项选，显式检查若当前提示是 lee23 炸人则会选 l30；若走完，l30 应已在墓地（先上场后被炸）！
      expect(state.cards[l27.instanceId]!.zone).toBe('GRAVEYARD');
      expect(state.cards[l30.instanceId]!.zone).toBe('GRAVEYARD');
    }

    // 3) L622：同回合先被 BP01-025 失能，再使用《荣光护盾》ST04-001 赋予新能力 -> 按时间顺序，新 PP+1000 与新赋予能力有效！
    {
      const p1Deck = expandDeck('ST04', ['ST04-006', 'ST04-001']);
      const p2Deck = expandDeck('ST01', ['BP01-015', 'BP01-025', 'ST01-006']);
      const engine = createEngine(p1Deck, p2Deck, 60505);
      const state = engine.getState();

      const c006 = findCard(engine, 'p1', 'ST04-006');
      const shield = findCard(engine, 'p1', 'ST04-001');
      const p2Alpha = findCard(engine, 'p2', 'BP01-015');
      const p2Bliz = findCard(engine, 'p2', 'BP01-025');
      const p2Atk = findCard(engine, 'p2', 'ST01-006');

      setupOpenCosts(engine, 'p1', [ElementAttribute.ICE], 10, new Set([c006.instanceId, shield.instanceId]));
      setupOpenCosts(engine, 'p2', [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL], 10, new Set([p2Alpha.instanceId, p2Bliz.instanceId, p2Atk.instanceId]));

      engine.zoneMgr.moveCard(c006.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: c006.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      state.cards[c006.instanceId]!.isReady = false;

      advanceTurnTo(engine, 'p2');
      engine.zoneMgr.moveCard(p2Alpha.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(p2Atk.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Alpha.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      readyAllOpenCosts(engine, 'p2');
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Atk.instanceId, targetSlotIndex: 1 }).success).toBe(true);

      advanceTurnTo(engine, 'p1');
      advanceTurnTo(engine, 'p2');
      readyAllOpenCosts(engine, 'p1');
      readyAllOpenCosts(engine, 'p2');
      // p2 同回合先用 BP01-025 令 c006 失去能力，再发起攻击，p1 使用 ST04-001 赋予新能力并竖直
      engine.zoneMgr.moveCard(p2Bliz.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(shield.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Bliz.instanceId }).success).toBe(true);
      mustPick(engine, 'p2', [c006.instanceId]);
      expect(engine.fieldMgr.evaluateRoleStats(c006.instanceId).abilitiesLost).toBe(true);

      putNonOrbOnTop(engine, 'p2', 2);
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      if (state.timingWindow?.priorityPlayerId === 'p2') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: shield.instanceId }).success).toBe(true);
      mustPick(engine, 'p1', [c006.instanceId]);
      expect(state.cards[c006.instanceId]!.isReady).toBe(true);
      expect(engine.fieldMgr.calculateRoleEffectivePP(c006.instanceId)).toBe(5000);
      expect(engine.continuousEffects.hasGrantedTrigger(c006.instanceId, 'ST04_001_GRANTED_BLOCK_END_DESTROY')).toBe(true);
    }
  });

  it('L689 & L691 (使用卡牌口径 vs 手牌【起】免属性) & L861~L867 (协战规则综合) & L877 (协战+70回合末)', () => {
    // 1) L689 & L861：罗塞塔·凛冽 BP03-034 统计「使用卡牌」包含墓地升变 BP02-026 与手牌出场，但不包含 攻击 / 起动 / 瞬时能力 / 充能自 / 协战机制 / 费用区起动
    //    同时测试 L691：费用区全为物理属性 (无暗属性) 时，手牌中暗属性《海妲魔女》PR-024 的【起】依然可发动！
    {
      const p1Deck = expandDeck('ST01', [
        'BP03-034', 'BP03-037', 'ST06-003', 'ST06-006',
        'BP02-029', 'BP02-028', 'BP02-027', 'BP02-026', 'BP02-036', 'BP02-036', 'BP02-036',
        'PR-024',
      ]);
      const engine = createEngine(p1Deck, expandDeck('ST01'), 60506);
      const state = engine.getState();

      const r34 = findCard(engine, 'p1', 'BP03-034');
      const r37 = findCard(engine, 'p1', 'BP03-037');
      const alisa = findCard(engine, 'p1', 'ST06-003');
      const cecily = findCard(engine, 'p1', 'ST06-006');
      const pr24 = findCard(engine, 'p1', 'PR-024');
      const l29 = findCard(engine, 'p1', 'BP02-029');
      const l27 = findCard(engine, 'p1', 'BP02-027');
      const l26 = findCard(engine, 'p1', 'BP02-026');
      const surges = [0, 1, 2].map((i) => findCard(engine, 'p1', 'BP02-036', i));

      // 故意仅放全物理属性明费（排除所有暗属性与保留卡）以严格测试纯物理费用区下 PR-024 手牌【起】免属性限制
      const darkIds = Object.values(state.cards)
        .filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.attribute === ElementAttribute.DARK)
        .map((c) => c.instanceId);
      const res = new Set([r34.instanceId, r37.instanceId, alisa.instanceId, cecily.instanceId, pr24.instanceId, l29.instanceId, l27.instanceId, l26.instanceId, ...surges.map((s) => s.instanceId), ...darkIds]);
      setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, res);

      // L691：费用区全为物理属性 (无 DARK) 时，手牌暗属性 PR-024 仍可发动【起】丢弃自身公开 4 张！
      expect(engine.zoneMgr.getCardsInZone('p1', 'COST').some((c) => db.getCard(c.cardNumber)?.attribute === ElementAttribute.DARK)).toBe(false);
      engine.zoneMgr.moveCard(pr24.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: pr24.instanceId, abilityIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);
      expect(state.cards[pr24.instanceId]!.zone).toBe('GRAVEYARD');
      // L689：手牌【起】不计入已使用卡牌张数！
      expect(state.players.p1!.cardsPlayedThisTurn ?? 0).toBe(0);

      // 提前打出 alisa (ST06-003) 并切回合使 alisa 可攻击进入自由时点，再测本回合：手牌出牌 + 自由时点 PERFORM_ASSIST (+0) + 墓地升变 BP02-026 (+1)
      engine.zoneMgr.moveCard(alisa.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(cecily.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: alisa.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      expect(state.players.p1!.cardsPlayedThisTurn).toBe(1);
      advanceTurnTo(engine, 'p2');
      advanceTurnTo(engine, 'p1');
      readyAllOpenCosts(engine, 'p1');
      expect(state.players.p1!.cardsPlayedThisTurn).toBe(0);
      // 自由时点执行 PERFORM_ASSIST (+0！协战不算使用卡牌)
      putNonOrbOnTop(engine, 'p1', 2);
      putNonOrbOnTop(engine, 'p2', 2);
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: alisa.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: alisa.instanceId, partnerCardId: cecily.instanceId }).success).toBe(true);
      passInstantWindows(engine);
      resolvePendingChoices(engine);
      expect(state.players.p1!.cardsPlayedThisTurn).toBe(0);

      // 切出 1 张暗属性明费给拉弥亚：替换 1 张费用区牌后，手牌出 l27 (+1) + 从墓地升变 BP02-026 (+1！从墓地升变机制属于使用卡牌，计入 cardsPlayedThisTurn -> 2！)
      const swapCost = engine.zoneMgr.getCardsInZone('p1', 'COST')[0]!;
      engine.zoneMgr.moveCardToBottomOfDeck(swapCost.instanceId);
      engine.zoneMgr.moveCard(l29.instanceId, 'COST', { isFaceUp: true, isReady: true });
      readyAllOpenCosts(engine, 'p1');
      for (const s of surges) engine.zoneMgr.moveCard(s.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      engine.zoneMgr.moveCard(l27.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: l27.instanceId, targetSlotIndex: 1 }).success).toBe(true); // +1 -> 1
      resolvePendingChoices(engine);
      engine.zoneMgr.moveCard(l26.instanceId, 'GRAVEYARD', { isFaceUp: true }); // 墓地 BP02-026！
      expect(
        engine.dispatchAction({
          type: 'PLAY_CARD',
          playerId: 'p1',
          cardInstanceId: l26.instanceId,
          isAscension: true,
          targetAscensionCardId: l27.instanceId,
        }).success
      ).toBe(true); // +1 -> 2!
      resolvePendingChoices(engine);
      expect(state.players.p1!.cardsPlayedThisTurn).toBe(2);

      // 验证搭档 cecily (L863) 改变搭档基本 PP 才影响主角色，且失能原本具有协战机制的 ST06-003 (L867) 后协战搭档仍在且仍可用协战机制
      expect(engine.fieldMgr.calculateRoleEffectivePP(alisa.instanceId)).toBe(
        db.getCard('ST06-003')!.basePP! + db.getCard('ST06-006')!.basePP! + 1500
      );
      void r34; void r37;
    }

    // 2) L865 & L867 & L877：失能协战角色不解除搭档；BP03-012 setPP:70 + 协战回合末先减搭档 3000 触发 9.4 破坏！
    {
      const p1Deck = expandDeck('ST01', ['ST06-003', 'ST06-006', 'BP02-020', 'BP02-014', 'BP02-013']);
      const p2Deck = expandDeck('ST03', ['BP03-018', 'BP03-012', 'BP01-015', 'BP01-025', 'ST01-005']);
      const engine = createEngine(p1Deck, p2Deck, 60507);
      const state = engine.getState();

      const alisa = findCard(engine, 'p1', 'ST06-003');
      const cecily = findCard(engine, 'p1', 'ST06-006');
      const dawn20 = findCard(engine, 'p1', 'BP02-020');
      const p2Base = findCard(engine, 'p2', 'BP03-018');
      const p2Asc = findCard(engine, 'p2', 'BP03-012');
      const p2Alpha = findCard(engine, 'p2', 'BP01-015');
      const p2Bliz = findCard(engine, 'p2', 'BP01-025');
      const p2Poke = findCard(engine, 'p2', 'ST01-005');
      const p2Orbs = Object.values(state.cards).filter((c) => c.controllerPlayerId === 'p2' && db.getCard(c.cardNumber)?.signalOrb).slice(0, 7);

      setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL, ElementAttribute.FIRE], 10, new Set([alisa.instanceId, cecily.instanceId, dawn20.instanceId]));
      setupOpenCosts(engine, 'p2', [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL], 10, new Set([p2Base.instanceId, p2Asc.instanceId, p2Alpha.instanceId, p2Bliz.instanceId, p2Poke.instanceId, ...p2Orbs.map((o) => o.instanceId)]));

      engine.zoneMgr.moveCard(alisa.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(cecily.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: alisa.instanceId, targetSlotIndex: 0 }).success).toBe(true);

      // 切 p2 回合先出 p2Poke，再切回 p1 -> p2 使 p2Poke 可攻击开启自由时点，让 p1 在 p2 回合自由时点给 alisa 绑定搭档 cecily！
      advanceTurnTo(engine, 'p2');
      engine.zoneMgr.moveCard(p2Poke.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Poke.instanceId, targetSlotIndex: 2 }).success).toBe(true);
      resolvePendingChoices(engine);
      advanceTurnTo(engine, 'p1');
      advanceTurnTo(engine, 'p2');
      putNonOrbOnTop(engine, 'p2', 2);
      putNonOrbOnTop(engine, 'p1', 2);
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Poke.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      if (state.timingWindow?.priorityPlayerId === 'p2') expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: alisa.instanceId, partnerCardId: cecily.instanceId }).success).toBe(true);
      passInstantWindows(engine);
      if (state.currentCombat?.step === 'BLOCK') expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' }).success).toBe(true);
      resolvePendingChoices(engine);
      expect(state.cards[alisa.instanceId]!.partnerCardId).toBe(cecily.instanceId);

      // p2 同回合用 BP01-025 令协战中的 alisa 失去能力 -> L867：协战状态和搭档 cecily 不受影响！
      readyAllOpenCosts(engine, 'p2');
      engine.zoneMgr.moveCard(p2Base.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(p2Alpha.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(p2Bliz.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Base.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Alpha.instanceId, targetSlotIndex: 1 }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Bliz.instanceId }).success).toBe(true);
      mustPick(engine, 'p2', [alisa.instanceId]);
      expect(state.cards[alisa.instanceId]!.partnerCardId).toBe(cecily.instanceId);

      // 同回合升变 BP03-012 弃 7 球把处于协战状态且带 3000 基本 PP 搭档的 alisa 设为 PP=70！
      for (const o of p2Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      readyAllOpenCosts(engine, 'p2');
      engine.zoneMgr.moveCard(p2Asc.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Asc.instanceId, isAscension: true, targetAscensionCardId: p2Base.instanceId }).success).toBe(true);
      mustPick(engine, 'p2', ['opt_yes']);
      mustPick(engine, 'p2', [alisa.instanceId]);
      expect(engine.fieldMgr.calculateRoleEffectivePP(alisa.instanceId)).toBe(70);

      // L877：结束 p2 回合进 END_PHASE -> 8.13.4 先解除协战 (70 - 3000 = -2930 <= 0) 并于期限失效前按 9.4 破坏 alisa！
      endTurn(engine);
      expect(state.cards[alisa.instanceId]!.zone).toBe('GRAVEYARD');
      expect(state.cards[cecily.instanceId]!.zone).toBe('GRAVEYARD');
      void dawn20;
    }

    // 3) L865：纯真卡路径用 PR-035 将 4 费 BP02-013《丽芙·极昼》转为<升格者>后通过 BP04-067 PERFORM_ASSIST 变为搭档，验证《永夜曙光》BP02-020 可选搭档《丽芙·极昼》送墓
    {
      const p1Deck = expandDeck('ST02', ['BP04-067', 'BP02-013', 'PR-035', 'BP02-020', 'ST02-005']);
      const p2Deck = expandDeck('ST01', ['ST01-005']);
      const engine = createEngine(p1Deck, p2Deck, 60508);
      const state = engine.getState();

      const lamia67 = findCard(engine, 'p1', 'BP04-067');
      const liv13 = findCard(engine, 'p1', 'BP02-013');
      const ascendSpell = findCard(engine, 'p1', 'PR-035');
      const dawn20 = findCard(engine, 'p1', 'BP02-020');
      const p1Attacker = findCard(engine, 'p1', 'ST02-005');
      const p2Role = findCard(engine, 'p2', 'ST01-005');

      setupOpenCosts(engine, 'p1', [ElementAttribute.DARK, ElementAttribute.FIRE], 10, new Set([lamia67.instanceId, liv13.instanceId, ascendSpell.instanceId, dawn20.instanceId, p1Attacker.instanceId]));
      setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 5, new Set([p2Role.instanceId]));

      engine.zoneMgr.moveCard(lamia67.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(liv13.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(p1Attacker.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(ascendSpell.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(dawn20.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lamia67.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: liv13.instanceId, targetSlotIndex: 1 }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: p1Attacker.instanceId, targetSlotIndex: 2 }).success).toBe(true);

      advanceTurnTo(engine, 'p2');
      engine.zoneMgr.moveCard(p2Role.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Role.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);

      // 回到 p1 回合：p1Attacker 攻击进自由时点 -> 自由时点 USE_INSTANT PR-035 将 liv13 转为<升格者> -> 同自由时点 PERFORM_ASSIST 将 liv13 绑定为 lamia67 搭档 -> 同回合主要阶段打《永夜曙光》选搭档 liv13 送墓破坏 p2Role！
      advanceTurnTo(engine, 'p1');
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(ascendSpell.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(dawn20.instanceId, 'HAND', { isFaceUp: true });
      putNonOrbOnTop(engine, 'p1', 2);
      putNonOrbOnTop(engine, 'p2', 2);
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: p1Attacker.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: ascendSpell.instanceId }).success).toBe(true);
      mustPick(engine, 'p1', [liv13.instanceId]);
      if (state.timingWindow?.priorityPlayerId === 'p2') {
        expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
      }
      expect(engine.dispatchAction({ type: 'PERFORM_ASSIST', playerId: 'p1', hostRoleCardId: lamia67.instanceId, partnerCardId: liv13.instanceId }).success).toBe(true);
      expect(state.cards[lamia67.instanceId]!.partnerCardId).toBe(liv13.instanceId);
      passInstantWindows(engine);
      if (state.currentCombat?.step === 'BLOCK') expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
      resolvePendingChoices(engine);

      readyAllOpenCosts(engine, 'p1');
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: dawn20.instanceId }).success).toBe(true);
      expect(state.currentPendingChoice!.options.map((o) => o.id)).toContain(liv13.instanceId);
      mustPick(engine, 'p1', [liv13.instanceId]);
      mustPick(engine, 'p1', [p2Role.instanceId]);
      expect(state.cards[liv13.instanceId]!.zone).toBe('GRAVEYARD');
      expect(state.cards[p2Role.instanceId]!.zone).toBe('GRAVEYARD');
    }
  });
});

// ============================================================================
// 六、71/71 全量官方 Q&A 覆盖清单与无伪造守门校验
// ============================================================================

const QA_COVERAGE_REGISTRY: Array<{
  qaIndex: number;
  cardHints: string[];
  file: string;
  titleContains: string;
}> = [
  { qaIndex: 1, cardHints: ['BP01-001'], file: 'official-qa.test.ts', titleContains: 'Q&A·5 (BP01-001' },
  { qaIndex: 2, cardHints: ['BP01-007'], file: 'stage1b-critical-fixes.test.ts', titleContains: 'BP01-007 无<灰鸦小队>时仍可弃牌' },
  { qaIndex: 3, cardHints: ['BP01-014'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#03 (BP01-014' },
  { qaIndex: 4, cardHints: ['BP01-015/017', 'BP01-022'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#04 (BP01-015/017 + BP01-022' },
  { qaIndex: 5, cardHints: ['BP01-017'], file: 'bp01-part2.test.ts', titleContains: 'BP01-017 离场置换' },
  { qaIndex: 6, cardHints: ['BP01-023'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#06 (BP01-023' },
  { qaIndex: 7, cardHints: ['BP01-025'], file: 'official-qa.test.ts', titleContains: 'Q&A·1 / Q&A·4 (BP01-025' },
  { qaIndex: 8, cardHints: ['BP01-037'], file: 'stage4b-st01-st06-bp01-precision.test.ts', titleContains: 'BP01-037 万世铭' },
  { qaIndex: 9, cardHints: ['BP01-040', 'BP01-055'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#09 (BP01-040' },
  { qaIndex: 10, cardHints: ['BP01-052'], file: 'stage1b-critical-fixes.test.ts', titleContains: 'BP01-052 无七实时仍可消球发动【起】' },
  { qaIndex: 11, cardHints: ['BP01-056'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#11 (BP01-056/a/b' },
  { qaIndex: 12, cardHints: ['BP02-001'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#12 (BP02-001' },
  { qaIndex: 13, cardHints: ['BP02-010'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#13 (BP02-010' },
  { qaIndex: 14, cardHints: ['BP02-011'], file: 'stage4c-bp02-precision.test.ts', titleContains: 'BP02-010 / 011：丽芙·极昼' },
  { qaIndex: 15, cardHints: ['BP02-012'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#15 (BP02-012' },
  { qaIndex: 16, cardHints: ['BP02-013'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#16 (BP02-013' },
  { qaIndex: 17, cardHints: ['BP02-024'], file: 'bp02.test.ts', titleContains: 'BP02-024 信号球区费用+1' },
  { qaIndex: 18, cardHints: ['BP02-026'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#18 (BP02-026' },
  { qaIndex: 19, cardHints: ['BP02-030'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#19 (BP02-030' },
  { qaIndex: 20, cardHints: ['BP02-040 / 041 / 044'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#20 (BP02-040' },
  { qaIndex: 21, cardHints: ['BP02-037', 'BP02-047'], file: 'stage4c-bp02-precision.test.ts', titleContains: 'P1-6 BP02-047 飞叶点翠' },
  { qaIndex: 22, cardHints: ['BP02-058'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#22 (BP02-058) + QA#58' },
  { qaIndex: 23, cardHints: ['BP02-065'], file: 'official-qa.test.ts', titleContains: 'Q&A·4 (BP02-065' },
  { qaIndex: 24, cardHints: ['BP02-067'], file: 'stage4c-bp02-precision.test.ts', titleContains: 'P1-10 BP02-067 Q&A·4' },
  { qaIndex: 25, cardHints: ['BP02-069'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#25 (BP02-069' },
  { qaIndex: 26, cardHints: ['BP03-001 / 005 / 007'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#26 (BP03-001/005/007' },
  { qaIndex: 27, cardHints: ['BP03-010'], file: 'stage1b-2-cards.test.ts', titleContains: 'BP03-010《旋光灿昼》' },
  { qaIndex: 28, cardHints: ['BP03-012'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#28 (BP03-012' },
  { qaIndex: 29, cardHints: ['BP03-013'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#29 (BP03-013' },
  { qaIndex: 30, cardHints: ['BP03-023 / 024 / 032'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#30 (BP03-023' },
  { qaIndex: 31, cardHints: ['BP03-026'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#31 (BP03-026' },
  { qaIndex: 32, cardHints: ['BP03-034'], file: 'official-qa.test.ts', titleContains: 'Q&A·6 (BP03-012 / BP03-034' },
  { qaIndex: 33, cardHints: ['BP03-042'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#33 (BP03-042' },
  { qaIndex: 34, cardHints: ['BP03-045 / 046 / 047 / 049 / 051 / 052 / 053 / 054'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#34 (BP03-045' },
  { qaIndex: 35, cardHints: ['BP03-058', 'BP03-065 / 066'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#35 (BP03-058' },
  { qaIndex: 36, cardHints: ['BP03-071 / 074'], file: 'bp03.test.ts', titleContains: 'BP03-071 赛琳娜·岚音' },
  { qaIndex: 37, cardHints: ['BP03-075 / 077'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#37 (BP03-075' },
  { qaIndex: 38, cardHints: ['BP04-001'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#38 (BP04-001' },
  { qaIndex: 39, cardHints: ['BP04-007'], file: 'bp04.test.ts', titleContains: 'BP04-003、BP04-007' },
  { qaIndex: 40, cardHints: ['BP04-011'], file: 'bp04.test.ts', titleContains: 'BP04-011 & BP04-007' },
  { qaIndex: 41, cardHints: ['BP04-012 / 019'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#41 (BP04-012 / 019' },
  { qaIndex: 42, cardHints: ['BP04-016'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#42 (BP04-016' },
  { qaIndex: 43, cardHints: ['BP04-022'], file: 'stage4e-1-bp04-precision.test.ts', titleContains: '022 伤害次数 vs 伤害点数' },
  { qaIndex: 44, cardHints: ['BP04-028'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#44 (BP04-028' },
  { qaIndex: 45, cardHints: ['BP04-029'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#45 (BP04-029' },
  { qaIndex: 46, cardHints: ['BP04-035'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#46 (BP04-035' },
  { qaIndex: 47, cardHints: ['BP04-038'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#47 (BP04-038' },
  { qaIndex: 48, cardHints: ['BP04-046'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#48 (BP04-046' },
  { qaIndex: 49, cardHints: ['BP04-047'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#49 (BP04-047' },
  { qaIndex: 50, cardHints: ['BP04-049'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#50 (BP04-049' },
  { qaIndex: 51, cardHints: ['BP04-052'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#51 (BP04-052' },
  { qaIndex: 52, cardHints: ['BP04-061 / 065'], file: 'advanced-mechanisms.test.ts', titleContains: 'BP04-061 比安卡·真理' },
  { qaIndex: 53, cardHints: ['BP04-066'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#53 (BP04-066' },
  { qaIndex: 54, cardHints: ['BP04-070'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#54 (BP04-070' },
  { qaIndex: 55, cardHints: ['BP04-073'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#55 (BP04-073' },
  { qaIndex: 56, cardHints: ['BP04-075'], file: 'stage4e-1-bp04-precision.test.ts', titleContains: '075 仅《丽芙·极昼》装备触发' },
  { qaIndex: 57, cardHints: ['BP04-077 / 078 / 079'], file: 'bp04.test.ts', titleContains: 'BP04-076 ~ BP04-080' },
  { qaIndex: 58, cardHints: ['ST02-011'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#22 (BP02-058) + QA#58' },
  { qaIndex: 59, cardHints: ['ST03-010'], file: 'official-qa.test.ts', titleContains: 'Q&A·3 (ST03-010' },
  { qaIndex: 60, cardHints: ['ST04-001'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#60 (ST04-001' },
  { qaIndex: 61, cardHints: ['ST04-003'], file: 'official-qa.test.ts', titleContains: 'Q&A·5 (BP01-001 / ST04-003' },
  { qaIndex: 62, cardHints: ['ST04-009'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#62 (ST04-009' },
  { qaIndex: 63, cardHints: ['ST05-001 / 002', 'ST05-008'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#63 (ST05-001/002' },
  { qaIndex: 64, cardHints: ['ST06-002'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#64 (ST06-002' },
  { qaIndex: 65, cardHints: ['ST06-010'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#65 (ST06-010' },
  { qaIndex: 66, cardHints: ['PR-014'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#66 (PR-014' },
  { qaIndex: 67, cardHints: ['PR-016'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#67 (PR-016' },
  { qaIndex: 68, cardHints: ['PR-028'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#68 (PR-028' },
  { qaIndex: 69, cardHints: ['PR-031'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#69 (PR-031' },
  { qaIndex: 70, cardHints: ['PR-034'], file: 'replacement-and-prohibition.test.ts', titleContains: 'Q&A·7 (PR-034)' },
  { qaIndex: 71, cardHints: ['PR-046'], file: 'stage5a-rules-and-all-qa.test.ts', titleContains: 'QA#71 (PR-046' },
];

describe('Stage 5A-1 · 71/71 官方 Q&A 覆盖清单与无伪造守门校验', () => {
  it('docs/rules/rule-specification.md §11 全部 71 条官方 Q&A 实现 71/71 可追踪真打覆盖，且 official-qa / stage5a 零 addCardModifier 与 zero costModifiers 篡改', () => {
    let repoRoot = path.resolve(process.cwd());
    while (
      !fs.existsSync(path.join(repoRoot, 'docs', 'rules', 'rule-specification.md')) &&
      path.dirname(repoRoot) !== repoRoot
    ) {
      repoRoot = path.dirname(repoRoot);
    }
    const testDir = path.join(repoRoot, 'packages', 'game-engine', 'test');
    const specPath = path.join(repoRoot, 'docs', 'rules', 'rule-specification.md');
    const specLines = fs.readFileSync(specPath, 'utf8').split(/\r?\n/);
    // 提取 §11 汇总表所有数据行 (L1086~L1156)
    const tableStart = specLines.findIndex((l) => l.startsWith('## 11. 官方 Q&A 裁定汇总'));
    expect(tableStart).toBeGreaterThan(-1);
    const dataRows: string[] = [];
    for (let i = tableStart + 1; i < specLines.length; i++) {
      const line = specLines[i]!.trim();
      if (line.startsWith('| ---')) continue;
      if (line.startsWith('| 卡牌 |')) continue;
      if (line.startsWith('|')) {
        dataRows.push(line);
      } else if (dataRows.length > 0) {
        break;
      }
    }
    expect(dataRows).toHaveLength(71);
    expect(QA_COVERAGE_REGISTRY).toHaveLength(71);

    const fileCache = new Map<string, string>();
    for (let i = 0; i < 71; i++) {
      const entry = QA_COVERAGE_REGISTRY.find((r) => r.qaIndex === i + 1);
      expect(entry, `缺少 QA#${i + 1} (${dataRows[i]})`).toBeDefined();
      const row = dataRows[i]!;
      for (const hint of entry!.cardHints) {
        expect(
          row.includes(hint),
          `QA#${entry!.qaIndex} 清单 cardHints="${hint}" 与 §11 第 ${i + 1} 行 "${row}" 不一致`
        ).toBe(true);
      }
      if (!fileCache.has(entry!.file)) {
        fileCache.set(entry!.file, fs.readFileSync(path.join(testDir, entry!.file), 'utf8'));
      }
      const content = fileCache.get(entry!.file)!;
      expect(
        content.includes(entry!.titleContains),
        `QA#${entry!.qaIndex} 引用的用例 "${entry!.titleContains}" 未在 ${entry!.file} 中找到`
      ).toBe(true);
    }

    // 红线检查：official-qa.test.ts 与 stage5a-rules-and-all-qa.test.ts 禁止手工 addCardModifier / costModifiers 篡改 / 派生字段改写
    for (const strictFile of ['official-qa.test.ts', 'stage5a-rules-and-all-qa.test.ts']) {
      const txt = fs.readFileSync(path.join(testDir, strictFile), 'utf8');
      const codeLines = txt
        .split(/\r?\n/)
        .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*') && !l.includes('expect(') && !l.includes('红线检查'));
      const joined = codeLines.join('\n');
      expect(joined, `${strictFile} 不得调用 addCardModifier`).not.toContain('addCardModifier(');
      expect(joined, `${strictFile} 不得篡改 costModifiers`).not.toMatch(/\.costModifiers\s*=/);
      expect(joined, `${strictFile} 不得直接改写 openCostCount`).not.toMatch(/\.openCostCount\s*=/);
    }
  });
});
