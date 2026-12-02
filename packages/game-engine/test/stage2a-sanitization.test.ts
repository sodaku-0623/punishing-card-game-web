import { describe, it, expect } from 'vitest';
import { CardInstance, GameEvent, PendingChoice } from '@zhanshuang/shared';
import {
  GameEngine,
  MemoryCardDatabase,
  OFFICIAL_CARDS_DATA,
  sanitizeGameEventsForPlayer,
  sanitizeGameStateForPlayer,
  sanitizePendingChoiceForPlayer,
} from '../src/index.js';
import { OFFICIAL_STARTER_DECKS } from '@zhanshuang/game-rules';
import { endTurn, fillCostZone } from './helpers.js';

const db = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);

function expandDeck(code: 'ST01' | 'ST02' | 'ST03', extras: string[] = []): string[] {
  const deckDef = OFFICIAL_STARTER_DECKS.find((d) => d.name.includes(`(${code})`))!;
  const cards: string[] = [];
  for (const item of deckDef.cards) {
    for (let i = 0; i < item.count; i++) cards.push(item.cardNumber);
  }
  for (let i = 0; i < extras.length && i < cards.length; i++) {
    cards[cards.length - 1 - i] = extras[i]!;
  }
  return cards;
}

function createEngine(p1Deck: string[], p2Deck: string[], seed = 20261124): GameEngine {
  const engine = new GameEngine(
    'test-stage2a',
    { playerId: 'p1', deckCardNumbers: p1Deck },
    { playerId: 'p2', deckCardNumbers: p2Deck },
    seed,
    db,
    { skipMulligan: true }
  );
  const chargeIfNeeded = () => {
    const st = engine.getState();
    if (st.phase === 'DRAW_CHARGE_PHASE') {
      engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: st.activePlayerId });
    }
  };
  chargeIfNeeded();
  if (engine.getState().activePlayerId !== 'p1') {
    endTurn(engine);
    chargeIfNeeded();
  }
  return engine;
}

function findCards(engine: GameEngine, playerId: string, cardNumber: string): CardInstance[] {
  return Object.values(engine.getState().cards).filter(
    (c) => c.ownerPlayerId === playerId && c.cardNumber === cardNumber
  );
}

describe('Stage 2A (§3.1.1) 隐藏信息全链路脱敏与 PEEK_TOP 私密查看', () => {
  it('1. sanitizeGameEventsForPlayer 脱敏 PRNG 种子、对手抽牌明细、双隐端点移动、私有决策与选项', () => {
    const engine = createEngine(expandDeck('ST01'), expandDeck('ST02'));
    const state = engine.getState();

    const p1DeckCard = engine.zoneMgr.getCardsInZone('p1', 'DECK')[0]!;
    const p2DeckCard = engine.zoneMgr.getCardsInZone('p2', 'DECK')[0]!;
    const p2HandCard = engine.zoneMgr.getCardsInZone('p2', 'HAND')[0]!;
    const p1FieldCard = findCards(engine, 'p1', 'ST01-001')[0]!;
    engine.fieldMgr.playRoleCard('p1', p1FieldCard.instanceId, 0);

    const events: GameEvent[] = [
      { type: 'GAME_STARTED', firstPlayerId: 'p1', seed: 987654321 },
      { type: 'CARDS_DRAWN', playerId: 'p1', count: 1, drawnCardIds: [p1DeckCard.instanceId] },
      { type: 'CARDS_DRAWN', playerId: 'p2', count: 1, drawnCardIds: [p2DeckCard.instanceId] },
      {
        type: 'CARD_MOVED',
        cardInstanceId: p2DeckCard.instanceId,
        fromZone: 'DECK',
        toZone: 'HAND',
        isFaceUp: false,
        isReady: true,
      },
      {
        type: 'CHOICE_REQUIRED',
        pendingChoice: {
          id: 'c-p2',
          playerId: 'p2',
          choiceType: 'SELECT_CARDS',
          prompt: 'p2 secret choice',
          options: [{ id: p2HandCard.instanceId, label: 'secret' }],
          effectType: 'TEST',
          minSelections: 1,
          maxSelections: 1,
        },
      },
      {
        type: 'CHOICE_RESOLVED',
        playerId: 'p2',
        pendingChoiceId: 'c-p2',
        selectedIds: [p2HandCard.instanceId, p1FieldCard.instanceId],
      },
    ];

    const p1Events = sanitizeGameEventsForPlayer(events, state, 'p1');
    // GAME_STARTED.seed 置 0
    expect((p1Events.find((e) => e.type === 'GAME_STARTED') as any).seed).toBe(0);
    // 己方 CARDS_DRAWN 保留 drawnCardIds，对手 CARDS_DRAWN 剥离
    const p1Draws = p1Events.filter((e) => e.type === 'CARDS_DRAWN');
    expect((p1Draws.find((e) => e.playerId === 'p1') as any).drawnCardIds).toEqual([p1DeckCard.instanceId]);
    expect('drawnCardIds' in p1Draws.find((e) => e.playerId === 'p2')!).toBe(false);
    // 双隐端点 CARD_MOVED 脱敏 cardInstanceId
    const moved = p1Events.find((e) => e.type === 'CARD_MOVED') as any;
    expect(moved.cardInstanceId).toBe('HIDDEN_CARD');
    // 对手 CHOICE_REQUIRED 被完全过滤
    expect(p1Events.some((e) => e.type === 'CHOICE_REQUIRED')).toBe(false);
    // 对手 CHOICE_RESOLVED 对不可见卡牌 ID 改为 REDACTED，公开区保留
    const resolved = p1Events.find((e) => e.type === 'CHOICE_RESOLVED') as any;
    expect(resolved.selectedIds).toEqual(['REDACTED', p1FieldCard.instanceId]);
  });

  it('2. sanitizeGameStateForPlayer 对对手暗费与双方背面信号球剥离持久 instanceId 且快照恢复后一致', () => {
    const engine = createEngine(expandDeck('ST01'), expandDeck('ST02'));
    const state = engine.getState();

    const p1HiddenCost = engine.zoneMgr.getCardsInZone('p1', 'DECK')[0]!;
    const p2HiddenCost = engine.zoneMgr.getCardsInZone('p2', 'DECK')[0]!;
    const p1HiddenOrb = engine.zoneMgr.getCardsInZone('p1', 'DECK')[1]!;
    const p2HiddenOrb = engine.zoneMgr.getCardsInZone('p2', 'DECK')[1]!;

    engine.zoneMgr.moveCard(p1HiddenCost.instanceId, 'COST', { isFaceUp: false, isReady: true });
    engine.zoneMgr.moveCard(p2HiddenCost.instanceId, 'COST', { isFaceUp: false, isReady: true });
    engine.zoneMgr.moveCard(p1HiddenOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false });
    engine.zoneMgr.moveCard(p2HiddenOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false });

    const p1Pub = sanitizeGameStateForPlayer(state, 'p1');
    // 己方暗费保留原 instanceId (3.6.3.b.2 可自选支付)
    expect(p1Pub.publicCards[p1HiddenCost.instanceId]).toBeDefined();
    expect(p1Pub.publicCards[p1HiddenCost.instanceId]!.cardNumber).toBe(p1HiddenCost.cardNumber);
    // 对手暗费与双方背面信号球绝不暴露真实 instanceId 与元数据
    expect(p1Pub.publicCards[p2HiddenCost.instanceId]).toBeUndefined();
    expect(p1Pub.publicCards[p1HiddenOrb.instanceId]).toBeUndefined();
    expect(p1Pub.publicCards[p2HiddenOrb.instanceId]).toBeUndefined();

    const p2MaskedCost = Object.values(p1Pub.publicCards).find(
      (c) => c.controllerPlayerId === 'p2' && c.zone === 'COST' && !c.isFaceUp
    )!;
    expect(p2MaskedCost.instanceId.startsWith('hidden-cost:p2:')).toBe(true);
    expect(p2MaskedCost.cardNumber).toBe('HIDDEN_COST');
    expect(p2MaskedCost.enteredFromZone).toBeUndefined();

    const restored = GameEngine.fromSnapshot(engine.toSnapshot(), db);
    expect(JSON.stringify(restored.getPublicState('p1'))).toBe(JSON.stringify(engine.getPublicState('p1')));
    expect(JSON.stringify(restored.getPublicState('p2'))).toBe(JSON.stringify(engine.getPublicState('p2')));
  });

  it('3. publicPendingTriggers 与 opponentPendingChoice 隐藏非公开区触发源，保留公开区触发源', () => {
    const engine = createEngine(expandDeck('ST01'), expandDeck('ST02'));
    const state = engine.getState();

    const p2Hand = engine.zoneMgr.getCardsInZone('p2', 'HAND')[0]!;
    const p2Public = findCards(engine, 'p2', 'ST02-001')[0]!;
    engine.fieldMgr.playRoleCard('p2', p2Public.instanceId, 0);

    state.pendingTriggers = [
      {
        id: 't-hidden',
        abilityId: 'SECRET_HAND_TRIG',
        sourceCardInstanceId: p2Hand.instanceId,
        sourceCardNumber: p2Hand.cardNumber,
        controllerPlayerId: 'p2',
        label: `秘密手牌触发 ${p2Hand.cardNumber}`,
        triggerContext: {},
      },
      {
        id: 't-public',
        abilityId: 'FIELD_TRIG',
        sourceCardInstanceId: p2Public.instanceId,
        sourceCardNumber: p2Public.cardNumber,
        controllerPlayerId: 'p2',
        label: '公开战场自动能力',
        triggerContext: {},
      },
    ];
    state.currentPendingChoice = {
      id: 'ch-hidden',
      playerId: 'p2',
      choiceType: 'SELECT_OPTION',
      prompt: `含敏感来源卡名【${p2Hand.cardNumber}】的提示`,
      options: [{ id: 'a', label: 'A' }],
      effectType: 'TEST_HIDDEN',
      sourceCardInstanceId: p2Hand.instanceId,
      minSelections: 1,
      maxSelections: 1,
    };

    const p1Pub = sanitizeGameStateForPlayer(state, 'p1');
    expect(p1Pub.pendingTriggers![0]!.sourceCardInstanceId).toMatch(/^hidden-trigger:/);
    expect(p1Pub.pendingTriggers![0]!.sourceCardNumber).toBe('HIDDEN_CARD');
    expect(p1Pub.pendingTriggers![0]!.label).toBe('隐藏区域的自动能力');
    expect(p1Pub.pendingTriggers![1]!.sourceCardNumber).toBe(p2Public.cardNumber);
    expect(p1Pub.opponentPendingChoice?.prompt).toBe('对方正在处理决策...');
  });

  it('4. CHOOSE_ZONE_CARDS 扫描 DECK 下发选项与牌库物理顶底顺序无关', () => {
    const deckA = expandDeck('ST01', ['BP01-060', 'BP01-056', 'BP01-056', 'BP01-056']);
    const engineA = createEngine(deckA, expandDeck('ST02'));
    const engineB = createEngine(deckA, expandDeck('ST02'));

    const runDeckSearch = (eng: GameEngine, reverseOrder: boolean): string[] => {
      const selena = findCards(eng, 'p1', 'BP01-060')[0]!;
      const dreams = findCards(eng, 'p1', 'BP01-056');
      eng.zoneMgr.moveCard(selena.instanceId, 'HAND');
      fillCostZone(eng, 'p1', 4);
      const orderedDreams = reverseOrder ? [...dreams].reverse() : dreams;
      for (const d of orderedDreams) {
        eng.zoneMgr.moveCardToTopOfDeck(d.instanceId);
      }
      const res = eng.dispatchAction({
        type: 'PLAY_CARD',
        playerId: 'p1',
        cardInstanceId: selena.instanceId,
        targetSlotIndex: 0,
      });
      expect(res.success, res.error).toBe(true);
      return eng.getState().currentPendingChoice!.options.map((o) => o.id);
    };

    const optOrder1 = runDeckSearch(engineA, false);
    const optOrder2 = runDeckSearch(engineB, true);
    expect(optOrder1.length).toBeGreaterThanOrEqual(2);
    expect(optOrder1).toEqual(optOrder2);
  });

  it('5. PEEK_TOP 私密查看 (BP01-061 / BP03-014 / BP03-025 / BP03-061)：全程不进 PROCESSING 且送墓触发 DECK_TO_GY', () => {
    // 5A. BP01-061 查看顶 2 张选 1 置顶、其余置底
    const engA = createEngine(
      expandDeck('ST01', ['BP01-061', 'BP01-056', 'BP01-057', 'BP01-058']),
      expandDeck('ST01', ['BP01-007'])
    );
    const stA = engA.getState();
    const selena61 = findCards(engA, 'p1', 'BP01-061')[0]!;
    const dreamGy = findCards(engA, 'p1', 'BP01-056')[0]!;
    const topA = findCards(engA, 'p1', 'BP01-057')[0]!;
    const topB = findCards(engA, 'p1', 'BP01-058')[0]!;
    const p2Instant = findCards(engA, 'p2', 'BP01-007')[0]!;
    const p2GrayRaven = findCards(engA, 'p2', 'ST01-001')[0]!;
    const p2IceCost = findCards(engA, 'p2', 'ST01-006')[0] ?? findCards(engA, 'p2', 'ST01-007')[0]!;

    engA.fieldMgr.playRoleCard('p2', p2GrayRaven.instanceId, 0);
    engA.zoneMgr.moveCard(p2Instant.instanceId, 'HAND');
    engA.zoneMgr.moveCard(p2IceCost.instanceId, 'COST', { isFaceUp: true, isReady: true });
    engA.zoneMgr.syncCostStats('p2');
    engA.fieldMgr.playRoleCard('p1', selena61.instanceId, 0);
    stA.cards[selena61.instanceId]!.turnEnteredZone = 0;
    engA.zoneMgr.moveCard(dreamGy.instanceId, 'GRAVEYARD', { isFaceUp: true });
    engA.zoneMgr.moveCardToTopOfDeck(topB.instanceId);
    engA.zoneMgr.moveCardToTopOfDeck(topA.instanceId);

    engA.dispatchAction({
      type: 'DECLARE_ATTACK',
      playerId: 'p1',
      attackerCardId: selena61.instanceId,
      targetType: 'PLAYER',
    });
    expect(stA.currentPendingChoice).toBeDefined();
    engA.dispatchAction({
      type: 'SELECT_CHOICE_OPTION',
      playerId: 'p1',
      pendingChoiceId: stA.currentPendingChoice!.id,
      selectedIds: ['opt_yes'],
    });
    // 查看瞬间，两张牌仍在 DECK 且未进入 PROCESSING，对手不可见
    expect(stA.cards[topA.instanceId]!.zone).toBe('DECK');
    expect(stA.cards[topB.instanceId]!.zone).toBe('DECK');
    expect(engA.zoneMgr.getCardsInZone('p1', 'PROCESSING')).toHaveLength(0);
    expect(sanitizeGameStateForPlayer(stA, 'p2').publicCards[topA.instanceId]).toBeUndefined();

    // 选择 topB 置顶，其余 (topA) 置底
    engA.dispatchAction({
      type: 'SELECT_CHOICE_OPTION',
      playerId: 'p1',
      pendingChoiceId: stA.currentPendingChoice!.id,
      selectedIds: [topB.instanceId],
    });
    const deckAfter = engA.zoneMgr.getCardsInZone('p1', 'DECK');
    expect(deckAfter[0]!.instanceId).toBe(topB.instanceId);
    expect(deckAfter[deckAfter.length - 1]!.instanceId).toBe(topA.instanceId);

    // 5B. BP03-015 攻击时牌组顶 2 张以背面放置信号球区最下方，全程不进 PROCESSING
    const engB = createEngine(
      expandDeck('ST01', ['BP03-015']),
      expandDeck('ST02')
    );
    const stB = engB.getState();
    const nanami15 = findCards(engB, 'p1', 'BP03-015')[0]!;
    engB.fieldMgr.playRoleCard('p1', nanami15.instanceId, 0, { suppressEntryTrigger: true });
    stB.cards[nanami15.instanceId]!.turnEnteredZone = 0;
    const deckTopTwo = engB.zoneMgr.getCardsInZone('p1', 'DECK').slice(0, 2).map((c) => c.instanceId);

    engB.dispatchAction({
      type: 'DECLARE_ATTACK',
      playerId: 'p1',
      attackerCardId: nanami15.instanceId,
      targetType: 'PLAYER',
    });
    engB.dispatchAction({
      type: 'SELECT_CHOICE_OPTION',
      playerId: 'p1',
      pendingChoiceId: stB.currentPendingChoice!.id,
      selectedIds: ['opt_yes'],
    });
    for (const id of deckTopTwo) {
      expect(stB.cards[id]!.zone).toBe('SIGNAL_ORB');
      expect(stB.cards[id]!.isFaceUp).toBe(false);
    }
    expect(stB.events?.length ?? 0).toBe(0);
    expect(engB.zoneMgr.getCardsInZone('p1', 'PROCESSING')).toHaveLength(0);

    // 5C. BP03-061 私密查看顶 1 张送墓：不进 PROCESSING 且正常发射 CARD_MOVED_DECK_TO_GY
    const engC = createEngine(
      expandDeck('ST02', ['BP03-061', 'BP03-062']),
      expandDeck('ST01')
    );
    const stC = engC.getState();
    const lilith61 = findCards(engC, 'p1', 'BP03-061')[0]!;
    const millWatcher = findCards(engC, 'p1', 'BP03-062')[0]!; // cost=3
    // ST02+BP03 牌库顶送墓检验：BP03-061 查看顶牌后送墓时触发 countAsDeckToGy
    engC.zoneMgr.moveCard(lilith61.instanceId, 'HAND');
    fillCostZone(engC, 'p1', 6);
    engC.zoneMgr.moveCardToTopOfDeck(millWatcher.instanceId);

    let deckToGySeen = false;
    const origEmit = engC.triggerMgr.emit.bind(engC.triggerMgr);
    engC.triggerMgr.emit = (ev) => {
      if (ev.type === 'CARD_MOVED_DECK_TO_GY' && ev.cardInstanceId === millWatcher.instanceId) {
        deckToGySeen = true;
      }
      return origEmit(ev);
    };

    engC.dispatchAction({
      type: 'PLAY_CARD',
      playerId: 'p1',
      cardInstanceId: lilith61.instanceId,
      targetSlotIndex: 0,
    });
    expect(stC.currentPendingChoice?.effectType).toBe('CHOOSE_TRIGGER_ORDER');
    const peekMillOpt = stC.currentPendingChoice!.options.find((o) => o.label.includes('查看')) ?? stC.currentPendingChoice!.options[0]!;
    engC.dispatchAction({
      type: 'SELECT_CHOICE_OPTION',
      playerId: 'p1',
      pendingChoiceId: stC.currentPendingChoice!.id,
      selectedIds: [peekMillOpt.id],
    });
    expect(stC.currentPendingChoice?.effectType).toBe('DSL_BP03-061_PEEK_MILL');
    expect(stC.cards[millWatcher.instanceId]!.zone).toBe('DECK');
    engC.dispatchAction({
      type: 'SELECT_CHOICE_OPTION',
      playerId: 'p1',
      pendingChoiceId: stC.currentPendingChoice!.id,
      selectedIds: [millWatcher.instanceId],
    });
    expect(stC.cards[millWatcher.instanceId]!.zone).toBe('GRAVEYARD');
    expect(deckToGySeen).toBe(true);
  });

  it('6. redactHiddenCard 显式白名单剥离 slotIndex 与 partnerAttached* 等私有扩展字段', () => {
    const engine = createEngine(expandDeck('ST01'), expandDeck('ST02'));
    const state = engine.getState();

    const p2HiddenCost = engine.zoneMgr.getCardsInZone('p2', 'DECK')[0]!;
    const p1HiddenOrb = engine.zoneMgr.getCardsInZone('p1', 'DECK')[0]!;
    const p2HiddenOrb = engine.zoneMgr.getCardsInZone('p2', 'DECK')[1]!;

    engine.zoneMgr.moveCard(p2HiddenCost.instanceId, 'COST', { isFaceUp: false, isReady: true });
    engine.zoneMgr.moveCard(p1HiddenOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false });
    engine.zoneMgr.moveCard(p2HiddenOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false });

    // 注入曾可能经 ...card 展开透传的历史/协战/未来字段
    for (const c of [p2HiddenCost, p1HiddenOrb, p2HiddenOrb]) {
      c.slotIndex = 3;
      c.partnerAttachedTurn = 2;
      c.partnerAttachedFromZone = 'HAND';
      c.partnerAttachedHostTraits = ['灰鸦小队', '构造体'];
      c.enteredFromZone = 'HAND';
      c.effectivePP = 4500;
      (c as Record<string, unknown>).futureSecretMeta = 'LEAK';
    }

    const p1Pub = sanitizeGameStateForPlayer(state, 'p1');
    const maskedCards = [
      Object.values(p1Pub.publicCards).find(
        (c) => c.controllerPlayerId === 'p2' && c.zone === 'COST' && !c.isFaceUp
      )!,
      Object.values(p1Pub.publicCards).find(
        (c) => c.controllerPlayerId === 'p1' && c.zone === 'SIGNAL_ORB' && !c.isFaceUp
      )!,
      Object.values(p1Pub.publicCards).find(
        (c) => c.controllerPlayerId === 'p2' && c.zone === 'SIGNAL_ORB' && !c.isFaceUp
      )!,
    ];

    const allowedKeys = [
      'instanceId',
      'cardId',
      'cardNumber',
      'ownerPlayerId',
      'controllerPlayerId',
      'zone',
      'underneathCardIds',
      'isFaceUp',
      'isReady',
      'turnEnteredZone',
    ].sort();

    for (const masked of maskedCards) {
      expect(Object.keys(masked).sort()).toEqual(allowedKeys);
      expect('slotIndex' in masked).toBe(false);
      expect('partnerAttachedTurn' in masked).toBe(false);
      expect('partnerAttachedFromZone' in masked).toBe(false);
      expect('partnerAttachedHostTraits' in masked).toBe(false);
      expect('enteredFromZone' in masked).toBe(false);
      expect('effectivePP' in masked).toBe(false);
      expect('futureSecretMeta' in masked).toBe(false);
    }
  });

  it('7. sanitizePendingChoiceForPlayer 剥离 __dsl 并投影 7 个 UI 约束字段且不改动原状态', () => {
    const rawChoiceWithUiMeta: PendingChoice = {
      id: 'ch-ui-meta',
      playerId: 'p1',
      choiceType: 'SELECT_CARDS',
      prompt: '选择符合条件的目标',
      options: [{ id: 'c1', label: '目标1' }],
      effectType: 'DSL_CHOOSE_VAR_TEST',
      minSelections: 0,
      maxSelections: 2,
      metadata: {
        cardInstanceId: 'internal-secret-id',
        baseCostToPay: 5,
        revealed: ['c1'],
        hasOrb: true,
        __dsl: {
          cardNumber: 'TEST-001',
          vars: { secretDeckOrder: ['d1', 'd2'] },
          remainingSteps: [{ op: 'DRAW', count: 1 }],
          pendingAction: {
            kind: 'SAVE_CHOICE',
            saveToVar: 'picked',
            maxTotalCost: 6,
            distinctTraits: ['灰鸦小队', '构造体'],
            distinctTraitsError: '须选择不同特征',
            uniqueNames: true,
            uniqueCardNumbers: true,
            distinctAttributes: true,
            hasOrb: false, // 顶层已有 hasOrb=true 时应优先保留顶层值
          },
        },
      },
    };

    const rawSnapshot = JSON.stringify(rawChoiceWithUiMeta);
    const sanitized = sanitizePendingChoiceForPlayer(rawChoiceWithUiMeta);

    // 剥离 __dsl 与非白名单字段，准确保留并投影 7 个 UI 字段
    expect(sanitized.metadata).toEqual({
      maxTotalCost: 6,
      distinctTraits: ['灰鸦小队', '构造体'],
      distinctTraitsError: '须选择不同特征',
      uniqueNames: true,
      uniqueCardNumbers: true,
      distinctAttributes: true,
      hasOrb: true,
    });
    expect('__dsl' in (sanitized.metadata ?? {})).toBe(false);
    expect('cardInstanceId' in (sanitized.metadata ?? {})).toBe(false);
    expect('baseCostToPay' in (sanitized.metadata ?? {})).toBe(false);
    expect('revealed' in (sanitized.metadata ?? {})).toBe(false);
    // 绝不修改原对象
    expect(JSON.stringify(rawChoiceWithUiMeta)).toBe(rawSnapshot);

    // 若全部 7 个字段均为 undefined，则省略 metadata
    const dslOnlyChoice: PendingChoice = {
      id: 'ch-dsl-only',
      playerId: 'p1',
      choiceType: 'SELECT_OPTION',
      prompt: '确认操作',
      options: [{ id: 'opt_yes', label: '是' }],
      effectType: 'CONFIRM_TEST',
      minSelections: 1,
      maxSelections: 1,
      metadata: {
        secretInternal: 'should-be-stripped',
        __dsl: { vars: { hidden: ['x'] }, pendingAction: { kind: 'CONFIRM_YES_NO' } },
      },
    };
    const sanitizedDslOnly = sanitizePendingChoiceForPlayer(dslOnlyChoice);
    expect(sanitizedDslOnly.metadata).toBeUndefined();
    expect('metadata' in sanitizedDslOnly).toBe(false);

    // 真实引擎 BP01-060 触发 currentPendingChoice 与 CHOICE_REQUIRED：对端视图剥离 __dsl 但引擎仍可正常结算
    const engine = createEngine(
      expandDeck('ST01', ['BP01-060', 'BP01-056', 'BP01-056']),
      expandDeck('ST02')
    );
    const selena = findCards(engine, 'p1', 'BP01-060')[0]!;
    engine.zoneMgr.moveCard(selena.instanceId, 'HAND');
    fillCostZone(engine, 'p1', 4);
    const playRes = engine.dispatchAction({
      type: 'PLAY_CARD',
      playerId: 'p1',
      cardInstanceId: selena.instanceId,
      targetSlotIndex: 0,
    });
    expect(playRes.success, playRes.error).toBe(true);

    const state = engine.getState();
    expect(state.currentPendingChoice?.metadata?.__dsl).toBeDefined();

    const p1Pub = sanitizeGameStateForPlayer(state, 'p1');
    expect(p1Pub.currentPendingChoice).toBeDefined();
    expect(p1Pub.currentPendingChoice?.metadata).toBeUndefined();

    const p1Events = sanitizeGameEventsForPlayer(
      [{ type: 'CHOICE_REQUIRED', pendingChoice: state.currentPendingChoice! }],
      state,
      'p1'
    );
    const reqEvt = p1Events.find((e) => e.type === 'CHOICE_REQUIRED') as Extract<
      GameEvent,
      { type: 'CHOICE_REQUIRED' }
    >;
    expect(reqEvt).toBeDefined();
    expect(reqEvt.pendingChoice.metadata).toBeUndefined();

    // 脱敏绝不修改原 state.currentPendingChoice，后续提交 SELECT_CHOICE_OPTION 仍可正常结算
    expect(state.currentPendingChoice?.metadata?.__dsl).toBeDefined();
    const pickOptId = state.currentPendingChoice!.options[0]!.id;
    const resolveRes = engine.dispatchAction({
      type: 'SELECT_CHOICE_OPTION',
      playerId: 'p1',
      pendingChoiceId: state.currentPendingChoice!.id,
      selectedIds: [pickOptId],
    });
    expect(resolveRes.success, resolveRes.error).toBe(true);

    // 当 state.currentPendingChoice 同时混有顶层 UI 字段与 __dsl 时，剥离 __dsl 并投影保留白名单字段
    state.currentPendingChoice = rawChoiceWithUiMeta;
    const p1PubWithUi = sanitizeGameStateForPlayer(state, 'p1');
    expect(p1PubWithUi.currentPendingChoice?.metadata).toEqual({
      maxTotalCost: 6,
      distinctTraits: ['灰鸦小队', '构造体'],
      distinctTraitsError: '须选择不同特征',
      uniqueNames: true,
      uniqueCardNumbers: true,
      distinctAttributes: true,
      hasOrb: true,
    });
    const reqEventsWithUi = sanitizeGameEventsForPlayer(
      [{ type: 'CHOICE_REQUIRED', pendingChoice: rawChoiceWithUiMeta }],
      state,
      'p1'
    );
    const reqWithUi = reqEventsWithUi[0] as Extract<GameEvent, { type: 'CHOICE_REQUIRED' }>;
    expect(reqWithUi.pendingChoice.metadata).toEqual(p1PubWithUi.currentPendingChoice?.metadata);
  });

  it('8. opponentPendingChoice 隐藏私有窥视无命中、PLAY_CARD_SACRIFICE_DISCOUNT 与 CHOOSE_TRIGGER_ORDER，保留公开触发与 OPPONENT_CONFIRM_REVEAL', () => {
    const engine = createEngine(expandDeck('ST01'), expandDeck('ST02'));
    const state = engine.getState();
    const p2Public = findCards(engine, 'p2', 'ST02-001')[0]!;
    engine.fieldMgr.playRoleCard('p2', p2Public.instanceId, 0);

    // 8A. PEEK_TOP / PEEK_ZONE 私有窥视无命中 ('没有符合条件的卡牌') 必须隐藏 prompt
    state.currentPendingChoice = {
      id: 'ch-peek-miss',
      playerId: 'p2',
      choiceType: 'SELECT_CARDS',
      prompt: '查看我方牌组顶2张：没有符合条件的卡牌，请确认',
      options: [],
      effectType: 'DSL_CHOOSE_VAR_BP01-061',
      sourceCardInstanceId: p2Public.instanceId,
      minSelections: 0,
      maxSelections: 0,
    };
    expect(sanitizeGameStateForPlayer(state, 'p1').opponentPendingChoice?.prompt).toBe(
      '对方正在处理决策...'
    );

    // 实战 PR-048 PEEK_ZONE 信号球背面无雷属性卡牌命中时同样隐藏
    const prEng = createEngine(
      expandDeck('ST01'),
      expandDeck('ST02', ['PR-048', 'BP01-018'])
    );
    const prState = prEng.getState();
    endTurn(prEng);
    if (prState.phase === 'DRAW_CHARGE_PHASE') {
      prEng.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: 'p2' });
    }
    const pr048 = findCards(prEng, 'p2', 'PR-048')[0]!;
    const p2LightningCost = findCards(prEng, 'p2', 'BP01-018')[0]!;
    const nonLightningOrb = prEng.zoneMgr
      .getCardsInZone('p2', 'DECK')
      .find((c) => db.getCard(c.cardNumber)?.attribute !== 'LIGHTNING')!;
    prEng.zoneMgr.moveCard(p2LightningCost.instanceId, 'COST', { isFaceUp: true, isReady: true });
    prEng.zoneMgr.moveCard(nonLightningOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false });
    prEng.zoneMgr.moveCard(pr048.instanceId, 'HAND');
    fillCostZone(prEng, 'p2', 3);
    const prPlayRes = prEng.dispatchAction({ type: 'PLAY_CARD', playerId: 'p2', cardInstanceId: pr048.instanceId });
    expect(prPlayRes.success, prPlayRes.error).toBe(true);
    expect(
      prEng.dispatchAction({
        type: 'SELECT_CHOICE_OPTION',
        playerId: 'p2',
        pendingChoiceId: prState.currentPendingChoice!.id,
        selectedIds: ['pick_facedown_lightning'],
      }).success
    ).toBe(true);
    expect(prState.currentPendingChoice?.prompt).toContain('没有符合条件的卡牌');
    expect(sanitizeGameStateForPlayer(prState, 'p1').opponentPendingChoice?.prompt).toBe(
      '对方正在处理决策...'
    );

    // 8B. 公开卡牌未命中（'公开的牌中没有符合条件的卡牌'）与常规公开战场触发仍保留 prompt 与 effectType
    state.currentPendingChoice = {
      id: 'ch-public-reveal-miss',
      playerId: 'p2',
      choiceType: 'SELECT_CARDS',
      prompt: '公开牌组顶3张：公开的牌中没有符合条件的卡牌，请确认',
      options: [],
      effectType: 'DSL_CHOOSE_VAR_ST02-001',
      sourceCardInstanceId: p2Public.instanceId,
      minSelections: 0,
      maxSelections: 0,
    };
    expect(sanitizeGameStateForPlayer(state, 'p1').opponentPendingChoice?.prompt).toBe(
      '公开牌组顶3张：公开的牌中没有符合条件的卡牌，请确认'
    );

    state.currentPendingChoice = {
      id: 'ch-public-normal',
      playerId: 'p2',
      choiceType: 'SELECT_CARDS',
      prompt: '【露西亚·红莲】请选择战场1张目标角色',
      options: [{ id: p2Public.instanceId, label: '目标' }],
      effectType: 'PUBLIC_FIELD_CHOICE',
      sourceCardInstanceId: p2Public.instanceId,
      minSelections: 1,
      maxSelections: 1,
    };
    const pubOppChoice = sanitizeGameStateForPlayer(state, 'p1').opponentPendingChoice;
    expect(pubOppChoice?.prompt).toBe('【露西亚·红莲】请选择战场1张目标角色');
    expect(pubOppChoice?.effectType).toBe('PUBLIC_FIELD_CHOICE');

    // 8B-2. 非公开区来源（如对手手牌）同时将 prompt 与 effectType 脱敏为 HIDDEN_CHOICE
    const p2HandCard = engine.zoneMgr.getCardsInZone('p2', 'HAND')[0]!;
    state.currentPendingChoice = {
      id: 'ch-hidden-src',
      playerId: 'p2',
      choiceType: 'SELECT_OPTION',
      prompt: '含隐藏来源卡信息的提示',
      options: [{ id: 'a', label: 'A' }],
      effectType: 'SECRET_HAND_CHOICE',
      sourceCardInstanceId: p2HandCard.instanceId,
      minSelections: 1,
      maxSelections: 1,
    };
    const hiddenSrcOpp = sanitizeGameStateForPlayer(state, 'p1').opponentPendingChoice;
    expect(hiddenSrcOpp?.prompt).toBe('对方正在处理决策...');
    expect(hiddenSrcOpp?.effectType).toBe('HIDDEN_CHOICE');

    // 8C. PLAY_CARD_SACRIFICE_DISCOUNT 隐藏 prompt 且将 effectType 脱敏为 HIDDEN_CHOICE
    state.currentPendingChoice = {
      id: 'ch-sac-discount',
      playerId: 'p2',
      choiceType: 'SELECT_CARDS',
      prompt: '【露娜·终焉】可选择将 1 张符合条件的卡牌放置到墓地，使该牌费用变为 2：',
      options: [],
      effectType: 'PLAY_CARD_SACRIFICE_DISCOUNT',
      sourceCardInstanceId: p2Public.instanceId,
      minSelections: 0,
      maxSelections: 1,
    };
    const sacOpp = sanitizeGameStateForPlayer(state, 'p1').opponentPendingChoice;
    expect(sacOpp?.prompt).toBe('对方正在处理决策...');
    expect(sacOpp?.effectType).toBe('HIDDEN_CHOICE');

    // 8D. CHOOSE_TRIGGER_ORDER 与未明确属于公开触发（缺 sourceCardInstanceId）隐藏 prompt
    state.currentPendingChoice = {
      id: 'ch-trig-order',
      playerId: 'p2',
      choiceType: 'SELECT_OPTION',
      prompt: '共有 2 项自动能力同时处于待机状态 (8.5.1 / 8.7.3)，请选择优先发动哪一项：',
      options: [{ id: 't1', label: '隐藏能力' }],
      effectType: 'CHOOSE_TRIGGER_ORDER',
      minSelections: 1,
      maxSelections: 1,
    };
    const trigOrderOpp = sanitizeGameStateForPlayer(state, 'p1').opponentPendingChoice;
    expect(trigOrderOpp?.prompt).toBe('对方正在处理决策...');
    expect(trigOrderOpp?.effectType).toBe('CHOOSE_TRIGGER_ORDER');

    state.currentPendingChoice = {
      id: 'ch-unknown-source',
      playerId: 'p2',
      choiceType: 'SELECT_OPTION',
      prompt: '未指定公开来源卡的私有提示',
      options: [{ id: 'x', label: 'X' }],
      effectType: 'GENERIC_CHOICE',
      minSelections: 1,
      maxSelections: 1,
    };
    expect(sanitizeGameStateForPlayer(state, 'p1').opponentPendingChoice?.prompt).toBe(
      '对方正在处理决策...'
    );

    // 8E. OPPONENT_CONFIRM_REVEAL 正常可见
    state.currentPendingChoice = {
      id: 'ch-reveal-confirm',
      playerId: 'p2',
      choiceType: 'SELECT_OPTION',
      prompt: '对手公开了卡牌，请查阅确认',
      options: [{ id: 'confirm', label: '确认' }],
      effectType: 'OPPONENT_CONFIRM_REVEAL',
      minSelections: 1,
      maxSelections: 1,
    };
    const revealOpp = sanitizeGameStateForPlayer(state, 'p1').opponentPendingChoice;
    expect(revealOpp?.prompt).toBe('对手公开了卡牌，请查阅确认');
    expect(revealOpp?.effectType).toBe('OPPONENT_CONFIRM_REVEAL');
  });

  it('9. CHOICE_RESOLVED 对己方选择的隐藏背面信号球与牌库卡同样剥离持久 instanceId', () => {
    const engine = createEngine(expandDeck('ST01'), expandDeck('ST02'));
    const state = engine.getState();

    const p1HiddenOrb = engine.zoneMgr.getCardsInZone('p1', 'DECK')[0]!;
    const p1DeckCard = engine.zoneMgr.getCardsInZone('p1', 'DECK')[1]!;
    const p1HandCard = engine.zoneMgr.getCardsInZone('p1', 'HAND')[0]!;
    const p1FieldCard = findCards(engine, 'p1', 'ST01-001')[0]!;
    engine.fieldMgr.playRoleCard('p1', p1FieldCard.instanceId, 0);
    engine.zoneMgr.moveCard(p1HiddenOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false });

    const events: GameEvent[] = [
      {
        type: 'CHOICE_RESOLVED',
        playerId: 'p1',
        pendingChoiceId: 'c-p1-self',
        selectedIds: [
          p1HiddenOrb.instanceId,
          p1DeckCard.instanceId,
          p1HandCard.instanceId,
          p1FieldCard.instanceId,
          'opt_yes',
        ],
      },
    ];

    const p1Events = sanitizeGameEventsForPlayer(events, state, 'p1');
    const p1Resolved = p1Events[0] as Extract<GameEvent, { type: 'CHOICE_RESOLVED' }>;
    expect(p1Resolved.selectedIds).toEqual([
      'REDACTED',
      'REDACTED',
      p1HandCard.instanceId,
      p1FieldCard.instanceId,
      'opt_yes',
    ]);

    // 对手视角仍将手牌与非卡牌选项 ID 统一脱敏，仅保留公开区卡牌 ID
    const p2Events = sanitizeGameEventsForPlayer(events, state, 'p2');
    const p2Resolved = p2Events[0] as Extract<GameEvent, { type: 'CHOICE_RESOLVED' }>;
    expect(p2Resolved.selectedIds).toEqual([
      'REDACTED',
      'REDACTED',
      'REDACTED',
      p1FieldCard.instanceId,
      'REDACTED',
    ]);

    // 原始事件对象未被修改
    expect((events[0] as Extract<GameEvent, { type: 'CHOICE_RESOLVED' }>).selectedIds[0]).toBe(
      p1HiddenOrb.instanceId
    );
  });

  it('10. players[opp].turnAbilityUsage 过滤隐藏区卡牌键并保留公开区与非实例键', () => {
    const engine = createEngine(expandDeck('ST01'), expandDeck('ST02'));
    const state = engine.getState();

    const p2Hand = engine.zoneMgr.getCardsInZone('p2', 'HAND')[0]!;
    const p2Deck = engine.zoneMgr.getCardsInZone('p2', 'DECK')[0]!;
    const p2HiddenOrb = engine.zoneMgr.getCardsInZone('p2', 'DECK')[1]!;
    const p2HiddenCost = engine.zoneMgr.getCardsInZone('p2', 'DECK')[2]!;
    const p2Public = findCards(engine, 'p2', 'ST02-001')[0]!;
    const p1HiddenOrb = engine.zoneMgr.getCardsInZone('p1', 'DECK')[0]!;

    engine.fieldMgr.playRoleCard('p2', p2Public.instanceId, 0);
    engine.zoneMgr.moveCard(p2HiddenOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false });
    engine.zoneMgr.moveCard(p2HiddenCost.instanceId, 'COST', { isFaceUp: false, isReady: true });
    engine.zoneMgr.moveCard(p1HiddenOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false });

    state.players.p2!.turnAbilityUsage = {
      [p2Hand.instanceId]: 1,
      [`${p2Hand.instanceId}:HAND_ACT`]: 1,
      [`${p2Deck.instanceId}:DECK_TRIG`]: 1,
      [`${p2HiddenOrb.instanceId}:ORB_TRIG`]: 1,
      [`${p2HiddenCost.instanceId}:COST_TRIG`]: 1,
      [p2Public.instanceId]: 1,
      [`${p2Public.instanceId}:ASSIST`]: 1,
      'BP04-028:INSTANT': 1,
    };
    state.players.p1!.turnAbilityUsage = {
      [`${p1HiddenOrb.instanceId}:SELF_ORB`]: 1,
    };

    const p1Pub = sanitizeGameStateForPlayer(state, 'p1');
    expect(p1Pub.players.p2!.turnAbilityUsage).toEqual({
      [p2Public.instanceId]: 1,
      [`${p2Public.instanceId}:ASSIST`]: 1,
      'BP04-028:INSTANT': 1,
    });
    // 己方记录完整保留
    expect(p1Pub.players.p1!.turnAbilityUsage).toEqual({
      [`${p1HiddenOrb.instanceId}:SELF_ORB`]: 1,
    });
    // 原 state.players.p2.turnAbilityUsage 未被修改
    expect(state.players.p2!.turnAbilityUsage[p2Hand.instanceId]).toBe(1);
    expect(state.players.p2!.turnAbilityUsage[`${p2HiddenOrb.instanceId}:ORB_TRIG`]).toBe(1);
  });

  it('11. CARD_MOVED 仅在 revealToOpponent 为 true 时保留对对手确认的实体信息，常规背面移入仍脱敏为 HIDDEN_CARD', () => {
    const engine = createEngine(expandDeck('ST01'), expandDeck('ST02'));
    const state = engine.getState();

    const p1SecretOrb = engine.zoneMgr.getCardsInZone('p1', 'HAND')[0]!;
    const p1ConfirmedOrb = engine.zoneMgr.getCardsInZone('p1', 'HAND')[1]!;

    const evtBefore = engine.getEvents().length;
    expect(engine.zoneMgr.moveCard(p1SecretOrb.instanceId, 'SIGNAL_ORB', { isFaceUp: false, toBottom: true })).toBe(
      true
    );
    expect(
      engine.zoneMgr.moveCard(p1ConfirmedOrb.instanceId, 'SIGNAL_ORB', {
        isFaceUp: false,
        toBottom: true,
        revealToOpponent: true,
      })
    ).toBe(true);

    const p2Events = sanitizeGameEventsForPlayer(engine.getEvents().slice(evtBefore), state, 'p2');
    const secretEvt = p2Events.find((e) => e.type === 'CARD_MOVED' && e.cardInstanceId === 'HIDDEN_CARD');
    const confirmedEvt = p2Events.find(
      (e) =>
        e.type === 'CARD_MOVED' &&
        e.cardInstanceId === p1ConfirmedOrb.instanceId &&
        e.revealedToOpponent === true &&
        e.revealedCardNumber === p1ConfirmedOrb.cardNumber
    );
    expect(secretEvt).toBeDefined();
    expect(confirmedEvt).toBeDefined();
    const p2Pub = sanitizeGameStateForPlayer(state, 'p2');
    expect(p2Pub.publicCards[p1ConfirmedOrb.instanceId]).toBeUndefined();
    expect(
      Object.values(p2Pub.publicCards).some(
        (c) => c.zone === 'SIGNAL_ORB' && c.controllerPlayerId === 'p1' && c.cardNumber === 'HIDDEN_ORB'
      )
    ).toBe(true);
  });
});
