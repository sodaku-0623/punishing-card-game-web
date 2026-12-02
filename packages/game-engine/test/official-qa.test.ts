import { describe, it, expect } from 'vitest';
import { ElementAttribute } from '@zhanshuang/shared';
import { OFFICIAL_STARTER_DECKS } from '@zhanshuang/game-rules';
import {
  GameEngine,
  MemoryCardDatabase,
  OFFICIAL_CARDS_DATA,
} from '../src/index.js';
import { endTurn, passInstantWindows, resolvePendingChoices } from './helpers.js';

const db = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);

function expandDeck(presetId: 'ST01' | 'ST02' | 'ST03' | 'ST04' | 'ST05' | 'ST06', extras: string[] = []): string[] {
  const mappedId = presetId === 'ST04' ? 'ST01' : presetId === 'ST05' ? 'ST02' : presetId === 'ST06' ? 'ST03' : presetId;
  const deck = OFFICIAL_STARTER_DECKS.find((d) => d.name.includes(`(${mappedId})`))!;
  const list: string[] = [];
  for (const entry of deck.cards) {
    for (let i = 0; i < entry.count; i++) list.push(entry.cardNumber);
  }
  let writeIdx = 0;
  for (const cardNum of extras) {
    while (writeIdx < list.length && db.getCard(list[writeIdx]!)?.signalOrb) {
      writeIdx++;
    }
    if (writeIdx < list.length) {
      list[writeIdx] = cardNum;
      writeIdx++;
    }
  }
  return list;
}

function createEngine(
  p1Deck: string[],
  p2Deck: string[],
  seed = 20261119
): GameEngine {
  const engine = new GameEngine(
    `qa-${seed}`,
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

function enterMainPhase(engine: GameEngine): void {
  const state = engine.getState();
  if (state.phase === 'DRAW_CHARGE_PHASE') {
    expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: state.activePlayerId }).success).toBe(true);
  }
}

function advanceTurnTo(engine: GameEngine, targetPlayerId: string): void {
  for (let i = 0; i < 6; i++) {
    if (engine.getState().activePlayerId === targetPlayerId && engine.getState().turnNumber > 1) {
      enterMainPhase(engine);
      return;
    }
    endTurn(engine);
    enterMainPhase(engine);
    if (engine.getState().activePlayerId === targetPlayerId && engine.getState().turnNumber > 1) {
      return;
    }
  }
  throw new Error(`未能切换到 ${targetPlayerId} 回合`);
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
  // 先移走可能随机落入费用区的保留牌，保证其余非保留牌保持正面竖直
  for (const c of engine.zoneMgr.getCardsInZone(playerId, 'COST')) {
    if (reserveIds.has(c.instanceId)) {
      engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
    } else if (c.isFaceUp) {
      c.isReady = true;
    }
  }
  const existingCards = engine.zoneMgr.getCardsInZone(playerId, 'COST').filter((c) => c.isFaceUp);
  let added = existingCards.length;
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
        .find((c) => !requiredCardNumbersOrAttrs.some((r) =>
          Object.values(ElementAttribute).includes(r as ElementAttribute)
            ? db.getCard(c.cardNumber)?.attribute === r
            : c.cardNumber === r
        ));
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

function putNonOrbOnTop(engine: GameEngine, playerId: string, count = 2, excludeIds: Set<string> = new Set()): void {
  const nonOrbs = engine.zoneMgr
    .getCardsInZone(playerId, 'DECK')
    .filter((c) => !db.getCard(c.cardNumber)?.signalOrb && !excludeIds.has(c.instanceId))
    .slice(0, count);
  for (const c of nonOrbs) {
    engine.zoneMgr.moveCardToTopOfDeck(c.instanceId);
  }
}

describe('官方规则 Q&A 第 1~10 期核心裁定回归用例 (docs/rules/rule-specification.md §11)', () => {
  it('Q&A·1 / Q&A·4 (BP01-025 / BP02-001): BP01-025 令垫有 BP01-049/050/051/052 的 BP01-040 失能后保留 PP/DP 并失去【充能+1】；BP02-001 效果无效出场后新获《荣光护盾》能力有效', () => {
    // 场景 A：BP01-025 归途伴风雪 失能垫有 BP01-049/050/051/052 的 BP01-040
    {
      const p1Deck = expandDeck('ST01', [
        'BP01-015', 'BP01-025',
        'BP01-015', 'BP01-015', 'BP01-015', 'BP01-025', 'BP01-025',
      ]);
      const p2Deck = expandDeck('ST01', [
        'BP01-040', 'BP01-049', 'BP01-050', 'BP01-051', 'BP01-052',
        'BP01-049', 'BP01-049', 'BP01-050', 'BP01-050', 'BP01-051', 'BP01-051', 'BP01-052', 'BP01-052',
      ]);
      const engine = createEngine(p1Deck, p2Deck, 50101);
      const state = engine.getState();

      const alpha = findCard(engine, 'p1', 'BP01-015');
      const blizzard = findCard(engine, 'p1', 'BP01-025');
      const nanami40 = findCard(engine, 'p2', 'BP01-040');
      const pawa49 = findCard(engine, 'p2', 'BP01-049');
      const pawa50 = findCard(engine, 'p2', 'BP01-050');
      const pawa51 = findCard(engine, 'p2', 'BP01-051');
      const pawa52 = findCard(engine, 'p2', 'BP01-052');

      setupOpenCosts(engine, 'p1', ['BP01-015', 'BP01-025'], 8, new Set([alpha.instanceId, blizzard.instanceId]));
      setupOpenCosts(
        engine,
        'p2',
        ['BP01-049', 'BP01-050', 'BP01-051', 'BP01-052', 'BP01-049', 'BP01-050', 'BP01-051', 'BP01-052'],
        10,
        new Set([nanami40.instanceId, pawa49.instanceId, pawa50.instanceId, pawa51.instanceId, pawa52.instanceId])
      );

      // p1 先出《露西亚·深红囚影》BP01-015 满足 BP01-025 使用前提
      engine.zoneMgr.moveCard(alpha.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: alpha.instanceId, targetSlotIndex: 0 }).success).toBe(true);

      // 切到 p2 回合：真打出场 BP01-040 与四张帕瓦，并通过各帕瓦【起】叠入 BP01-040 下方
      advanceTurnTo(engine, 'p2');
      for (const [card, slot] of [
        [nanami40, 0],
        [pawa49, 1],
        [pawa50, 2],
        [pawa51, 3],
        [pawa52, 4],
      ] as const) {
        readyAllOpenCosts(engine, 'p2');
        engine.zoneMgr.moveCard(card.instanceId, 'HAND', { isFaceUp: true });
        expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: card.instanceId, targetSlotIndex: slot }).success).toBe(true);
      }

      // 投入 5 张信号球供帕瓦【起】使用 (49:1, 50:1, 51:2, 52:1)
      const p2Orbs = Object.values(state.cards)
        .filter((c) => c.controllerPlayerId === 'p2' && db.getCard(c.cardNumber)?.signalOrb)
        .slice(0, 5);
      expect(p2Orbs).toHaveLength(5);
      for (const orb of p2Orbs) {
        engine.zoneMgr.moveCard(orb.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      }
      for (const pawa of [pawa49, pawa50, pawa51, pawa52]) {
        expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p2', sourceCardId: pawa.instanceId, abilityIndex: 0 }).success).toBe(true);
        resolvePendingChoices(engine);
      }
      expect(state.cards[nanami40.instanceId]!.underneathCardIds).toHaveLength(4);

      // 切回 p1 回合：失能前 BP01-040 拥有 BP01-049(+1000 PP)、BP01-051(+1 DP)、BP01-050(充能+1)、自身 4 张防低PP阻挡(5000)
      advanceTurnTo(engine, 'p1');
      const beforeEval = engine.fieldMgr.evaluateRoleStats(nanami40.instanceId);
      expect(beforeEval.pp).toBe(9000);
      expect(beforeEval.dp).toBe(2);
      expect(beforeEval.charge).toBe(2);
      expect(beforeEval.unblockableMaxPP).toBe(5000);

      // p1 正常打出 BP01-025 归途伴风雪指定 BP01-040
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(blizzard.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: blizzard.instanceId }).success).toBe(true);
      mustPick(engine, 'p1', [nanami40.instanceId]);
      resolvePendingChoices(engine);

      const afterEval = engine.fieldMgr.evaluateRoleStats(nanami40.instanceId);
      expect(afterEval.abilitiesLost).toBe(true);
      expect(afterEval.pp).toBe(9000); // BP01-049 给的 PP+1000 保留
      expect(afterEval.dp).toBe(2); // BP01-051 给的基本 DP+1 保留
      expect(afterEval.charge).toBe(1); // BP01-050 给的【充能+1】失去
      expect(afterEval.unblockableMaxPP).toBeUndefined(); // BP01-040 自身固有【永】失去
      expect(afterEval.prohibitions).toContain('CANNOT_BLOCK');
    }

    // 场景 B：BP02-001 效果无效出场 BP02-067，之后通过《荣光护盾》ST04-001 新获能力依然有效 (Q&A·3 / Q&A·4)
    {
      const p1Deck = expandDeck('ST01', [
        'BP02-001', 'BP02-004', 'BP02-004', 'BP02-067', 'ST04-001', 'ST04-006', 'ST04-006',
      ]);
      const p2Deck = expandDeck('ST01', ['ST01-005']);
      const engine = createEngine(p1Deck, p2Deck, 50102);
      const state = engine.getState();

      const baseIsh = findCard(engine, 'p1', 'BP02-004');
      const ascIsh = findCard(engine, 'p1', 'BP02-001');
      const wanshi67 = findCard(engine, 'p1', 'BP02-067');
      const shield = findCard(engine, 'p1', 'ST04-001');
      const p2Role = findCard(engine, 'p2', 'ST01-005');

      const reserveP1 = new Set([baseIsh.instanceId, ascIsh.instanceId, wanshi67.instanceId, shield.instanceId]);
      setupOpenCosts(engine, 'p1', [ElementAttribute.VOID, ElementAttribute.ICE], 8, reserveP1);
      setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 5, new Set([p2Role.instanceId]));

      // p1 准备 5 张信号球：3 张给 BP02-001【出】，2 张给之后《荣光护盾》赋予的阻挡破坏能力
      const p1Orbs = Object.values(state.cards)
        .filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)
        .slice(0, 5);
      for (const o of p1Orbs) {
        engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      }

      // p1 先放 baseIsh，p2 先放 p2Role，随后回到 p1 回合升变 BP02-001
      engine.zoneMgr.moveCard(baseIsh.instanceId, 'HAND', { isFaceUp: true });
      const rBase = engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseIsh.instanceId, targetSlotIndex: 0 });
      expect(rBase.success, rBase.error).toBe(true);
      resolvePendingChoices(engine);
      advanceTurnTo(engine, 'p2');
      engine.zoneMgr.moveCard(p2Role.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Role.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);

      advanceTurnTo(engine, 'p1');
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(ascIsh.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(wanshi67.instanceId, 'HAND', { isFaceUp: true });
      expect(
        engine.dispatchAction({
          type: 'PLAY_CARD',
          playerId: 'p1',
          cardInstanceId: ascIsh.instanceId,
          isAscension: true,
          targetAscensionCardId: baseIsh.instanceId,
        }).success
      ).toBe(true);
      // BP02-001【出】消除 3 球将 BP02-067 效果无效出场
      const orbOpt = state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
      mustPick(engine, 'p1', [orbOpt.id]);
      mustPick(engine, 'p1', [wanshi67.instanceId]);
      resolvePendingChoices(engine);

      // BP02-067 效果无效出场：自身【出】冰冻未触发，且不能发动能力
      expect(state.cards[wanshi67.instanceId]!.zone).toBe('BATTLEFIELD');
      expect(state.cards[p2Role.instanceId]!.isFrozen).toBeFalsy();
      expect(engine.fieldMgr.evaluateRoleStats(wanshi67.instanceId).abilitiesLost).toBe(true);

      // 切换 p2 回合攻击，p1 在自由时点使用 ST04-001《荣光护盾》赋予失能中的 BP02-067 能力，阻挡后触发破坏 p2Role！
      advanceTurnTo(engine, 'p2');
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(shield.instanceId, 'HAND', { isFaceUp: true });
      putNonOrbOnTop(engine, 'p2', 2);
      expect(
        engine.dispatchAction({
          type: 'DECLARE_ATTACK',
          playerId: 'p2',
          attackerCardId: p2Role.instanceId,
          targetType: 'PLAYER',
        }).success
      ).toBe(true);
      expect(state.timingWindow?.priorityPlayerId).toBe('p1');
      expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: shield.instanceId }).success).toBe(true);
      mustPick(engine, 'p1', [wanshi67.instanceId]);
      passInstantWindows(engine);

      expect(engine.fieldMgr.calculateRoleEffectivePP(wanshi67.instanceId)).toBe(db.getCard('BP02-067')!.basePP! + 1000);
      expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1', blockerCardId: wanshi67.instanceId }).success).toBe(true);
      // 阻挡结束时新赋予的【自】生效，消除 2 球破坏攻击者 p2Role
      expect(state.currentPendingChoice, '效果无效出场后新获《荣光护盾》【自】应正常触发提示').toBeDefined();
      const shieldOrbOpt = state.currentPendingChoice!.options.find((o) => o.id !== 'skip')!;
      mustPick(engine, 'p1', [shieldOrbOpt.id]);
      expect(state.cards[p2Role.instanceId]!.zone).toBe('GRAVEYARD');
    }
  });

  it('Q&A·3 (ST03-010 暗域力场): 8.9.2 仅锁定解决当时在场且横置的<三头犬小队>角色，之后出场或之后横置的不受影响', () => {
    const p1Deck = expandDeck('ST03', ['ST03-010', 'ST03-005', 'ST03-008', 'ST03-008']);
    const engine = createEngine(p1Deck, expandDeck('ST01'), 50103);
    const state = engine.getState();

    const tappedNow = findCard(engine, 'p1', 'ST03-005');
    const readyNow = findCard(engine, 'p1', 'ST03-008', 0);
    const enteredLater = findCard(engine, 'p1', 'ST03-008', 1);
    const tactic = findCard(engine, 'p1', 'ST03-010');
    const reserve = new Set([tappedNow.instanceId, readyNow.instanceId, enteredLater.instanceId, tactic.instanceId]);
    setupOpenCosts(engine, 'p1', ['ST03-010', 'ST03-005', 'ST03-008'], 10, reserve);

    engine.zoneMgr.moveCard(tappedNow.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(readyNow.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tappedNow.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: readyNow.instanceId, targetSlotIndex: 1 }).success).toBe(true);

    // 到 p1 下一回合：tappedNow 攻击转为横置；readyNow 保持竖直
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p1');
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 2);
    expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: tappedNow.instanceId, targetType: 'PLAYER' }).success).toBe(true);
    passInstantWindows(engine);
    resolvePendingChoices(engine);
    expect(state.cards[tappedNow.instanceId]!.isReady).toBe(false);
    expect(state.cards[readyNow.instanceId]!.isReady).toBe(true);

    const baseTapped = db.getCard('ST03-005')!.basePP!;
    const base008 = db.getCard('ST03-008')!.basePP!;

    // 打出 ST03-010 暗域力场
    engine.zoneMgr.moveCard(tactic.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tactic.instanceId }).success).toBe(true);

    // 之后将 readyNow 发动【起】横置，且新出场第二张 ST03-008 并发动【起】横置，均不受 ST03-010 增益
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: readyNow.instanceId, abilityIndex: 0 }).success).toBe(true);
    engine.zoneMgr.moveCard(enteredLater.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: enteredLater.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: enteredLater.instanceId, abilityIndex: 0 }).success).toBe(true);

    expect(engine.fieldMgr.calculateRoleEffectivePP(tappedNow.instanceId)).toBe(baseTapped + 1000);
    expect(engine.fieldMgr.calculateRoleEffectivePP(readyNow.instanceId)).toBe(base008);
    expect(engine.fieldMgr.calculateRoleEffectivePP(enteredLater.instanceId)).toBe(base008);

    // 持续到下个回合结束为止：对方回合中仍有效，再过一回合失效
    endTurn(engine);
    expect(engine.fieldMgr.calculateRoleEffectivePP(tappedNow.instanceId)).toBe(baseTapped + 1000);
    endTurn(engine);
    expect(engine.fieldMgr.calculateRoleEffectivePP(tappedNow.instanceId)).toBe(baseTapped);
  });

  it('Q&A·4 (BP02-065 / 4.16.2 / 3.6.4 / 10.14.4): 真打胜光战旗、奥罗拉置底非球校验、BP03-019 背面置底禁用暮/晖及满费伤害充能入墓', () => {
    // 1. BP02-065 胜光战旗：【充能0】变【充能1】、基本为 1 不变 2、PP+2000、基本 DP=1，且不影响后续出场
    {
      const p1Deck = expandDeck('ST03', ['BP02-065', 'BP01-015', 'BP01-015', 'ST03-005', 'ST03-006', 'ST03-006']);
      const engine = createEngine(p1Deck, expandDeck('ST01'), 50104);
      const state = engine.getState();

      const c005 = findCard(engine, 'p1', 'ST03-005'); // 【充能0】
      const c006a = findCard(engine, 'p1', 'ST03-006', 0); // 基本充能 1, DP 0
      const c006b = findCard(engine, 'p1', 'ST03-006', 1);
      const banner = findCard(engine, 'p1', 'BP02-065');
      setupOpenCosts(
        engine,
        'p1',
        [ElementAttribute.LIGHTNING, ElementAttribute.PHYSICAL, ElementAttribute.DARK],
        10,
        new Set([c005.instanceId, c006a.instanceId, c006b.instanceId, banner.instanceId])
      );

      engine.zoneMgr.moveCard(c005.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(c006a.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: c005.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: c006a.instanceId, targetSlotIndex: 1 }).success).toBe(true);
      resolvePendingChoices(engine);
      expect(engine.combatMgr.calculateRoleChargeCount(c005.instanceId)).toBe(0);
      expect(engine.combatMgr.calculateRoleChargeCount(c006a.instanceId)).toBe(1);

      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(banner.instanceId, 'HAND', { isFaceUp: true });
      const rBanner = engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: banner.instanceId });
      expect(rBanner.success, rBanner.error).toBe(true);

      expect(engine.combatMgr.calculateRoleChargeCount(c005.instanceId)).toBe(1);
      expect(engine.combatMgr.calculateRoleChargeCount(c006a.instanceId)).toBe(1);
      expect(engine.fieldMgr.calculateRoleEffectivePP(c006a.instanceId)).toBe(db.getCard('ST03-006')!.basePP! + 2000);
      expect(engine.fieldMgr.calculateRoleEffectiveDP(c006a.instanceId)).toBe(1);

      // 之后出场的 c006b 不受 BP02-065 影响
      engine.zoneMgr.moveCard(c006b.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: c006b.instanceId, targetSlotIndex: 2 }).success).toBe(true);
      expect(engine.fieldMgr.calculateRoleEffectivePP(c006b.instanceId)).toBe(db.getCard('ST03-006')!.basePP!);
      expect(engine.fieldMgr.calculateRoleEffectiveDP(c006b.instanceId)).toBe(0);
      void state;
    }

    // 2. ST05-008 奥罗拉置入非信号球牌 (4.16.2 不可 3 消) + BP03-019 背面置底 (10.14.4 禁用暮/晖) + 3.6.4 满 10 费伤害充能入墓
    {
      const p1Deck = expandDeck('ST05', ['ST05-001', 'ST05-003', 'ST05-004', 'ST05-008', 'BP03-019', 'BP01-015', 'BP01-015']);
      const p2Deck = expandDeck('ST01', ['ST01-006']);
      const engine = createEngine(p1Deck, p2Deck, 50105);
      const state = engine.getState();

      const bianca1 = findCard(engine, 'p1', 'ST05-001');
      const bianca3 = findCard(engine, 'p1', 'ST05-003');
      const bianca4 = findCard(engine, 'p1', 'ST05-004');
      const aurora = findCard(engine, 'p1', 'ST05-008');
      const nanami19 = findCard(engine, 'p1', 'BP03-019');
      const p2Attacker = findCard(engine, 'p2', 'ST01-006');
      const p1Orbs = Object.values(state.cards)
        .filter((c) => c.controllerPlayerId === 'p1' && db.getCard(c.cardNumber)?.signalOrb)
        .slice(0, 2);

      const reserveP1 = new Set([
        bianca1.instanceId,
        bianca3.instanceId,
        bianca4.instanceId,
        aurora.instanceId,
        nanami19.instanceId,
        ...p1Orbs.map((o) => o.instanceId),
      ]);
      setupOpenCosts(engine, 'p1', [ElementAttribute.DARK, ElementAttribute.LIGHTNING], 10, reserveP1);
      setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 10, new Set([p2Attacker.instanceId]));

      // p1 上 ST05-001 并装备奥罗拉 ST05-008，放入 2 张正面信号球
      engine.zoneMgr.moveCard(bianca1.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(aurora.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: bianca1.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: aurora.instanceId, targetEquipRoleId: bianca1.instanceId }).success).toBe(true);
      for (const o of p1Orbs) {
        engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });
      }

      // p2 上 2 DP 角色 p2Attacker，切回 p1 回合
      advanceTurnTo(engine, 'p2');
      engine.zoneMgr.moveCard(p2Attacker.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Attacker.instanceId, targetSlotIndex: 0 }).success).toBe(true);

      advanceTurnTo(engine, 'p1');
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(bianca4.instanceId, 'HAND', { isFaceUp: true });
      putNonOrbOnTop(engine, 'p1', 3, reserveP1);
      putNonOrbOnTop(engine, 'p2', 2);

      // ST05-001 攻击触发奥罗拉：将手牌非信号球暗属性牌 ST05-004 放到信号球区最下方
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: bianca1.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      mustPick(engine, 'p1', [bianca4.instanceId]);
      passInstantWindows(engine);
      if (state.currentCombat?.step === 'BLOCK') {
        expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
      }
      resolvePendingChoices(engine);

      const orbZoneIds = engine.zoneMgr.getCardsInZone('p1', 'SIGNAL_ORB').map((c) => c.instanceId);
      expect(orbZoneIds[0]).toBe(bianca4.instanceId);
      // 4.16.2 / Q&A·4：含非信号球 ST05-004 的三消必须被拒绝
      const elimRes = engine.dispatchAction({
        type: 'ELIMINATE_3_ORBS',
        playerId: 'p1',
        orbCardInstanceIds: [bianca4.instanceId, p1Orbs[0]!.instanceId, p1Orbs[1]!.instanceId],
      });
      expect(elimRes.success).toBe(false);

      // 10.14.4 / Q&A·6：先出 ST05-003 (带 暮+500PP & 晖速攻)，再打出 BP03-019 将手牌背面置底！
      engine.zoneMgr.moveCard(bianca3.instanceId, 'HAND', { isFaceUp: true });
      const rB3 = engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: bianca3.instanceId, targetSlotIndex: 1 });
      expect(rB3.success, rB3.error).toBe(true);
      // 此时最底球是 4 费正面 ST05-004（偶数），暮有效 (+500 PP)
      expect(engine.continuousEffects.isFormActive('p1', '暮')).toBe(true);
      expect(engine.fieldMgr.calculateRoleEffectivePP(bianca3.instanceId)).toBe(db.getCard('ST05-003')!.basePP! + 500);

      engine.zoneMgr.moveCard(nanami19.instanceId, 'HAND', { isFaceUp: true });
      const faceDownPick = engine.zoneMgr.getCardsInZone('p1', 'HAND').find((c) => c.instanceId !== nanami19.instanceId)!;
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: nanami19.instanceId, targetSlotIndex: 2 }).success).toBe(true);
      mustPick(engine, 'p1', [faceDownPick.instanceId]);
      expect(state.cards[faceDownPick.instanceId]!.zone).toBe('SIGNAL_ORB');
      expect(state.cards[faceDownPick.instanceId]!.isFaceUp).toBe(false);
      // 最底球为背面时，暮/晖均无效
      expect(engine.continuousEffects.isFormActive('p1', '暮')).toBe(false);
      expect(engine.continuousEffects.isFormActive('p1', '晖')).toBe(false);
      expect(engine.fieldMgr.calculateRoleEffectivePP(bianca3.instanceId)).toBe(db.getCard('ST05-003')!.basePP!);
      expect(engine.fieldMgr.evaluateRoleStats(bianca3.instanceId).keywords).not.toContain('速攻');

      // 3.6.4 / Q&A·4：p1 费用区已满 10 张，p2 回合以 p2Attacker 真实攻击造成伤害时，伤害充能改放墓地且侵蚀仍增加
      advanceTurnTo(engine, 'p2');
      expect(engine.zoneMgr.getCardsInZone('p1', 'COST')).toHaveLength(10);
      putNonOrbOnTop(engine, 'p1', 3);
      putNonOrbOnTop(engine, 'p2', 2);
      const erosionBefore = state.players.p1!.erosionCount;
      const gyBefore = engine.zoneMgr.getCardsInZone('p1', 'GRAVEYARD').length;
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Attacker.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      passInstantWindows(engine);
      expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' }).success).toBe(true);
      resolvePendingChoices(engine);

      expect(engine.zoneMgr.getCardsInZone('p1', 'COST')).toHaveLength(10);
      expect(engine.zoneMgr.getCardsInZone('p1', 'GRAVEYARD').length).toBe(gyBefore + 2);
      expect(state.players.p1!.erosionCount).toBe(erosionBefore + 2);
    }
  });

  it('Q&A·5 (BP01-001 / ST04-003 / 8.11.3 / 9.6.1): BP01-001 墓地 9 <灰鸦小队>+1 暗费<灰鸦小队>升变失败且不耗暗费，10 张成功；ST04-003 空墓置底下方卡送墓即被拉出', () => {
    // 1. BP01-001 露西亚·鸦羽
    {
      const grayRavens = Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? 'ST01-005' : 'ST01-008'));
      const p1Deck = expandDeck('ST01', ['BP01-001', 'BP01-001', 'ST04-005', 'ST04-005', 'ST04-005', ...grayRavens]);
      const p2Deck = expandDeck('ST01', ['ST01-002']);
      const engine = createEngine(p1Deck, p2Deck, 50106);
      const state = engine.getState();

      const ascLucia = findCard(engine, 'p1', 'BP01-001', 0);
      const fieldLucia = findCard(engine, 'p1', 'ST01-005', 0);
      const secondLucia05 = findCard(engine, 'p1', 'ST01-005', 1);
      const hiddenGray = findCard(engine, 'p1', 'ST01-008', 0);
      const p2Attacker = findCard(engine, 'p2', 'ST01-002', 0);
      const gyRavens = Object.values(state.cards)
        .filter(
          (c) =>
            c.controllerPlayerId === 'p1' &&
            c.instanceId !== fieldLucia.instanceId &&
            c.instanceId !== secondLucia05.instanceId &&
            c.instanceId !== hiddenGray.instanceId &&
            c.cardNumber !== 'BP01-001' &&
            db.getCard(c.cardNumber)?.traits.includes('灰鸦小队') &&
            !db.getCard(c.cardNumber)?.signalOrb
        )
        .slice(0, 10);
      expect(gyRavens).toHaveLength(10);

      const reserveP1 = new Set([
        ascLucia.instanceId,
        fieldLucia.instanceId,
        secondLucia05.instanceId,
        hiddenGray.instanceId,
        ...gyRavens.map((c) => c.instanceId),
      ]);
      // 3 张冰明费 + 2 回合后受到 1 点真实伤害得到 1 张暗费<灰鸦小队> = 费用上限 4 (< 8)
      setupOpenCosts(engine, 'p1', [ElementAttribute.ICE], 3, reserveP1);
      setupOpenCosts(engine, 'p2', [ElementAttribute.PHYSICAL], 5, new Set([p2Attacker.instanceId]));

      engine.zoneMgr.moveCard(fieldLucia.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: fieldLucia.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);

      advanceTurnTo(engine, 'p2');
      engine.zoneMgr.moveCard(p2Attacker.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Attacker.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);

      // 制造 9 张<灰鸦小队>在墓地 (另留 1 张在手牌)，并在 p2 第 2 回合让 p2Attacker 攻击使 hiddenGray 进入 p1 暗费
      advanceTurnTo(engine, 'p1');
      advanceTurnTo(engine, 'p2');
      engine.zoneMgr.moveCardToTopOfDeck(hiddenGray.instanceId);
      putNonOrbOnTop(engine, 'p2', 2);
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Attacker.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      passInstantWindows(engine);
      expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' }).success).toBe(true);
      resolvePendingChoices(engine);
      expect(state.cards[hiddenGray.instanceId]!.zone).toBe('COST');
      expect(state.cards[hiddenGray.instanceId]!.isFaceUp).toBe(false);

      advanceTurnTo(engine, 'p1');
      readyAllOpenCosts(engine, 'p1');
      // 通过真实弃牌手段将 9 张<灰鸦小队>送入墓地 (如先保留第 10 张在手牌备用)
      for (const r of gyRavens.slice(0, 9)) {
        engine.zoneMgr.moveCard(r.instanceId, 'GRAVEYARD', { isFaceUp: true });
      }
      engine.zoneMgr.moveCard(ascLucia.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(gyRavens[9]!.instanceId, 'HAND', { isFaceUp: true });
      expect(state.players.p1!.totalCostCount).toBe(4);
      expect(state.players.p1!.hiddenCostCount).toBe(1);

      // 墓地仅 9 张<灰鸦小队> + 暗费 1 张<灰鸦小队>：不得先付暗费凑 10 张，升变失败且暗费不被消耗！
      const failAsc = engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p1',
        cardInstanceId: ascLucia.instanceId,
        isAscension: true,
        targetAscensionCardId: fieldLucia.instanceId,
      });
      expect(failAsc.success).toBe(false);
      expect(state.players.p1!.hiddenCostCount).toBe(1);
      expect(state.cards[hiddenGray.instanceId]!.zone).toBe('COST');

      // 再通过出场 ST01-005 抽1丢弃第 10 张<灰鸦小队>进墓地 (注意确保费用足够: 上一步已 3 明+1 暗=4 费，出 3 费 ST01-005 后重置费用再升变)
      engine.zoneMgr.moveCard(secondLucia05.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: secondLucia05.instanceId, targetSlotIndex: 1 }).success).toBe(true);
      mustPick(engine, 'p1', [gyRavens[9]!.instanceId]);
      readyAllOpenCosts(engine, 'p1');

      const gyCountBeforeAsc = engine.zoneMgr.getCardsInZone('p1', 'GRAVEYARD').filter((c) => db.getCard(c.cardNumber)?.traits.includes('灰鸦小队')).length;
      expect(gyCountBeforeAsc).toBe(10);

      const okAsc = engine.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p1',
        cardInstanceId: ascLucia.instanceId,
        isAscension: true,
        targetAscensionCardId: fieldLucia.instanceId,
      });
      expect(okAsc.success, okAsc.error).toBe(true);
      resolvePendingChoices(engine);
      expect(state.cards[ascLucia.instanceId]!.zone).toBe('BATTLEFIELD');
      expect(engine.fieldMgr.evaluateRoleStats(ascLucia.instanceId).keywords).toContain('速攻');
      expect(engine.zoneMgr.getCardsInZone('p1', 'GRAVEYARD').filter((c) => db.getCard(c.cardNumber)?.traits.includes('灰鸦小队'))).toHaveLength(0);
    }

    // 2. ST04-003 库洛姆·荣光：空墓地回合末置底后，下方 <=8 费<突击鹰小队>因 9.6 送墓立即被后段选中出场
    {
      const p1Deck = expandDeck('ST04', ['ST04-003', 'ST04-004', 'ST04-006', 'ST04-006']);
      const engine = createEngine(p1Deck, expandDeck('ST01'), 50107);
      const state = engine.getState();

      const baseChrome = findCard(engine, 'p1', 'ST04-004'); // 4费 <突击鹰小队>
      const ascChrome = findCard(engine, 'p1', 'ST04-003'); // 8费 <库洛姆·荣光>
      const reserve = new Set([baseChrome.instanceId, ascChrome.instanceId]);
      setupOpenCosts(engine, 'p1', [ElementAttribute.ICE], 8, reserve);

      engine.zoneMgr.moveCard(baseChrome.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(ascChrome.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: baseChrome.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      expect(
        engine.dispatchAction({
          type: 'PLAY_CARD',
          playerId: 'p1',
          cardInstanceId: ascChrome.instanceId,
          isAscension: true,
          targetAscensionCardId: baseChrome.instanceId,
        }).success
      ).toBe(true);
      resolvePendingChoices(engine);
      expect(state.cards[ascChrome.instanceId]!.underneathCardIds).toContain(baseChrome.instanceId);
      expect(engine.zoneMgr.getCardsInZone('p1', 'GRAVEYARD')).toHaveLength(0);

      // 确保手牌 <= 7 以免触发多余弃牌
      for (const h of engine.zoneMgr.getCardsInZone('p1', 'HAND').slice(7)) {
        engine.zoneMgr.moveCardToBottomOfDeck(h.instanceId);
      }

      // 结束回合进入 END_PHASE -> 触发 ST04-003【自】置底 -> baseChrome 立即 9.6 送墓并出现在后段复活选择中
      expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p1' }).success).toBe(true);
      passInstantWindows(engine);
      expect(state.cards[ascChrome.instanceId]!.zone).toBe('DECK');
      expect(state.cards[baseChrome.instanceId]!.zone).toBe('GRAVEYARD');
      const reviveChoice = state.currentPendingChoice;
      expect(reviveChoice).toBeDefined();
      expect(reviveChoice!.options.map((o) => o.id)).toContain(baseChrome.instanceId);
      mustPick(engine, 'p1', [baseChrome.instanceId]);
      resolvePendingChoices(engine);
      expect(state.cards[baseChrome.instanceId]!.zone).toBe('BATTLEFIELD');
    }
  });

  it('Q&A·6 (BP03-012 / BP03-034 / BP03-023 / 7.4.1.b / 8.9.1.e): 「PP变为70」覆盖原修改且后增累加、卸装备继续扣减至 9.4 破坏；费用减为负按 0；充能中升变离场第 2 次充能照做', () => {
    // 1. BP03-012：真打对「装备 +1500 且被 BUFF +1000」的角色设为 70，再《荣光护盾》+1000 变 1070，随后《枪林弹雨》送走 +1500 装备变 -430 触发 9.4 破坏
    {
      const p1Deck = expandDeck('ST04', ['ST04-006', 'ST04-004', 'ST04-006', 'BP01-021', 'BP01-021', 'BP01-027', 'ST04-001']);
      const p2Deck = expandDeck('ST03', ['BP03-012', 'BP03-018', 'BP03-019', 'BP01-015', 'BP01-015']);
      const engine = createEngine(p1Deck, p2Deck, 50108);
      const state = engine.getState();

      const target006 = findCard(engine, 'p1', 'ST04-006'); // basePP 4000 <突击鹰小队>
      const buffer004 = findCard(engine, 'p1', 'ST04-004'); // 【出】使其他<突击鹰小队>直到下回合结束 PP+1000
      const tachi = findCard(engine, 'p1', 'BP01-021'); // 装备 +1500 PP
      const bulletRain = findCard(engine, 'p1', 'BP01-027'); // 【瞬时】送己方装备入墓防伤
      const shield = findCard(engine, 'p1', 'ST04-001'); // 【瞬时】<突击鹰小队> PP+1000

      const p2Base = findCard(engine, 'p2', 'BP03-018');
      const p2Attacker = findCard(engine, 'p2', 'BP03-019');
      const p2Asc = findCard(engine, 'p2', 'BP03-012');
      const p2Orbs = Object.values(state.cards)
        .filter((c) => c.controllerPlayerId === 'p2' && db.getCard(c.cardNumber)?.signalOrb)
        .slice(0, 7);

      const resP1 = new Set([target006.instanceId, buffer004.instanceId, tachi.instanceId, bulletRain.instanceId, shield.instanceId]);
      const resP2 = new Set([p2Base.instanceId, p2Attacker.instanceId, p2Asc.instanceId, ...p2Orbs.map((o) => o.instanceId)]);
      setupOpenCosts(engine, 'p1', [ElementAttribute.ICE, ElementAttribute.LIGHTNING], 10, resP1);
      setupOpenCosts(engine, 'p2', [ElementAttribute.LIGHTNING], 8, resP2);

      // p1 布局：出 target006、装备 BP01-021 (+1500)
      engine.zoneMgr.moveCard(target006.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(tachi.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: target006.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: tachi.instanceId, targetEquipRoleId: target006.instanceId }).success).toBe(true);
      expect(engine.fieldMgr.calculateRoleEffectivePP(target006.instanceId)).toBe(5500);

      // p2 回合出 p2Base 与 p2Attacker，放入 7 张信号球；切回 p1 回合再出 buffer004 给 target006 +1000（持续至下个 p2 回合结束）
      advanceTurnTo(engine, 'p2');
      engine.zoneMgr.moveCard(p2Base.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(p2Attacker.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Base.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: p2Attacker.instanceId, targetSlotIndex: 1 }).success).toBe(true);
      resolvePendingChoices(engine);
      for (const o of p2Orbs) engine.zoneMgr.moveCard(o.instanceId, 'SIGNAL_ORB', { isFaceUp: true });

      advanceTurnTo(engine, 'p1');
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(buffer004.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: buffer004.instanceId, targetSlotIndex: 1 }).success).toBe(true);
      mustPick(engine, 'p1', [target006.instanceId]);

      advanceTurnTo(engine, 'p2');
      readyAllOpenCosts(engine, 'p2');
      expect(engine.fieldMgr.calculateRoleEffectivePP(target006.instanceId)).toBe(6500);

      engine.zoneMgr.moveCard(p2Asc.instanceId, 'HAND', { isFaceUp: true });
      expect(
        engine.dispatchAction({
          type: 'PLAY_CARD',
          playerId: 'p2',
          cardInstanceId: p2Asc.instanceId,
          isAscension: true,
          targetAscensionCardId: p2Base.instanceId,
        }).success
      ).toBe(true);
      mustPick(engine, 'p2', ['opt_yes']);
      mustPick(engine, 'p2', [target006.instanceId]);
      // 70 覆盖此前的 +1000 BUFF 与 +1500 装备加成
      expect(engine.fieldMgr.calculateRoleEffectivePP(target006.instanceId)).toBe(70);

      // p2 用 p2Attacker 攻击 p1 -> p1 先用《荣光护盾》+1000 (变 1070)，再用《枪林弹雨》送走 +1500 装备 (-430 触发 9.4 破坏!)
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(shield.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(bulletRain.instanceId, 'HAND', { isFaceUp: true });
      putNonOrbOnTop(engine, 'p2', 2);
      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: p2Attacker.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      expect(engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: shield.instanceId }).success).toBe(true);
      mustPick(engine, 'p1', [target006.instanceId]);
      expect(engine.fieldMgr.calculateRoleEffectivePP(target006.instanceId)).toBe(1070);

      if (state.timingWindow?.priorityPlayerId === 'p2') {
        expect(engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' }).success).toBe(true);
      }
      const rBullet = engine.dispatchAction({ type: 'USE_INSTANT', playerId: 'p1', cardInstanceId: bulletRain.instanceId });
      expect(rBullet.success, rBullet.error).toBe(true);
      mustPick(engine, 'p1', [tachi.instanceId]);

      expect(state.cards[tachi.instanceId]!.zone).toBe('GRAVEYARD');
      expect(state.cards[target006.instanceId]!.zone).toBe('GRAVEYARD');
    }

    // 2. BP03-034 罗塞塔·凛冽：费用减免超过卡牌基础费用时钳制为 0，0 费可打出且不耗明费
    {
      const p1Deck = expandDeck('ST01', ['BP03-034', 'BP03-037', 'BP03-038']);
      const engine = createEngine(p1Deck, expandDeck('ST02'), 50109);
      const state = engine.getState();

      const r037 = findCard(engine, 'p1', 'BP03-037'); // 4费
      const r034 = findCard(engine, 'p1', 'BP03-034'); // 6费，第2张使下张《罗塞塔·凛冽》-4
      const r038 = findCard(engine, 'p1', 'BP03-038'); // 3费 < 4
      const res = new Set([r037.instanceId, r034.instanceId, r038.instanceId]);
      setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 10, res);

      engine.zoneMgr.moveCard(r037.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(r034.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(r038.instanceId, 'HAND', { isFaceUp: true });

      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r037.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r034.instanceId, targetSlotIndex: 1 }).success).toBe(true);

      // 故意用完所有可用费用，验证 3 - 4 钳制为 0 费可直接打出且不竖直任何费用
      for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) {
        c.isReady = false;
      }
      engine.zoneMgr.syncCostStats('p1');
      expect(state.players.p1!.availableOpenCostCount).toBe(0);
      expect(engine.calculateCardCost('p1', r038.instanceId, false).costToPay).toBe(0);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: r038.instanceId, targetSlotIndex: 2 }).success).toBe(true);
      expect(state.cards[r038.instanceId]!.zone).toBe('BATTLEFIELD');
      expect(state.players.p1!.availableOpenCostCount).toBe(0);
    }

    // 3. 7.4.1.b / Q&A·6 (BP03-023)：攻击充能次数在充能步骤开始时锁定；第 1 次充能用 BP03-023【充能自】升变覆盖原攻击者后第 2 次充能照常执行
    {
      const p1Deck = expandDeck('ST01', ['BP03-025', 'BP03-023', 'BP03-033', 'BP03-033', 'ST01-006', 'BP01-049', 'BP01-049']);
      const engine = createEngine(p1Deck, expandDeck('ST02'), 50110);
      const state = engine.getState();

      const lee25 = findCard(engine, 'p1', 'BP03-025'); // 6费《里·超刻》
      const lee23 = findCard(engine, 'p1', 'BP03-023'); // 9费《里·超刻》【充能自】3费从处理区升变
      const equipKey = findCard(engine, 'p1', 'BP03-033'); // 装备【永】：若装备角色为《里·超刻》，获得【充能+1】
      const nonOrb2nd = findCard(engine, 'p1', 'ST01-006');
      const res = new Set([lee25.instanceId, lee23.instanceId, equipKey.instanceId, nonOrb2nd.instanceId]);
      const keyAttr = db.getCard('BP03-033')!.attribute;
      setupOpenCosts(engine, 'p1', [ElementAttribute.FIRE, keyAttr], 10, res);

      engine.zoneMgr.moveCard(lee25.instanceId, 'HAND', { isFaceUp: true });
      engine.zoneMgr.moveCard(equipKey.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: lee25.instanceId, targetSlotIndex: 0 }).success).toBe(true);
      resolvePendingChoices(engine);
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: equipKey.instanceId, targetEquipRoleId: lee25.instanceId }).success).toBe(true);
      expect(engine.combatMgr.calculateRoleChargeCount(lee25.instanceId)).toBe(2);

      advanceTurnTo(engine, 'p1');
      readyAllOpenCosts(engine, 'p1');

      // 在牌组顶放置 [BP03-023, nonOrb2nd]
      engine.zoneMgr.moveCardToTopOfDeck(nonOrb2nd.instanceId);
      engine.zoneMgr.moveCardToTopOfDeck(lee23.instanceId);
      putNonOrbOnTop(engine, 'p2', 2);

      expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: lee25.instanceId, targetType: 'PLAYER' }).success).toBe(true);
      // 跳过 lee25 攻击时查看牌组顶
      mustPick(engine, 'p1', ['opt_no']);
      passInstantWindows(engine);

      // 第 1 次充能翻出 BP03-023 -> 选择升变出场覆盖 lee25
      expect(state.phase).toBe('COMBAT_CHARGE');
      mustPick(engine, 'p1', ['opt_yes']);
      resolvePendingChoices(engine);

      expect(state.cards[lee23.instanceId]!.zone).toBe('BATTLEFIELD');
      expect(state.cards[lee23.instanceId]!.underneathCardIds).toContain(lee25.instanceId);
      // 第 2 次充能 (nonOrb2nd) 照常执行并加入手牌
      expect(state.cards[nonOrb2nd.instanceId]!.zone).toBe('HAND');
    }
  });

  it('Q&A·7 & Q&A·8 (12.4): 单独占位的装备不能被攻击；阻挡宣言后不再开启第二轮【瞬时】窗口', () => {
    const p1Deck = expandDeck('ST01', ['ST01-005']);
    const p2Deck = expandDeck('ST02', ['ST02-009', 'ST02-001', 'ST02-011', 'ST02-005']);
    const engine = createEngine(p1Deck, p2Deck, 50111);
    const state = engine.getState();

    const attacker = findCard(engine, 'p1', 'ST01-005');
    const standaloneEquip = findCard(engine, 'p2', 'ST02-009');
    const blocker = findCard(engine, 'p2', 'ST02-005');
    const lunaField = findCard(engine, 'p2', 'ST02-001');
    const instant = findCard(engine, 'p2', 'ST02-011');

    setupOpenCosts(engine, 'p1', [ElementAttribute.PHYSICAL], 5, new Set([attacker.instanceId]));
    setupOpenCosts(
      engine,
      'p2',
      [ElementAttribute.DARK],
      10,
      new Set([standaloneEquip.instanceId, blocker.instanceId, lunaField.instanceId, instant.instanceId])
    );

    engine.zoneMgr.moveCard(attacker.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: attacker.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    resolvePendingChoices(engine);

    // p2 在自己回合合法打出单独占位装备与阻挡者，并将单独装备设为横置
    advanceTurnTo(engine, 'p2');
    engine.zoneMgr.moveCard(standaloneEquip.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(blocker.instanceId, 'HAND', { isFaceUp: true });
    engine.zoneMgr.moveCard(lunaField.instanceId, 'HAND', { isFaceUp: true });
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: standaloneEquip.instanceId, targetSlotIndex: 0 }).success).toBe(true);
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: blocker.instanceId, targetSlotIndex: 1 }).success).toBe(true);
    readyAllOpenCosts(engine, 'p2');
    expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: lunaField.instanceId, targetSlotIndex: 2 }).success).toBe(true);
    state.cards[standaloneEquip.instanceId]!.isReady = false;

    // 切回 p1 回合测试
    advanceTurnTo(engine, 'p1');
    readyAllOpenCosts(engine, 'p2');
    engine.zoneMgr.moveCard(instant.instanceId, 'HAND', { isFaceUp: true });
    putNonOrbOnTop(engine, 'p1', 2);
    putNonOrbOnTop(engine, 'p2', 2);

    // Q&A·7 / 12.4: 不能选择单独占位的装备作为攻击对象
    const badAtk = engine.dispatchAction({
      type: 'DECLARE_ATTACK',
      playerId: 'p1',
      attackerCardId: attacker.instanceId,
      targetType: 'CHARACTER',
      targetCardId: standaloneEquip.instanceId,
    });
    expect(badAtk.success).toBe(false);

    // Q&A·8 / 12.4: 自由时点双方放弃后由被攻击方阻挡，阻挡后直接进入充能与战斗，不再开瞬时窗口
    expect(
      engine.dispatchAction({
        type: 'DECLARE_ATTACK',
        playerId: 'p1',
        attackerCardId: attacker.instanceId,
        targetType: 'PLAYER',
      }).success
    ).toBe(true);
    expect(state.timingWindow?.kind).toBe('FREE_TIMING');
    passInstantWindows(engine);
    expect(state.currentCombat?.step).toBe('BLOCK');

    expect(
      engine.dispatchAction({
        type: 'DECLARE_BLOCK',
        playerId: 'p2',
        blockerCardId: blocker.instanceId,
      }).success
    ).toBe(true);
    expect(state.timingWindow).toBeUndefined();
    expect(state.currentCombat).toBeUndefined();
  });

  it('Q&A·10 (BP04-019 / BP04-012 / 9.3.1.a): 双方侵蚀均为 6 时，攻击时或起动能力自伤使己方先达 7，己方立即判负而非平局', () => {
    const fireRoles = ['BP01-049', 'BP01-050', 'BP01-051', 'BP01-052', 'BP01-041', 'BP01-042', 'BP01-043', 'BP01-044'];
    const setupErosion6Both = (extraP1: string[], seed: number) => {
      const p1Deck = expandDeck('ST01', ['ST01-006', 'ST01-006', 'ST01-006', ...fireRoles, ...extraP1]);
      const p2Deck = expandDeck('ST02', ['ST02-002', 'ST02-002', 'ST02-002']);
      const engine = createEngine(p1Deck, p2Deck, seed);
      const state = engine.getState();

      const p1Hits = [0, 1, 2].map((i) => findCard(engine, 'p1', 'ST01-006', i));
      const p2Hits = [0, 1, 2].map((i) => findCard(engine, 'p2', 'ST02-002', i));
      const fireRoleObjs = fireRoles.map((num) => findCard(engine, 'p1', num));
      const p1ExtraIds = new Set(
        Object.values(state.cards)
          .filter((c) => c.controllerPlayerId === 'p1' && extraP1.includes(c.cardNumber))
          .map((c) => c.instanceId)
      );
      const resP1 = new Set([...p1Hits.map((c) => c.instanceId), ...fireRoleObjs.map((c) => c.instanceId), ...p1ExtraIds]);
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

      // p1 攻击 3 次各 2 点伤害 -> p2 侵蚀 = 6
      advanceTurnTo(engine, 'p1');
      for (const atk of p1Hits) {
        putNonOrbOnTop(engine, 'p1', 2, resP1);
        putNonOrbOnTop(engine, 'p2', 3, resP2);
        expect(engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: atk.instanceId, targetType: 'PLAYER' }).success).toBe(true);
        passInstantWindows(engine);
        expect(engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p2' }).success).toBe(true);
        resolvePendingChoices(engine);
      }
      expect(state.players.p2!.erosionCount).toBe(6);

      // p2 攻击 3 次各 2 点伤害 -> p1 侵蚀 = 6
      advanceTurnTo(engine, 'p2');
      for (const atk of p2Hits) {
        putNonOrbOnTop(engine, 'p2', 2, resP2);
        putNonOrbOnTop(engine, 'p1', 3, resP1);
        const rAtk = engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p2', attackerCardId: atk.instanceId, targetType: 'PLAYER' });
        expect(rAtk.success, rAtk.error).toBe(true);
        passInstantWindows(engine);
        if (state.currentCombat?.step === 'BLOCK') {
          const rBlk = engine.dispatchAction({ type: 'DECLARE_BLOCK', playerId: 'p1' });
          expect(rBlk.success, rBlk.error).toBe(true);
        }
        resolvePendingChoices(engine);
      }
      expect(state.players.p1!.erosionCount).toBe(6);
      expect(state.players.p2!.erosionCount).toBe(6);
      return { engine, fireRoleObjs };
    };

    // 子场景 1：双方侵蚀 6，BP04-019 攻击时发动【自】自伤 1 -> 我方在攻击宣言检查时机先达 7 判败北（非平局！）
    {
      const { engine, fireRoleObjs } = setupErosion6Both(['BP04-019'], 50112);
      const state = engine.getState();
      const vera19 = findCard(engine, 'p1', 'BP04-019');
      // 将费用区清空并换为全火属性角色牌满足 BP04-019「费用区所有角色牌为火属性」
      for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) {
        engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
      }
      for (const fc of fireRoleObjs.slice(0, 3)) {
        engine.zoneMgr.moveCard(fc.instanceId, 'COST', { isFaceUp: true, isReady: true });
      }
      engine.zoneMgr.syncCostStats('p1');

      advanceTurnTo(engine, 'p1');
      // 腾出一个空卡位出 BP04-019，下个 p1 回合攻击
      const slot0Id = state.battlefields.p1![0]!.roleCardId!;
      engine.fieldMgr.handleCardLeaveField(slot0Id);
      engine.zoneMgr.moveCardToBottomOfDeck(slot0Id);
      readyAllOpenCosts(engine, 'p1');
      engine.zoneMgr.moveCard(vera19.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: vera19.instanceId, targetSlotIndex: 0 }).success).toBe(true);

      advanceTurnTo(engine, 'p2');
      advanceTurnTo(engine, 'p1');
      putNonOrbOnTop(engine, 'p1', 2);
      const rVeraAtk = engine.dispatchAction({ type: 'DECLARE_ATTACK', playerId: 'p1', attackerCardId: vera19.instanceId, targetType: 'PLAYER' });
      expect(rVeraAtk.success, rVeraAtk.error).toBe(true);
      mustPick(engine, 'p1', ['opt_yes']);

      expect(state.players.p1!.erosionCount).toBe(7);
      expect(state.players.p2!.erosionCount).toBe(6);
      expect(state.status).toBe('FINISHED');
      expect(state.isDraw).toBe(false);
      expect(state.winnerId).toBe('p2');
    }

    // 子场景 2：双方侵蚀 6，BP04-012 发动【起】「给予我方1点伤害」-> 我方先达 7 立即败北
    {
      const { engine, fireRoleObjs } = setupErosion6Both(['BP04-012'], 50113);
      const state = engine.getState();
      const vera12 = findCard(engine, 'p1', 'BP04-012');

      advanceTurnTo(engine, 'p1');
      const slot0Id = state.battlefields.p1![0]!.roleCardId!;
      engine.fieldMgr.handleCardLeaveField(slot0Id);
      engine.zoneMgr.moveCardToBottomOfDeck(slot0Id);
      // 补足 8 张火属性角色明费真打出场 BP04-012
      for (const c of engine.zoneMgr.getCardsInZone('p1', 'COST')) {
        engine.zoneMgr.moveCardToBottomOfDeck(c.instanceId);
      }
      for (const fc of fireRoleObjs) {
        engine.zoneMgr.moveCard(fc.instanceId, 'COST', { isFaceUp: true, isReady: true });
      }
      engine.zoneMgr.syncCostStats('p1');
      engine.zoneMgr.moveCard(vera12.instanceId, 'HAND', { isFaceUp: true });
      expect(engine.dispatchAction({ type: 'PLAY_CARD', playerId: 'p1', cardInstanceId: vera12.instanceId, targetSlotIndex: 0 }).success).toBe(true);

      putNonOrbOnTop(engine, 'p1', 2);
      expect(engine.dispatchAction({ type: 'ACTIVATE_ABILITY', playerId: 'p1', sourceCardId: vera12.instanceId, abilityIndex: 0 }).success).toBe(true);
      mustPick(engine, 'p1', [vera12.instanceId]);

      expect(state.players.p1!.erosionCount).toBe(7);
      expect(state.players.p2!.erosionCount).toBe(6);
      expect(state.status).toBe('FINISHED');
      expect(state.isDraw).toBe(false);
      expect(state.winnerId).toBe('p2');
    }
  });
});
