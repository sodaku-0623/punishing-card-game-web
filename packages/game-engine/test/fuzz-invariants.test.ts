import { describe, it, expect } from 'vitest';
import {
  CardInstance,
  CardType,
  CardVersionData,
  ElementAttribute,
  GameAction,
  GameEvent,
  GameState,
  PendingChoice,
  PublicGameState,
  SignalOrbType,
} from '@zhanshuang/shared';
import {
  DeckCardInput,
  OFFICIAL_STARTER_DECKS,
  extractCoreCardNumber,
  validateDeck,
} from '@zhanshuang/game-rules';
import {
  GameEngine,
  MemoryCardDatabase,
  OFFICIAL_CARDS_DATA,
  SeedRng,
  getAttachedEquipmentIds,
  getSlotRoleId,
  isCardVisibleToPlayer,
  sanitizeGameEventsForPlayer,
} from '../src/index.js';

const db = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);

function expandPresetDeck(presetId: 'ST01' | 'ST02' | 'ST03'): string[] {
  const deck = OFFICIAL_STARTER_DECKS.find((d) => d.name.includes(`(${presetId})`))!;
  const list: string[] = [];
  for (const entry of deck.cards) {
    for (let i = 0; i < entry.count; i++) list.push(entry.cardNumber);
  }
  return list;
}

function getPackTag(cardNumber: string): string {
  const idx = cardNumber.indexOf('-');
  return idx > 0 ? cardNumber.slice(0, idx) : cardNumber;
}

function toDeckValidationInputs(cardNumbers: string[]): DeckCardInput[] {
  const map = new Map<string, DeckCardInput>();
  for (const num of cardNumbers) {
    const def = db.getCard(num);
    if (!def) {
      throw new Error(`未知官方卡牌编号: ${num}`);
    }
    const prev = map.get(def.cardNumber);
    if (prev) {
      prev.count += 1;
    } else {
      map.set(def.cardNumber, {
        cardId: def.id,
        cardNumber: def.cardNumber,
        name: def.name,
        signalOrb: def.signalOrb,
        count: 1,
      });
    }
  }
  return Array.from(map.values());
}

interface RandomDeckTheme {
  label: string;
  primaryAttributes: ElementAttribute[];
  preferredPacks: string[];
  seedCards: string[];
  includeVariants?: boolean;
}

/**
 * 基于 OFFICIAL_CARDS_DATA (490 张全卡池) 与 SeedRng 构建 100% 通过 validateDeck 的合法随机对抗卡组
 */
function buildRandomValidDeckFromPool(rng: SeedRng, theme: RandomDeckTheme): string[] {
  const copiesByCore: Record<string, number> = {};
  const mainCards: string[] = [];

  const canAddCard = (def: CardVersionData): boolean => {
    const core = extractCoreCardNumber(def.cardNumber);
    return (copiesByCore[core] ?? 0) < 4;
  };

  const addCard = (def: CardVersionData): boolean => {
    if (!canAddCard(def)) return false;
    const core = extractCoreCardNumber(def.cardNumber);
    copiesByCore[core] = (copiesByCore[core] ?? 0) + 1;
    mainCards.push(def.cardNumber);
    return true;
  };

  // 1. 信号球硬性构成 (5.1.2.c): 红/蓝/黄各 4 张，从全卡池对应信号球中随机抽取
  const pickOrbsByColor = (color: SignalOrbType): string[] => {
    const pool = OFFICIAL_CARDS_DATA.filter((c) => c.signalOrb === color);
    const preferred = pool.filter((c) => theme.preferredPacks.includes(getPackTag(c.cardNumber)));
    const sourcePool = preferred.length > 0 ? [...preferred, ...pool] : pool;
    const picked: string[] = [];
    for (let guard = 0; guard < 120 && picked.length < 4; guard++) {
      const candidate = sourcePool[Math.floor(rng.next() * sourcePool.length)]!;
      const core = extractCoreCardNumber(candidate.cardNumber);
      if ((copiesByCore[core] ?? 0) >= 4) continue;
      copiesByCore[core] = (copiesByCore[core] ?? 0) + 1;
      picked.push(candidate.cardNumber);
    }
    return picked;
  };

  const orbCards = [
    ...pickOrbsByColor(SignalOrbType.RED),
    ...pickOrbsByColor(SignalOrbType.BLUE),
    ...pickOrbsByColor(SignalOrbType.YELLOW),
  ];

  // 2. 注入该主题的核心种子卡 (涵盖升变链、协战宿主/搭档、非战术瞬时、装备、辅助机)
  for (const seedNum of theme.seedCards) {
    if (mainCards.length >= 38) break;
    const def = db.getCard(seedNum);
    if (def && !def.signalOrb) {
      addCard(def);
    }
  }

  // 若启用异画测试，混入异画版本卡 (核心编号受 validateDeck 同源计数限制)
  if (theme.includeVariants) {
    const variantPool = OFFICIAL_CARDS_DATA.filter(
      (c) => c.cardNumber !== extractCoreCardNumber(c.cardNumber) && !c.signalOrb
    );
    for (const vDef of variantPool) {
      if (mainCards.length >= 38) break;
      if (rng.next() < 0.75) {
        addCard(vDef);
      }
    }
  }

  // 3. 保证主属性低费铺垫 (费 <= 4 的角色/装备/辅助机，保证开局明费和低费出牌流畅)
  const nonOrbPool = OFFICIAL_CARDS_DATA.filter((c) => !c.signalOrb);
  const lowCostPrimaryPool = nonOrbPool.filter(
    (c) =>
      theme.primaryAttributes.includes(c.attribute) &&
      c.cost <= 4 &&
      (c.cardType === CardType.ROLE || c.cardType === CardType.EQUIPMENT || c.cardType === CardType.ASSIST)
  );
  const preferredLowCostPool = lowCostPrimaryPool.filter((c) =>
    theme.preferredPacks.includes(getPackTag(c.cardNumber))
  );
  const lowPool = preferredLowCostPool.length >= 6 ? preferredLowCostPool : lowCostPrimaryPool;

  for (let i = 0; i < 16 && mainCards.length < 38 && lowPool.length > 0; i++) {
    const pick = lowPool[Math.floor(rng.next() * lowPool.length)]!;
    addCard(pick);
  }

  // 4. 补足跨弹装备与辅助机与升变/瞬时卡
  const equipAssistPool = nonOrbPool.filter(
    (c) =>
      (c.cardType === CardType.EQUIPMENT || c.cardType === CardType.ASSIST) &&
      (theme.primaryAttributes.includes(c.attribute) || rng.next() < 0.25)
  );
  for (let i = 0; i < 4 && mainCards.length < 38 && equipAssistPool.length > 0; i++) {
    const pick = equipAssistPool[Math.floor(rng.next() * equipAssistPool.length)]!;
    addCard(pick);
  }

  // 5. 其余卡位按主属性 + 跨全 490 卡池随机抽样填满至 38 张主牌 (合计 50 张)
  const primaryPool = nonOrbPool.filter((c) => theme.primaryAttributes.includes(c.attribute));
  const preferredPool = nonOrbPool.filter((c) => theme.preferredPacks.includes(getPackTag(c.cardNumber)));

  for (let guard = 0; guard < 1000 && mainCards.length < 38; guard++) {
    const r = rng.next();
    let pool = primaryPool;
    if (r < 0.55 && primaryPool.length > 0) {
      pool = primaryPool;
    } else if (r < 0.8 && preferredPool.length > 0) {
      pool = preferredPool;
    } else {
      pool = nonOrbPool;
    }
    const pick = pool[Math.floor(rng.next() * pool.length)]!;
    addCard(pick);
  }

  const fullDeck = [...orbCards, ...mainCards];
  const validation = validateDeck(toDeckValidationInputs(fullDeck));
  if (!validation.isValid) {
    throw new Error(`随机构筑卡组未通过 validateDeck (${theme.label}): ${validation.errors.join('; ')}`);
  }
  return fullDeck;
}

/**
 * 4.3 不变量校验：卡牌守恒、费用派生一致、卡位/附属一致、上限与规则合规
 */
function assertGameInvariants(engine: GameEngine, expectedTotalCards = 100): void {
  const state = engine.getState();
  const entries = Object.entries(state.cards);

  // 1. 卡牌守恒 (每方 50 张，合计 100 张；键值与 instanceId 一致)
  expect(entries.length).toBe(expectedTotalCards);
  for (const [key, card] of entries) {
    expect(card.instanceId).toBe(key);
  }

  const allCards = entries.map(([, c]) => c);
  for (const pid of Object.keys(state.players)) {
    const owned = allCards.filter((c) => c.ownerPlayerId === pid);
    expect(owned.length).toBe(50);

    const player = state.players[pid]!;
    expect(player.erosionCount).toBeGreaterThanOrEqual(0);

    // 2. 费用统计与实际 COST 区域严格一致 (3.6)
    const costCards = engine.zoneMgr.getCardsInZone(pid, 'COST');
    const openCards = costCards.filter((c) => c.isFaceUp);
    const readyOpen = openCards.filter((c) => c.isReady);
    const hiddenCards = costCards.filter((c) => !c.isFaceUp);
    expect(player.openCostCount).toBe(openCards.length);
    expect(player.availableOpenCostCount).toBe(readyOpen.length);
    expect(player.exhaustedOpenCostCount).toBe(openCards.length - readyOpen.length);
    expect(player.hiddenCostCount).toBe(hiddenCards.length);
    expect(player.totalCostCount).toBe(costCards.length);
    expect(costCards.length).toBeLessThanOrEqual(engine.zoneMgr.getMaxCostZoneCapacity(pid));

    // 3. 战场卡位合法：无重复引用、且指向 BATTLEFIELD 中的己方卡牌，附属指针一致
    const slots = state.battlefields[pid] ?? [];
    const seen = new Set<string>();
    let assistCount = 0;
    for (const slot of slots) {
      for (const cid of [slot.roleCardId, slot.standaloneEquipmentId, slot.assistCardId]) {
        if (!cid) continue;
        expect(seen.has(cid)).toBe(false);
        seen.add(cid);
        const card = state.cards[cid];
        expect(card).toBeDefined();
        expect(card!.zone).toBe('BATTLEFIELD');
        expect(card!.controllerPlayerId).toBe(pid);

        if (cid === slot.assistCardId && engine.continuousEffects.getEffectiveCardType(cid) === CardType.ASSIST) {
          assistCount += 1;
        }

        // 检查下方牌与装备、搭档指针不重复且同在 BATTLEFIELD
        for (const uid of card!.underneathCardIds ?? []) {
          expect(seen.has(uid)).toBe(false);
          seen.add(uid);
          const uCard = state.cards[uid];
          expect(uCard).toBeDefined();
          expect(uCard!.zone).toBe('BATTLEFIELD');
          expect(uCard!.controllerPlayerId).toBe(pid);
        }
        for (const eqId of getAttachedEquipmentIds(card!)) {
          expect(seen.has(eqId)).toBe(false);
          seen.add(eqId);
          const eqCard = state.cards[eqId];
          expect(eqCard).toBeDefined();
          expect(eqCard!.zone).toBe('BATTLEFIELD');
          expect(eqCard!.controllerPlayerId).toBe(pid);
        }
        if (card!.partnerCardId) {
          const partner = state.cards[card!.partnerCardId];
          expect(partner).toBeDefined();
          expect(seen.has(partner!.instanceId)).toBe(false);
          seen.add(partner!.instanceId);
          expect(partner!.zone).toBe('BATTLEFIELD');
          expect(partner!.controllerPlayerId).toBe(pid);
          expect(partner!.partnerOfCardId).toBe(card!.instanceId);
        }
      }
    }

    // 9.5.4 无挂起辅助机选择且无持续帧时，最多 1 张辅助机；10.18.2.a 处理区至多 1 张浮空卡
    if (!state.currentPendingChoice && !state.pendingDslContinuations?.length) {
      expect(assistCount).toBeLessThanOrEqual(1);
    }
    const airborneCards = engine.zoneMgr.getCardsInZone(pid, 'PROCESSING').filter((c) => c.isAirborne);
    expect(airborneCards.length).toBeLessThanOrEqual(1);
  }
}

/**
 * 4.5 全链路隐藏信息防泄漏校验：
 * - 对手手牌、牌库、暗费
 * - 己方与对手背面信号球
 * - opponentPendingChoice 与 pendingTriggers
 * - sanitizeGameEventsForPlayer 历史事件脱敏
 */
function assertNoHiddenInfoLeak(engine: GameEngine): void {
  const state: GameState = engine.getState();
  const playerIds = Object.keys(state.players);
  const rawEvents = engine.getEvents();

  for (const viewerId of playerIds) {
    const opponentId = playerIds.find((id) => id !== viewerId)!;
    const pub: PublicGameState = engine.getPublicState(viewerId);

    // 收集对 viewerId 不可见的全部秘密卡 ID（用于交叉核对绝不泄露）
    const hiddenCardIdsForViewer = new Set<string>();
    const visibleCardNumbers = new Set<string>();
    for (const c of Object.values(state.cards)) {
      if (isCardVisibleToPlayer(c, viewerId)) {
        visibleCardNumbers.add(c.cardNumber);
      } else {
        hiddenCardIdsForViewer.add(c.instanceId);
      }
    }
    // 仅存在于秘密区（未在任何公开区/己方手牌/己方暗费出现过）的专属卡号
    const secretOnlyCardNumbers = new Set<string>();
    for (const c of Object.values(state.cards)) {
      if (!isCardVisibleToPlayer(c, viewerId) && !visibleCardNumbers.has(c.cardNumber)) {
        secretOnlyCardNumbers.add(c.cardNumber);
      }
    }

    // 1. publicCards 校验：对手 HAND/DECK、对手暗费、以及双方（含己方！）背面信号球的真实 instanceId 均不得出现在 publicCards
    const maskedRealIds = new Set(
      Object.values(state.cards)
        .filter(
          (c) =>
            (c.zone === 'COST' && !c.isFaceUp && c.controllerPlayerId === opponentId) ||
            (c.zone === 'SIGNAL_ORB' && !c.isFaceUp)
        )
        .map((c) => c.instanceId)
    );

    let selfFaceDownOrbRealCount = 0;
    let oppFaceDownOrbRealCount = 0;
    for (const c of Object.values(state.cards)) {
      if (c.zone === 'SIGNAL_ORB' && !c.isFaceUp) {
        if (c.controllerPlayerId === viewerId) selfFaceDownOrbRealCount++;
        else oppFaceDownOrbRealCount++;
      }
    }
    let selfFaceDownOrbMaskedCount = 0;
    let oppFaceDownOrbMaskedCount = 0;

    for (const [key, card] of Object.entries(pub.publicCards)) {
      expect(maskedRealIds.has(key)).toBe(false);
      expect(maskedRealIds.has(card.instanceId)).toBe(false);

      // 己方背面信号球与对手背面信号球必须同样彻底脱敏
      if (card.zone === 'SIGNAL_ORB' && !card.isFaceUp) {
        expect(card.instanceId.startsWith(`hidden-orb:${card.controllerPlayerId}:`)).toBe(true);
        expect(card.cardNumber).toBe('HIDDEN_ORB');
        expect(card.cardId).toBe('HIDDEN_ORB');
        expect(card.imageUrl).toBeUndefined();
        expect(card.modifiers).toBeUndefined();
        expect(card.enteredFromZone).toBeUndefined();
        expect(card.turnEnteredZone).toBe(0);
        expect(card.effectivePP).toBeUndefined();
        expect(card.effectiveDP).toBeUndefined();
        expect(card.effectiveKeywords).toBeUndefined();
        expect(card.effectiveTraits).toBeUndefined();
        expect(card.effectiveProhibitions).toBeUndefined();
        expect(card.effectiveOrbColors).toBeUndefined();
        expect(card.effectiveOrbValue).toBeUndefined();
        if (card.controllerPlayerId === viewerId) selfFaceDownOrbMaskedCount++;
        else oppFaceDownOrbMaskedCount++;
      }

      if (card.controllerPlayerId === opponentId) {
        expect(card.zone).not.toBe('HAND');
        expect(card.zone).not.toBe('DECK');

        // 对手背面暗费彻底脱敏
        if (card.zone === 'COST' && !card.isFaceUp) {
          expect(card.instanceId.startsWith(`hidden-cost:${opponentId}:`)).toBe(true);
          expect(card.cardNumber).toBe('HIDDEN_COST');
          expect(card.cardId).toBe('HIDDEN_COST');
          expect(card.imageUrl).toBeUndefined();
          expect(card.modifiers).toBeUndefined();
          expect(card.enteredFromZone).toBeUndefined();
          expect(card.turnEnteredZone).toBe(0);
          expect(card.effectivePP).toBeUndefined();
          expect(card.effectiveDP).toBeUndefined();
          expect(card.effectiveKeywords).toBeUndefined();
          expect(card.effectiveTraits).toBeUndefined();
        }
      }
    }
    expect(selfFaceDownOrbMaskedCount).toBe(selfFaceDownOrbRealCount);
    expect(oppFaceDownOrbMaskedCount).toBe(oppFaceDownOrbRealCount);

    // 2. 对手秘密卡牌绝不出现在己方 myHandCards
    for (const card of pub.myHandCards ?? []) {
      expect(hiddenCardIdsForViewer.has(card.instanceId)).toBe(false);
      expect(card.controllerPlayerId).toBe(viewerId);
      expect(card.zone).toBe('HAND');
    }

    // 3. 待处理决策与 opponentPendingChoice 脱敏检查
    if (state.currentPendingChoice) {
      if (state.currentPendingChoice.playerId !== viewerId) {
        expect(pub.currentPendingChoice).toBeUndefined();
        expect(pub.opponentPendingChoice).toBeDefined();
        const oppChoice = pub.opponentPendingChoice!;
        // 仅允许投影 playerId / prompt / effectType 白名单字段，绝不含 options / metadata / __dsl
        expect(Object.keys(oppChoice).every((k) => k === 'playerId' || k === 'prompt' || k === 'effectType')).toBe(true);
        const rawOppChoiceJson = JSON.stringify(oppChoice);
        expect(rawOppChoiceJson).not.toContain('__dsl');
        expect(rawOppChoiceJson).not.toContain('pendingAction');

        const srcId = state.currentPendingChoice.sourceCardInstanceId;
        const src = srcId ? state.cards[srcId] : undefined;
        const hiddenSource = Boolean(src && !isCardVisibleToPlayer(src, viewerId));
        const isPublicSource = Boolean(src && isCardVisibleToPlayer(src, viewerId));
        const isSensitiveEffect =
          state.currentPendingChoice.effectType === 'PLAY_CARD_SACRIFICE_DISCOUNT' ||
          state.currentPendingChoice.effectType === 'CHOOSE_TRIGGER_ORDER';
        const promptText = state.currentPendingChoice.prompt ?? '';
        const isPrivatePeekMiss =
          promptText.includes('没有符合条件的卡牌') &&
          !promptText.includes('公开的牌中没有符合条件的卡牌');
        const shouldRedactPrompt =
          state.currentPendingChoice.effectType !== 'OPPONENT_CONFIRM_REVEAL' &&
          (hiddenSource || isSensitiveEffect || isPrivatePeekMiss || !isPublicSource);
        const shouldRedactEffectType =
          hiddenSource || state.currentPendingChoice.effectType === 'PLAY_CARD_SACRIFICE_DISCOUNT';

        if (shouldRedactPrompt) {
          expect(oppChoice.prompt).toBe('对方正在处理决策...');
        }
        if (shouldRedactEffectType) {
          expect(oppChoice.effectType).toBe('HIDDEN_CHOICE');
        }
        // 对手决策绝不能泄露任何隐藏实例 ID (精确字符串值校验，避免 card-6 误命中 card-67) 或仅在秘密区出现的卡号
        for (const hid of hiddenCardIdsForViewer) {
          expect(rawOppChoiceJson).not.toContain(`"${hid}"`);
        }
        for (const secNum of secretOnlyCardNumbers) {
          expect(oppChoice.prompt).not.toContain(secNum);
        }
      } else {
        expect(pub.currentPendingChoice).toBeDefined();
        expect(pub.opponentPendingChoice).toBeUndefined();
        const selfChoiceJson = JSON.stringify(pub.currentPendingChoice);
        expect(selfChoiceJson).not.toContain('__dsl');
        expect(selfChoiceJson).not.toContain('pendingAction');
      }
    }

    // 4. pendingTriggers 脱敏检查：来源位于不可见区域的触发器不得泄露真实 ID、卡号或文本
    if (state.pendingTriggers && state.pendingTriggers.length > 0) {
      expect(pub.pendingTriggers?.length).toBe(state.pendingTriggers.length);
      const triggersJson = JSON.stringify(pub.pendingTriggers);
      expect(triggersJson).not.toContain('__dsl');
      for (let i = 0; i < state.pendingTriggers.length; i++) {
        const rawTrig = state.pendingTriggers[i]!;
        const pubTrig = pub.pendingTriggers![i]!;
        const src = state.cards[rawTrig.sourceCardInstanceId];
        if (src && !isCardVisibleToPlayer(src, viewerId)) {
          expect(pubTrig.sourceCardInstanceId).toBe(`hidden-trigger:${i}`);
          expect(pubTrig.sourceCardNumber).toBe('HIDDEN_CARD');
          expect(pubTrig.label).toBe('隐藏区域的自动能力');
          expect(triggersJson).not.toContain(`"${rawTrig.sourceCardInstanceId}"`);
        }
        expect(hiddenCardIdsForViewer.has(pubTrig.sourceCardInstanceId)).toBe(false);
      }
      for (const hid of hiddenCardIdsForViewer) {
        expect(triggersJson).not.toContain(`"${hid}"`);
      }
    }

    // 5. GameEvent[] 事件脱敏：显式调用 sanitizeGameEventsForPlayer(events, state, viewerId)
    const sanitizedEvents: GameEvent[] = sanitizeGameEventsForPlayer(rawEvents, state, viewerId);
    expect(sanitizedEvents.length).toBeLessThanOrEqual(rawEvents.length);
    for (const evt of sanitizedEvents) {
      if (evt.type === 'GAME_STARTED') {
        expect(evt.seed).toBe(0);
      } else if (evt.type === 'CARDS_DRAWN' && evt.playerId === opponentId) {
        expect(evt.drawnCardIds).toBeUndefined();
      } else if (evt.type === 'CARD_MOVED') {
        const card = state.cards[evt.cardInstanceId];
        const fromVisible =
          evt.fromZone === 'BATTLEFIELD' || evt.fromZone === 'GRAVEYARD' || evt.fromZone === 'PROCESSING';
        const toVisible =
          evt.toZone === 'BATTLEFIELD' ||
          evt.toZone === 'GRAVEYARD' ||
          evt.toZone === 'PROCESSING' ||
          (evt.toZone === 'SIGNAL_ORB' && evt.isFaceUp) ||
          (evt.toZone === 'COST' && (evt.isFaceUp || card?.controllerPlayerId === viewerId)) ||
          (evt.toZone === 'HAND' && card?.controllerPlayerId === viewerId);
        if (!fromVisible && !toVisible && !evt.revealedToOpponent) {
          expect(evt.cardInstanceId).toBe('HIDDEN_CARD');
        }
      } else if (evt.type === 'COST_PAID') {
        for (const id of [...evt.openCostTappedIds, ...evt.hiddenCostDiscardedIds]) {
          expect(hiddenCardIdsForViewer.has(id)).toBe(false);
        }
      } else if (evt.type === 'CHOICE_REQUIRED') {
        expect(evt.pendingChoice.playerId).toBe(viewerId);
        const cj = JSON.stringify(evt.pendingChoice);
        expect(cj).not.toContain('__dsl');
        expect(cj).not.toContain('pendingAction');
      } else if (evt.type === 'CHOICE_RESOLVED') {
        for (const sid of evt.selectedIds) {
          expect(hiddenCardIdsForViewer.has(sid)).toBe(false);
        }
      } else if (evt.type === 'ABILITY_ACTIVATED') {
        expect(hiddenCardIdsForViewer.has(evt.cardInstanceId)).toBe(false);
        if (evt.cardInstanceId === 'HIDDEN_CARD') {
          expect(evt.abilityName).toBe('隐藏区域能力');
          expect(evt.rulesText).toBe('');
        }
      }
    }
  }
}

/**
 * 辅助：从玩家当前费用区构造合法自选支付数组 (遵循 BP03-080 优先暗费规则)
 */
function pickPayableCostIds(engine: GameEngine, playerId: string, amount: number, rng: SeedRng): string[] | undefined {
  if (amount <= 0) return [];
  const state = engine.getState();
  const costCards = engine.zoneMgr.getCardsInZone(playerId, 'COST');
  const readyOpen = costCards.filter((c) => c.isFaceUp && c.isReady);
  const hidden = costCards.filter((c) => !c.isFaceUp);
  if (readyOpen.length + hidden.length < amount) return undefined;

  const oppId = playerId === state.activePlayerId ? state.nonActivePlayerId : state.activePlayerId;
  const mustPayHiddenFirst =
    state.activePlayerId === playerId &&
    engine.fieldMgr.getSlots(oppId).some((s) => {
      const rid = getSlotRoleId(state, s, engine.continuousEffects, db);
      const rc = rid ? state.cards[rid] : undefined;
      return Boolean(rc && rc.cardNumber === 'BP03-080' && !engine.continuousEffects.hasLostInherentAbilities(rc.instanceId));
    });

  if (mustPayHiddenFirst) {
    return [...hidden.map((c) => c.instanceId), ...readyOpen.map((c) => c.instanceId)].slice(0, amount);
  }
  const pool = rng.next() < 0.5 ? [...readyOpen, ...hidden] : [...hidden, ...readyOpen];
  return pool.slice(0, amount).map((c) => c.instanceId);
}

/**
 * 辅助：在信号球区中查找满足条件的相邻信号球组合 (支持 1~3 球与单张等效 3 球)
 */
function findAdjacentOrbGroup(
  engine: GameEngine,
  playerId: string,
  requiredCount: number,
  filter: 'ANY' | 'SAME' | 'RED' | 'BLUE' | 'YELLOW'
): string[] | undefined {
  const orbs = engine.zoneMgr.getCardsInZone(playerId, 'SIGNAL_ORB');
  const infos = orbs.map((c) => engine.continuousEffects.getEffectiveOrbInfo(c.instanceId));

  for (let start = 0; start < orbs.length; start++) {
    let sum = 0;
    const ids: string[] = [];
    const colorSets: string[][] = [];
    for (let end = start; end < orbs.length && end < start + requiredCount; end++) {
      const info = infos[end]!;
      if (!info.isOrb || info.cannotEliminate) break;
      if (filter !== 'ANY' && filter !== 'SAME' && !info.colors.includes(filter)) break;
      ids.push(orbs[end]!.instanceId);
      colorSets.push(info.colors);
      sum += info.orbValue;
      if (sum === requiredCount) {
        if (filter === 'SAME') {
          const common = colorSets[0]?.some((col) => colorSets.every((s) => s.includes(col)));
          if (!common) break;
        }
        return ids;
      }
      if (sum > requiredCount) break;
    }
  }
  return undefined;
}

/**
 * 辅助：根据 PendingChoice 选项 payload 尽量构造满足去重/费用上限等约束的选项子集
 */
function buildChoiceSelection(choice: PendingChoice, rng: SeedRng): string[] {
  const eligible = choice.options.filter(
    (o) => (o.payload as { eligible?: boolean } | undefined)?.eligible !== false
  );
  const minReq = Math.min(choice.minSelections, eligible.length);
  const maxReq = Math.min(choice.maxSelections, eligible.length);
  if (maxReq <= 0) return [];

  const meta = choice.metadata as Record<string, unknown> | undefined;
  const dslPending =
    meta && typeof meta.__dsl === 'object' && meta.__dsl !== null
      ? ((meta.__dsl as Record<string, unknown>).pendingAction as Record<string, unknown> | undefined)
      : undefined;

  const maxTotalCost =
    (meta?.maxTotalCost as number | undefined) ?? (dslPending?.maxTotalCost as number | undefined);
  const uniqueNames = Boolean(meta?.uniqueNames ?? dslPending?.uniqueNames);
  const uniqueCardNumbers = Boolean(meta?.uniqueCardNumbers ?? dslPending?.uniqueCardNumbers);
  const distinctAttributes = Boolean(meta?.distinctAttributes ?? dslPending?.distinctAttributes);

  const targetCount = maxReq > minReq ? minReq + Math.floor(rng.next() * (maxReq - minReq + 1)) : minReq;

  // 尝试洗牌后贪心挑选满足约束的选项
  const shuffled = [...eligible];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = shuffled[i]!;
    shuffled[i] = shuffled[j]!;
    shuffled[j] = tmp;
  }

  const picked: typeof eligible = [];
  const usedNames = new Set<string>();
  const usedCoreNums = new Set<string>();
  const usedAttrs = new Set<string>();
  let totalCost = 0;

  for (const opt of shuffled) {
    if (picked.length >= targetCount) break;
    const p = (opt.payload ?? {}) as {
      cost?: number;
      name?: string;
      cardNumber?: string;
      attribute?: string;
    };
    const cost = p.cost ?? 0;
    if (maxTotalCost !== undefined && totalCost + cost > maxTotalCost) continue;
    if (uniqueNames && p.name && usedNames.has(p.name)) continue;
    if (uniqueCardNumbers && p.cardNumber && usedCoreNums.has(extractCoreCardNumber(p.cardNumber))) continue;
    if (distinctAttributes && p.attribute && usedAttrs.has(p.attribute)) continue;

    picked.push(opt);
    totalCost += cost;
    if (p.name) usedNames.add(p.name);
    if (p.cardNumber) usedCoreNums.add(extractCoreCardNumber(p.cardNumber));
    if (p.attribute) usedAttrs.add(p.attribute);
  }

  if (picked.length >= minReq) {
    return picked.map((o) => o.id);
  }
  return eligible.slice(0, minReq).map((o) => o.id);
}

/**
 * 辅助：检查卡牌是否满足升变条件并生成合法参数
 */
function findAscensionCandidateActions(
  engine: GameEngine,
  playerId: string,
  card: CardInstance,
  def: CardVersionData,
  payable: number,
  openAttrs: Set<ElementAttribute | undefined>,
  rng: SeedRng
): Extract<GameAction, { type: 'PLAY_CARD' }>[] {
  const cfg = def.ascensionConfig;
  if (!cfg || cfg.unsupportedReason) return [];
  if (card.zone === 'GRAVEYARD' && !cfg.sourceZones?.includes('GRAVEYARD')) return [];
  if (card.zone !== 'HAND' && card.zone !== 'GRAVEYARD') return [];

  const state = engine.getState();
  const inHand = card.zone === 'HAND';
  if (
    inHand &&
    def.attribute !== ElementAttribute.NONE &&
    !openAttrs.has(def.attribute) &&
    !engine.effectEngine.presets.canIgnoreAttributeCondition(playerId, def.cardNumber) &&
    !engine.effectEngine.presets.canPlayerIgnoreAttributeForPlay(playerId, card.instanceId, def, true)
  ) {
    return [];
  }

  // 检查限制条件
  const costCards = engine.zoneMgr.getCardsInZone(playerId, 'COST');
  for (const cond of cfg.restrictionFilter?.conditions ?? []) {
    if (cond.kind === 'MIN_COST_LIMIT' && costCards.length < cond.value) {
      if (def.cardNumber === 'BP01-001') {
        const grayRavens = engine.zoneMgr
          .getCardsInZone(playerId, 'GRAVEYARD')
          .filter((c) => engine.continuousEffects.hasTrait(c.instanceId, '灰鸦小队', def.attribute));
        if (grayRavens.length < 10) return [];
      } else {
        return [];
      }
    } else if (cond.kind === 'MIN_OPEN_COST_LIMIT' && costCards.filter((c) => c.isFaceUp).length < cond.value) {
      return [];
    } else if (cond.kind === 'MIN_ORB_ZONE_CARDS') {
      const count = engine.zoneMgr.getCardsInZone(playerId, 'SIGNAL_ORB').filter((c) => {
        if (!cond.cardName) return true;
        return c.isFaceUp && engine.continuousEffects.hasCardName(c.instanceId, cond.cardName);
      }).length;
      if (count < cond.value) return [];
    } else if (cond.kind === 'MAX_FIELD_ROLES') {
      const roleCnt = engine.fieldMgr
        .getSlots(playerId)
        .filter((s) => Boolean(getSlotRoleId(state, s, engine.continuousEffects, db))).length;
      if (roleCnt > cond.value) return [];
    } else if (cond.kind === 'COST_ZONE_ROLES_ATTRIBUTE') {
      const ok = costCards
        .filter((c) => c.isFaceUp)
        .every((c) => {
          const d = db.getCard(c.cardNumber);
          return d?.cardType !== CardType.ROLE || d.attribute === cond.attribute;
        });
      if (!ok) return [];
    }
  }

  const tf = cfg.targetFilter;
  const normalize = (n: string) => n.replace(/\s+/g, '');
  const allowedZones = cfg.targetFilter.targetZones ?? ['BATTLEFIELD'];
  const emptySlot = engine.fieldMgr.findFirstEmptySlot(playerId);

  const matchesTarget = (t: CardInstance): boolean => {
    const tDef = db.getCard(t.cardNumber);
    if (!tDef) return false;
    if (
      tf.exactName &&
      normalize(tDef.name) !== normalize(tf.exactName) &&
      !engine.continuousEffects.hasCardName(t.instanceId, tf.exactName)
    ) {
      return false;
    }
    if (tf.traits && !tf.traits.every((tr) => engine.continuousEffects.hasTrait(t.instanceId, tr, def.attribute))) {
      return false;
    }
    if (tf.exactCost !== undefined && tDef.cost !== tf.exactCost) return false;
    if (tf.maxCost !== undefined && tDef.cost > tf.maxCost) return false;
    if (tf.requireReady && !t.isReady) return false;
    return true;
  };

  const targets: CardInstance[] = [];
  if (allowedZones.includes('BATTLEFIELD')) {
    for (const s of engine.fieldMgr.getSlots(playerId)) {
      const rid = getSlotRoleId(state, s, engine.continuousEffects, db);
      if (rid && state.cards[rid] && matchesTarget(state.cards[rid]!)) {
        targets.push(state.cards[rid]!);
      }
    }
  }
  if (allowedZones.includes('SIGNAL_ORB') && emptySlot !== undefined) {
    for (const o of engine.zoneMgr.getCardsInZone(playerId, 'SIGNAL_ORB')) {
      if (o.isFaceUp && matchesTarget(o)) targets.push(o);
    }
  }
  if (allowedZones.includes('AIRBORNE') && emptySlot !== undefined) {
    for (const p of engine.zoneMgr.getCardsInZone(playerId, 'PROCESSING')) {
      if (p.isAirborne && matchesTarget(p)) targets.push(p);
    }
  }

  if (targets.length === 0) return [];
  const target = targets[Math.floor(rng.next() * targets.length)]!;

  let extraAscensionCostCardId: string | undefined;
  if (cfg.extraCost?.kind === 'STACK_FIELD_ROLE_UNDERNEATH') {
    const reqName = cfg.extraCost.exactName;
    const pawa = engine.fieldMgr
      .getSlots(playerId)
      .map((s) => getSlotRoleId(state, s, engine.continuousEffects, db))
      .map((rid) => (rid ? state.cards[rid] : undefined))
      .find((r) => r && r.instanceId !== target.instanceId && engine.continuousEffects.hasCardName(r.instanceId, reqName));
    if (!pawa) return [];
    extraAscensionCostCardId = pawa.instanceId;
  }

  const targetIds = tf.allowMultiple && targets.length > 1 && target.zone === 'BATTLEFIELD'
    ? targets.filter((t) => t.zone === 'BATTLEFIELD').slice(0, 2).map((t) => t.instanceId)
    : [target.instanceId];

  const { costToPay } = engine.calculateCardCost(playerId, card.instanceId, true, targetIds);
  if (costToPay > payable) return [];

  const chosenCosts = costToPay > 0 && rng.next() < 0.7 ? pickPayableCostIds(engine, playerId, costToPay, rng) : undefined;
  return [
    {
      type: 'PLAY_CARD',
      playerId,
      cardInstanceId: card.instanceId,
      isAscension: true,
      targetAscensionCardId: targetIds[0],
      ...(targetIds.length > 1 ? { targetAscensionCardIds: targetIds } : {}),
      ...(target.zone !== 'BATTLEFIELD' && emptySlot !== undefined ? { targetSlotIndex: emptySlot } : {}),
      ...(extraAscensionCostCardId ? { extraAscensionCostCardId } : {}),
      ...(chosenCosts ? { costCardInstanceIds: chosenCosts } : {}),
    },
  ];
}

/**
 * 辅助：收集当前自由时点中合法的 8.13 协战 (PERFORM_ASSIST) 候选
 */
function findAssistCandidateActions(
  engine: GameEngine,
  playerId: string,
  rng: SeedRng
): Extract<GameAction, { type: 'PERFORM_ASSIST' }>[] {
  const state = engine.getState();
  const window = state.timingWindow;
  if (state.phase !== 'COMBAT_FREE_TIMING' || !window || window.kind !== 'FREE_TIMING' || window.priorityPlayerId !== playerId) {
    return [];
  }

  const player = state.players[playerId]!;
  const availCost = player.availableOpenCostCount + player.hiddenCostCount;
  const combat = state.currentCombat;
  const actions: Extract<GameAction, { type: 'PERFORM_ASSIST' }>[] = [];

  for (const slot of engine.fieldMgr.getSlots(playerId)) {
    const roleId = getSlotRoleId(state, slot, engine.continuousEffects, db);
    if (!roleId) continue;
    const host = state.cards[roleId]!;
    const hostDef = db.getCard(host.cardNumber);
    if (!hostDef?.assistConfig) continue;
    if ((player.turnAbilityUsage[`${host.instanceId}:ASSIST`] ?? 0) > 0) continue;

    const hasSt06010 = getAttachedEquipmentIds(host).some((eqId) => {
      const eq = state.cards[eqId];
      return eq?.cardNumber === 'ST06-010' && !engine.continuousEffects.hasLostInherentAbilities(eqId);
    });

    for (const candidate of Object.values(state.cards)) {
      if (candidate.controllerPlayerId !== playerId || candidate.instanceId === host.instanceId) continue;
      if (candidate.partnerOfCardId) continue;
      if (candidate.zone === 'BATTLEFIELD') {
        if (!engine.fieldMgr.isSlotRole(playerId, candidate.instanceId)) continue;
        if (
          combat &&
          (candidate.instanceId === combat.attackerCardId ||
            candidate.instanceId === combat.targetCardId ||
            candidate.instanceId === combat.blockerCardId)
        ) {
          continue;
        }
      }
      const filter = hostDef.assistConfig.partnerFilter;
      if (filter.traits && !filter.traits.some((t) => engine.continuousEffects.hasTrait(candidate.instanceId, t, hostDef.attribute))) {
        continue;
      }
      if (filter.maxCost !== undefined && engine.continuousEffects.getEffectiveCardCost(candidate.instanceId) > filter.maxCost) {
        continue;
      }

      const opts = hostDef.assistConfig.costOptions.filter((o) => o.zone === candidate.zone);
      if (
        candidate.zone === 'GRAVEYARD' &&
        hasSt06010 &&
        !engine.continuousEffects.hasLostInherentAbilities(host.instanceId) &&
        !engine.continuousEffects.hasProhibition(host.instanceId, 'CANNOT_GAIN_ABILITIES') &&
        engine.continuousEffects.hasCardName(host.instanceId, '亚里莎·回音') &&
        !opts.some((o) => o.zone === 'GRAVEYARD')
      ) {
        opts.push({ zone: 'GRAVEYARD', costAmount: 2 });
      }
      if (
        candidate.zone === 'HAND' &&
        host.cardNumber === 'ST06-001' &&
        state.activePlayerId === playerId &&
        !engine.continuousEffects.hasLostInherentAbilities(host.instanceId) &&
        engine.continuousEffects.hasCardName(candidate.instanceId, '坠落与新生 塞西莉')
      ) {
        opts.push({ zone: 'HAND', costAmount: 0, eliminateOrbs: { filter: 'ANY', count: 2 } });
      }
      if (
        candidate.zone === 'GRAVEYARD' &&
        (host.cardNumber === 'BP04-023' || host.cardNumber === 'BP04-024' || host.cardNumber === 'BP04-025') &&
        !engine.continuousEffects.hasLostInherentAbilities(host.instanceId) &&
        (player.destroyedFriendlyRoleCountThisTurn ?? 0) > 0
      ) {
        opts.push(
          host.cardNumber === 'BP04-023'
            ? { zone: 'GRAVEYARD', costAmount: 0 }
            : { zone: 'GRAVEYARD', costAmount: 0, eliminateOrbs: { filter: 'ANY', count: 1 } }
        );
      }

      for (const opt of opts) {
        if (opt.costAmount > availCost) continue;
        let orbIds: string[] | undefined;
        if (opt.eliminateOrbs) {
          orbIds = findAdjacentOrbGroup(engine, playerId, opt.eliminateOrbs.count, opt.eliminateOrbs.filter);
          if (!orbIds) continue;
        }
        const costIds =
          opt.costAmount > 0 && rng.next() < 0.6
            ? pickPayableCostIds(engine, playerId, opt.costAmount, rng)
            : undefined;
        actions.push({
          type: 'PERFORM_ASSIST',
          playerId,
          hostRoleCardId: host.instanceId,
          partnerCardId: candidate.instanceId,
          ...(orbIds ? { orbCardInstanceIds: orbIds } : {}),
          ...(costIds ? { costCardInstanceIds: costIds } : {}),
        });
      }
    }
  }
  return actions;
}

interface ActionCoverageStats {
  totalSteps: number;
  byType: Record<string, number>;
  playAscension: number;
  playWithCostSelection: number;
  useNonTacticsInstant: number;
  rollbackProbes: Record<string, number>;
}

function createEmptyCoverageStats(): ActionCoverageStats {
  return {
    totalSteps: 0,
    byType: {},
    playAscension: 0,
    playWithCostSelection: 0,
    useNonTacticsInstant: 0,
    rollbackProbes: {},
  };
}

/**
 * 枚举并随机挑选一个合法动作以推进对局（全面覆盖升变、自选费用、非战术瞬时、装备、起动、协战）
 */
function pickNextAction(engine: GameEngine, rng: SeedRng): GameAction | undefined {
  const state = engine.getState();
  if (state.status === 'FINISHED') return undefined;

  // 1. 优先响应当前待处理的玩家决策
  const choice = state.currentPendingChoice;
  if (choice) {
    return {
      type: 'SELECT_CHOICE_OPTION',
      playerId: choice.playerId,
      pendingChoiceId: choice.id,
      selectedIds: buildChoiceSelection(choice, rng),
    };
  }

  // 2. 调度阶段
  if (state.phase === 'MULLIGAN_PHASE') {
    const pendingPlayer = Object.values(state.players).find((p) => !p.hasMulliganed);
    if (!pendingPlayer) return undefined;
    const hand = engine.zoneMgr.getCardsInZone(pendingPlayer.playerId, 'HAND');
    const bottom = rng.next() < 0.5 && hand.length > 0 ? [hand[0]!.instanceId] : [];
    return {
      type: 'RESOLVE_MULLIGAN',
      playerId: pendingPlayer.playerId,
      cardInstanceIdsToBottom: bottom,
    };
  }

  // 3. 瞬时轮流时机 (涵盖 战术牌【瞬时】、非战术牌【瞬时】 与 8.13 协战)
  if (state.timingWindow) {
    const pid = state.timingWindow.priorityPlayerId;
    const windowCandidates: GameAction[] = [];

    // 3A. 非战术牌【瞬时】：BP03-054 (COST) / BP04-004 & BP04-007 (UNDERNEATH) / BP04-028 (HAND)
    const nonTacticsCandidates: CardInstance[] = [
      ...engine.zoneMgr.getCardsInZone(pid, 'COST').filter((c) => c.isFaceUp),
      ...engine.zoneMgr.getCardsInZone(pid, 'HAND'),
    ];
    for (const slot of engine.fieldMgr.getSlots(pid)) {
      for (const hostId of [slot.roleCardId, slot.assistCardId]) {
        if (!hostId) continue;
        const host = state.cards[hostId];
        if (!host) continue;
        for (const uid of host.underneathCardIds ?? []) {
          if (state.cards[uid]) nonTacticsCandidates.push(state.cards[uid]!);
        }
      }
    }
    const nonTacticsActions: GameAction[] = [];
    for (const c of nonTacticsCandidates) {
      const def = db.getCard(c.cardNumber);
      if (!def || def.cardType === CardType.TACTICS) continue;
      const check = engine.effectEngine.canUseNonTacticsInstant(pid, c, def);
      if (check.usable) {
        const costIds =
          check.costToPay > 0 && rng.next() < 0.7 ? pickPayableCostIds(engine, pid, check.costToPay, rng) : undefined;
        nonTacticsActions.push({
          type: 'USE_INSTANT',
          playerId: pid,
          cardInstanceId: c.instanceId,
          ...(costIds ? { costCardInstanceIds: costIds } : {}),
        });
      }
    }
    if (nonTacticsActions.length > 0 && rng.next() < 0.95) {
      return nonTacticsActions[Math.floor(rng.next() * nonTacticsActions.length)]!;
    }
    for (const act of nonTacticsActions) {
      windowCandidates.push(act, act, act);
    }

    // 3B. 8.13 协战 (FREE_TIMING 内)
    const assistActions = findAssistCandidateActions(engine, pid, rng);
    for (const act of assistActions) {
      for (let w = 0; w < 3; w++) {
        windowCandidates.push(act);
      }
    }

    // 3C. 战术牌【瞬时】
    const player = state.players[pid]!;
    const payable = player.availableOpenCostCount + player.hiddenCostCount;
    const openAttrs = new Set(
      engine.zoneMgr
        .getCardsInZone(pid, 'COST')
        .filter((c) => c.isFaceUp)
        .map((c) => db.getCard(c.cardNumber)?.attribute)
    );
    for (const c of engine.zoneMgr.getCardsInZone(pid, 'HAND')) {
      const def = db.getCard(c.cardNumber);
      if (!def || def.cardType !== CardType.TACTICS || !def.isInstant) continue;
      if (
        def.attribute !== ElementAttribute.NONE &&
        !openAttrs.has(def.attribute) &&
        !engine.effectEngine.presets.canIgnoreAttributeCondition(pid, def.cardNumber) &&
        !engine.effectEngine.presets.canPlayerIgnoreAttributeForPlay(pid, c.instanceId, def, false)
      ) {
        continue;
      }
      if (engine.effectEngine.presets.checkPlayPrecondition(pid, c.instanceId, def)) continue;
      const { costToPay } = engine.calculateCardCost(pid, c.instanceId, false);
      if (costToPay <= payable) {
        const costIds = costToPay > 0 && rng.next() < 0.6 ? pickPayableCostIds(engine, pid, costToPay, rng) : undefined;
        windowCandidates.push({
          type: 'USE_INSTANT',
          playerId: pid,
          cardInstanceId: c.instanceId,
          ...(costIds ? { costCardInstanceIds: costIds } : {}),
        });
      }
    }

    if (windowCandidates.length > 0 && rng.next() < 0.85) {
      return windowCandidates[Math.floor(rng.next() * windowCandidates.length)]!;
    }
    return { type: 'PASS_ACTION_TIMING', playerId: pid };
  }

  // 4. 阻挡宣言步骤
  if (state.phase === 'COMBAT_FREE_TIMING' && state.currentCombat?.step === 'BLOCK') {
    const defId = state.nonActivePlayerId;
    const attackerUnblockableMaxPP = engine.fieldMgr.evaluateRoleStats(state.currentCombat.attackerCardId).unblockableMaxPP;
    const readyBlockers = engine.fieldMgr
      .getSlots(defId)
      .map((s) => getSlotRoleId(state, s, engine.continuousEffects, db))
      .map((rid) => (rid ? state.cards[rid] : undefined))
      .filter((c): c is CardInstance => {
        if (!c || !c.isReady) return false;
        const evalStats = engine.fieldMgr.evaluateRoleStats(c.instanceId);
        if (evalStats.prohibitions.includes('CANNOT_BLOCK')) return false;
        if (attackerUnblockableMaxPP !== undefined && evalStats.pp <= attackerUnblockableMaxPP) return false;
        return true;
      });
    if (readyBlockers.length > 0 && rng.next() < 0.55) {
      const chosen = readyBlockers[Math.floor(rng.next() * readyBlockers.length)]!;
      return { type: 'DECLARE_BLOCK', playerId: defId, blockerCardId: chosen.instanceId };
    }
    return { type: 'DECLARE_BLOCK', playerId: defId };
  }

  const active = state.activePlayerId;

  // 5. 抽牌填充阶段：高概率填充 1 张手牌为明费以推动高费/升变/多色出牌
  if (state.phase === 'DRAW_CHARGE_PHASE') {
    const hand = engine.zoneMgr.getCardsInZone(active, 'HAND');
    const maxCap = engine.zoneMgr.getMaxCostZoneCapacity(active);
    if (hand.length > 0 && state.players[active]!.totalCostCount < maxCap && rng.next() < 0.9) {
      const openCostCards = engine.zoneMgr.getCardsInZone(active, 'COST').filter((c) => c.isFaceUp);
      const openAttrs = new Set(openCostCards.map((c) => db.getCard(c.cardNumber)?.attribute));
      // 优先补充明费区可发动瞬时的非战术卡 BP03-054 或手牌中尚缺属性的新明费
      const costInstantCard =
        openCostCards.filter((c) => c.cardNumber === 'BP03-054').length < 2
          ? hand.find((c) => c.cardNumber === 'BP03-054')
          : undefined;
      const missingAttrCard = hand.find((c) => {
        const attr = db.getCard(c.cardNumber)?.attribute;
        return attr && attr !== ElementAttribute.NONE && !openAttrs.has(attr);
      });
      const chosen = costInstantCard ?? missingAttrCard ?? hand[Math.floor(rng.next() * hand.length)]!;
      return { type: 'CHARGE_COST_FROM_HAND', playerId: active, cardInstanceId: chosen.instanceId };
    }
    return { type: 'PASS_ACTION_TIMING', playerId: active };
  }

  // 6. 主要阶段：收集全部候选动作
  if (state.phase === 'MAIN_PHASE' && !state.currentCombat) {
    const candidates: GameAction[] = [];
    const player = state.players[active]!;
    const payable = player.availableOpenCostCount + player.hiddenCostCount;
    const openAttrs = new Set(
      engine.zoneMgr
        .getCardsInZone(active, 'COST')
        .filter((c) => c.isFaceUp)
        .map((c) => db.getCard(c.cardNumber)?.attribute)
    );

    const hand = engine.zoneMgr.getCardsInZone(active, 'HAND');
    const graveyard = engine.zoneMgr.getCardsInZone(active, 'GRAVEYARD');
    const emptySlot = engine.fieldMgr.findFirstEmptySlot(active);
    const activeRoles = engine.fieldMgr
      .getSlots(active)
      .map((s) => getSlotRoleId(state, s, engine.continuousEffects, db))
      .map((rid) => (rid ? state.cards[rid] : undefined))
      .filter((c): c is CardInstance => Boolean(c));

    // 6A. 普通出牌 & 自选具体费用卡 & 升变出牌
    for (const card of [...hand, ...graveyard]) {
      const def = db.getCard(card.cardNumber);
      if (!def) continue;

      // 升变出牌候选 (加权提升触发概率)
      const ascList = findAscensionCandidateActions(engine, active, card, def, payable, openAttrs, rng);
      for (const ascAct of ascList) {
        candidates.push(ascAct, ascAct, ascAct);
      }

      const spec = engine.effectEngine.presets.getSpec(def.cardNumber);
      const canPlayNonHand = card.zone === 'GRAVEYARD' && Boolean(spec?.playFromZones?.includes('GRAVEYARD'));
      if (card.zone !== 'HAND' && !canPlayNonHand) continue;

      if (def.isInstant && !spec?.allowInstantInMainPhase && !def.rulesText.includes('主要阶段也可以发动')) {
        continue;
      }
      if (
        card.zone === 'HAND' &&
        def.attribute !== ElementAttribute.NONE &&
        !openAttrs.has(def.attribute) &&
        !engine.effectEngine.presets.canIgnoreAttributeCondition(active, def.cardNumber) &&
        !engine.effectEngine.presets.canPlayerIgnoreAttributeForPlay(active, card.instanceId, def, false)
      ) {
        continue;
      }
      if (def.cardType === CardType.ROLE && engine.fieldMgr.wouldViolateUniqueBloodPact(active, card.instanceId)) {
        continue;
      }

      const { costToPay } = engine.calculateCardCost(active, card.instanceId, false);
      if (costToPay > payable) continue;

      const costIds =
        costToPay > 0 && rng.next() < 0.7 ? pickPayableCostIds(engine, active, costToPay, rng) : undefined;

      if (def.cardType === CardType.ROLE && emptySlot !== undefined) {
        // 避免将唯一的手牌 BP03-054 直接当普通白板拍上场，保留给下回合进明费区以触发非战术【瞬时】
        const openCostHas054 = engine.zoneMgr
          .getCardsInZone(active, 'COST')
          .some((c) => c.isFaceUp && c.cardNumber === 'BP03-054');
        if (card.cardNumber === 'BP03-054' && !openCostHas054 && rng.next() < 0.8) {
          continue;
        }
        candidates.push({
          type: 'PLAY_CARD',
          playerId: active,
          cardInstanceId: card.instanceId,
          targetSlotIndex: emptySlot,
          ...(costIds ? { costCardInstanceIds: costIds } : {}),
        });
      } else if (def.cardType === CardType.TACTICS) {
        if (!engine.effectEngine.presets.checkPlayPrecondition(active, card.instanceId, def)) {
          candidates.push({
            type: 'PLAY_CARD',
            playerId: active,
            cardInstanceId: card.instanceId,
            ...(costIds ? { costCardInstanceIds: costIds } : {}),
          });
        }
      } else if (def.cardType === CardType.EQUIPMENT) {
        const equipableRole = activeRoles.find((r) => engine.fieldMgr.canEquipToRole(active, card.instanceId, r.instanceId));
        if (emptySlot !== undefined && (!equipableRole || rng.next() < 0.65)) {
          // 优先放置到独立空卡位以给后续 EQUIP_ITEM 创造时机
          candidates.push({
            type: 'PLAY_CARD',
            playerId: active,
            cardInstanceId: card.instanceId,
            targetSlotIndex: emptySlot,
            ...(costIds ? { costCardInstanceIds: costIds } : {}),
          });
        } else if (equipableRole) {
          candidates.push({
            type: 'PLAY_CARD',
            playerId: active,
            cardInstanceId: card.instanceId,
            targetEquipRoleId: equipableRole.instanceId,
            ...(costIds ? { costCardInstanceIds: costIds } : {}),
          });
        }
      } else if (def.cardType === CardType.ASSIST) {
        const existingAssistSlot = engine.fieldMgr
          .getSlots(active)
          .find(
            (s) =>
              Boolean(s.assistCardId) &&
              engine.continuousEffects.getEffectiveCardType(s.assistCardId!) === CardType.ASSIST
          )?.slotIndex;
        const targetAssistSlot = emptySlot ?? existingAssistSlot;
        if (targetAssistSlot !== undefined) {
          candidates.push({
            type: 'PLAY_CARD',
            playerId: active,
            cardInstanceId: card.instanceId,
            targetSlotIndex: targetAssistSlot,
            ...(costIds ? { costCardInstanceIds: costIds } : {}),
          });
        }
      }
    }

    // 6B. EQUIP_ITEM：战场独立装备牌 -> 装备到己方角色
    for (const slot of engine.fieldMgr.getSlots(active)) {
      if (!slot.standaloneEquipmentId) continue;
      for (const role of activeRoles) {
        if (engine.fieldMgr.canEquipToRole(active, slot.standaloneEquipmentId, role.instanceId)) {
          const eqAct: GameAction = {
            type: 'EQUIP_ITEM',
            playerId: active,
            equipmentCardId: slot.standaloneEquipmentId,
            targetRoleCardId: role.instanceId,
          };
          candidates.push(eqAct, eqAct, eqAct);
        }
      }
    }

    // 6C. ACTIVATE_ABILITY：己方场上/手牌/墓地/明费/信号球/下方可用【起】能力
    const seenActIds = new Set<string>();
    const collectActivationSources: CardInstance[] = [
      ...hand,
      ...graveyard,
      ...engine.zoneMgr.getCardsInZone(active, 'COST').filter((c) => c.isFaceUp),
      ...engine.zoneMgr.getCardsInZone(active, 'SIGNAL_ORB').filter((c) => c.isFaceUp),
    ];
    for (const slot of engine.fieldMgr.getSlots(active)) {
      for (const tid of [slot.roleCardId, slot.assistCardId, slot.standaloneEquipmentId]) {
        if (!tid || !state.cards[tid]) continue;
        const topCard = state.cards[tid]!;
        collectActivationSources.push(topCard);
        for (const eqId of getAttachedEquipmentIds(topCard)) {
          if (state.cards[eqId]) collectActivationSources.push(state.cards[eqId]!);
        }
        for (const uid of topCard.underneathCardIds ?? []) {
          if (state.cards[uid]) collectActivationSources.push(state.cards[uid]!);
        }
      }
    }
    for (const src of collectActivationSources) {
      if (seenActIds.has(src.instanceId)) continue;
      seenActIds.add(src.instanceId);
      const def = db.getCard(src.cardNumber);
      if (!def) continue;
      const isTop = engine.fieldMgr.isTopLevelFieldCard(active, src.instanceId);
      if (isTop && engine.continuousEffects.hasLostInherentAbilities(src.instanceId)) continue;
      const usableDsl =
        engine.effectEngine.presets.handlesActivationForCard(active, src.instanceId, def) &&
        (isTop || engine.effectEngine.presets.isCardInUsableZoneForActivation(active, src.instanceId, def));
      const usableLegacy = isTop && def.rulesText.includes('【起】');
      if (!usableDsl && !usableLegacy) continue;
      if ((player.turnAbilityUsage[src.instanceId] ?? 0) > 0) continue;

      const spec = engine.effectEngine.presets.getSpec(def.cardNumber);
      const numAbilities = spec?.activates?.length ?? 1;
      const actIndex = numAbilities > 1 ? Math.floor(rng.next() * numAbilities) : 0;
      const actAct: GameAction = {
        type: 'ACTIVATE_ABILITY',
        playerId: active,
        sourceCardId: src.instanceId,
        abilityIndex: actIndex,
      };
      candidates.push(actAct, actAct);
    }

    // 6D. ELIMINATE_3_ORBS：3 消信号球
    const orbGroup = findAdjacentOrbGroup(engine, active, 3, 'ANY');
    if (orbGroup) {
      candidates.push({
        type: 'ELIMINATE_3_ORBS',
        playerId: active,
        orbCardInstanceIds: orbGroup,
      });
    }

    // 6E. DECLARE_ATTACK：可攻击角色
    const opp = state.nonActivePlayerId;
    const oppRoles = engine.fieldMgr
      .getSlots(opp)
      .map((s) => getSlotRoleId(state, s, engine.continuousEffects, db))
      .map((rid) => (rid ? state.cards[rid] : undefined))
      .filter((c): c is CardInstance => Boolean(c));
    const forcedTargets = oppRoles.filter(
      (r) => !r.isReady && engine.fieldMgr.evaluateRoleStats(r.instanceId).mustBeAttackTarget
    );

    for (const role of activeRoles) {
      if (!role.isReady) continue;
      const evalStats = engine.fieldMgr.evaluateRoleStats(role.instanceId);
      if (evalStats.prohibitions.includes('CANNOT_ATTACK')) continue;
      if (
        role.cardNumber === 'PR-031' &&
        !evalStats.abilitiesLost &&
        engine.zoneMgr.getCardsInZone(active, 'SIGNAL_ORB').length < 7 &&
        !hand.some((c) => db.getCard(c.cardNumber)?.attribute === ElementAttribute.LIGHTNING)
      ) {
        continue;
      }

      const isEnterTurn = role.turnEnteredZone === state.turnNumber;
      const hasRush = evalStats.keywords.includes('速攻');
      const hasAssault = evalStats.keywords.includes('突进');
      if (!isEnterTurn || hasRush || evalStats.canAttackPlayerOnEnterTurn) {
        candidates.push({
          type: 'DECLARE_ATTACK',
          playerId: active,
          attackerCardId: role.instanceId,
          targetType: 'PLAYER',
        });
      }
      if (!isEnterTurn || hasRush || hasAssault) {
        const attackableOppRoles =
          forcedTargets.length > 0
            ? forcedTargets
            : oppRoles.filter((r) => {
                if (!r.isReady) return true;
                if (evalStats.canAttackReadyRolesMaxCost === undefined) return false;
                return engine.continuousEffects.getEffectiveCardCost(r.instanceId) <= evalStats.canAttackReadyRolesMaxCost;
              });
        if (attackableOppRoles.length > 0) {
          const tgt = attackableOppRoles[Math.floor(rng.next() * attackableOppRoles.length)]!;
          candidates.push({
            type: 'DECLARE_ATTACK',
            playerId: active,
            attackerCardId: role.instanceId,
            targetType: 'CHARACTER',
            targetCardId: tgt.instanceId,
          });
        }
      }
    }

    if (candidates.length > 0 && rng.next() < 0.88) {
      return candidates[Math.floor(rng.next() * candidates.length)]!;
    }
    return { type: 'PASS_ACTION_TIMING', playerId: active };
  }

  return { type: 'PASS_ACTION_TIMING', playerId: active };
}

/**
 * 深层中途失败回滚验证：
 * 根据当前对局复杂上下文（待决策、战斗、瞬时窗、修饰器、主要阶段等）构造真实越权/非法行动，
 * 断言 dispatchAction 返回 false 且全量状态、事件数量、双方公开视角与快照 100% 不变。
 */
function probeIllegalActionRollback(
  engine: GameEngine,
  rng: SeedRng,
  stats: ActionCoverageStats
): void {
  const state = engine.getState();
  if (state.status === 'FINISHED') return;

  const probes: Array<{ kind: string; action: GameAction }> = [];
  const p1 = state.activePlayerId;
  const p2 = state.nonActivePlayerId;

  if (state.currentPendingChoice) {
    const ch = state.currentPendingChoice;
    const wrongPlayer = ch.playerId === p1 ? p2 : p1;
    probes.push({
      kind: 'WRONG_PLAYER_CHOICE',
      action: {
        type: 'SELECT_CHOICE_OPTION',
        playerId: wrongPlayer,
        pendingChoiceId: ch.id,
        selectedIds: ch.options.slice(0, ch.minSelections).map((o) => o.id),
      },
    });
    probes.push({
      kind: 'EXPIRED_CHOICE_ID',
      action: {
        type: 'SELECT_CHOICE_OPTION',
        playerId: ch.playerId,
        pendingChoiceId: 'expired-choice-id',
        selectedIds: ch.options.slice(0, ch.minSelections).map((o) => o.id),
      },
    });
    probes.push({
      kind: 'ACTION_BLOCKED_BY_CHOICE',
      action: { type: 'PASS_ACTION_TIMING', playerId: ch.playerId },
    });
  } else {
    if (state.timingWindow) {
      const wrongTimingPid = state.timingWindow.priorityPlayerId === p1 ? p2 : p1;
      probes.push({
        kind: 'WRONG_PLAYER_TIMING',
        action: { type: 'PASS_ACTION_TIMING', playerId: wrongTimingPid },
      });
      if (state.timingWindow.kind === 'FREE_TIMING') {
        const curPid = state.timingWindow.priorityPlayerId;
        const nonAssistRole = engine.fieldMgr
          .getSlots(curPid)
          .map((s) => getSlotRoleId(state, s, engine.continuousEffects, db))
          .map((rid) => (rid ? state.cards[rid] : undefined))
          .find((r) => r && !db.getCard(r.cardNumber)?.assistConfig);
        const anyHand = engine.zoneMgr.getCardsInZone(curPid, 'HAND')[0];
        if (nonAssistRole && anyHand) {
          probes.push({
            kind: 'ILLEGAL_ASSIST_HOST',
            action: {
              type: 'PERFORM_ASSIST',
              playerId: curPid,
              hostRoleCardId: nonAssistRole.instanceId,
              partnerCardId: anyHand.instanceId,
            },
          });
        }
      }
    }

    if (state.phase === 'COMBAT_FREE_TIMING' && state.currentCombat?.step === 'BLOCK') {
      probes.push({
        kind: 'WRONG_PLAYER_BLOCK',
        action: { type: 'DECLARE_BLOCK', playerId: p1 },
      });
    }

    // 越权替对手打出己方手牌
    const activeHand = engine.zoneMgr.getCardsInZone(p1, 'HAND');
    if (activeHand.length > 0) {
      probes.push({
        kind: 'WRONG_CONTROLLER_PLAY',
        action: {
          type: 'PLAY_CARD',
          playerId: p2,
          cardInstanceId: activeHand[0]!.instanceId,
        },
      });
    }

    // 费用不足打出高费卡（排除存在手牌牺牲/弃牌减费的卡，或用无效费用卡数组）
    if (state.phase === 'MAIN_PHASE' && !state.currentCombat && !state.timingWindow) {
      const payable = state.players[p1]!.availableOpenCostCount + state.players[p1]!.hiddenCostCount;
      const expensive = activeHand.find((c) => {
        const spec = engine.effectEngine.presets.getSpec(c.cardNumber);
        if (spec?.playSacrificeDiscount || spec?.playDiscardDiscount) return false;
        const { costToPay } = engine.calculateCardCost(p1, c.instanceId, false);
        return costToPay > payable;
      });
      if (expensive) {
        probes.push({
          kind: 'INSUFFICIENT_COST_PLAY',
          action: {
            type: 'PLAY_CARD',
            playerId: p1,
            cardInstanceId: expensive.instanceId,
            targetSlotIndex: engine.fieldMgr.findFirstEmptySlot(p1) ?? 0,
          },
        });
      }

      // 对不存在槽位或非法角色发 EQUIP_ITEM / PLAY_CARD
      probes.push({
        kind: 'ILLEGAL_EQUIP_SLOT',
        action: {
          type: 'EQUIP_ITEM',
          playerId: p1,
          equipmentCardId: 'non-existent-equip-id',
          targetRoleCardId: 'non-existent-role-id',
        },
      });

      const slotBasedHandCard = activeHand.find((c) => {
        const t = db.getCard(c.cardNumber)?.cardType;
        return t === CardType.ROLE || t === CardType.ASSIST;
      });
      if (slotBasedHandCard) {
        probes.push({
          kind: 'ILLEGAL_PLAY_SLOT_INDEX',
          action: {
            type: 'PLAY_CARD',
            playerId: p1,
            cardInstanceId: slotBasedHandCard.instanceId,
            targetSlotIndex: 99,
          },
        });
      }

      const oppHandCard = engine.zoneMgr.getCardsInZone(p2, 'HAND')[0];
      if (oppHandCard) {
        probes.push({
          kind: 'ILLEGAL_ACTIVATE_OPPONENT',
          action: {
            type: 'ACTIVATE_ABILITY',
            playerId: p1,
            sourceCardId: oppHandCard.instanceId,
            abilityIndex: 0,
          },
        });
      }
    }

    probes.push({
      kind: 'NON_EXISTENT_CARD',
      action: {
        type: 'PLAY_CARD',
        playerId: p1,
        cardInstanceId: 'non-existent-card-id',
      },
    });
  }

  // 随机选 1~2 个当前适用的探针进行严格回滚断言
  const selected = probes[Math.floor(rng.next() * probes.length)]!;
  const beforeStateJson = JSON.stringify(state);
  const beforeEventCount = engine.getEvents().length;
  const beforePub1 = JSON.stringify(engine.getPublicState('p1'));
  const beforePub2 = JSON.stringify(engine.getPublicState('p2'));
  const beforeSnap = engine.toSnapshot();

  const res = engine.dispatchAction(selected.action);
  expect(res.success).toBe(false);
  expect(JSON.stringify(engine.getState())).toBe(beforeStateJson);
  expect(engine.getEvents().length).toBe(beforeEventCount);
  expect(JSON.stringify(engine.getPublicState('p1'))).toBe(beforePub1);
  expect(JSON.stringify(engine.getPublicState('p2'))).toBe(beforePub2);
  const afterSnap = engine.toSnapshot();
  expect(JSON.stringify(afterSnap.state)).toBe(JSON.stringify(beforeSnap.state));
  expect(JSON.stringify(afterSnap.events)).toBe(JSON.stringify(beforeSnap.events));
  // SeedRng.next() 产生有符号 int32，而回滚时 setState(rngBackup) 做 >>> 0 归正，32位比特模式等价
  expect(afterSnap.rngState >>> 0).toBe(beforeSnap.rngState >>> 0);

  stats.rollbackProbes[selected.kind] = (stats.rollbackProbes[selected.kind] ?? 0) + 1;
}

describe('4.3 & 4.5 全卡池随机化对局不变量、全动作覆盖、深层事务回滚与全链路脱敏测试', () => {
  const actionStats = createEmptyCoverageStats();
  const seenPacksInDecks = new Set<string>();
  const seenCardTypesInDecks = new Set<CardType>();
  let seenVariantCards = 0;

  // 1. 保留官方预组对照
  const presetMatchups: Array<['ST01' | 'ST02' | 'ST03', 'ST01' | 'ST02' | 'ST03', number]> = [
    ['ST01', 'ST02', 1001],
    ['ST02', 'ST03', 2002],
  ];

  // 2. 全 490 卡池跨弹随机合法构筑对抗 (覆盖 ST01~ST06、BP01~BP04、PR、异画与核心机制)
  const randomMatchups: Array<{ seed: number; p1Theme: RandomDeckTheme; p2Theme: RandomDeckTheme }> = [
    {
      seed: 3101,
      p1Theme: {
        label: 'BP01/BP02 火物理升变双持',
        primaryAttributes: [ElementAttribute.FIRE, ElementAttribute.PHYSICAL],
        preferredPacks: ['BP01', 'BP02', 'PR', 'ST01'],
        seedCards: ['BP01-040', 'BP01-041', 'BP01-049', 'BP01-049', 'BP01-022', 'BP01-023', 'BP01-014', 'BP01-017'],
        includeVariants: true,
      },
      p2Theme: {
        label: 'BP01/BP02 雷暗异画装备',
        primaryAttributes: [ElementAttribute.LIGHTNING, ElementAttribute.DARK],
        preferredPacks: ['BP01', 'BP02', 'PR', 'ST02'],
        seedCards: ['BP01-014', 'BP01-016', 'BP01-020', 'BP01-021', 'BP02-022【冠军】', 'BP01-008', 'ST02-005'],
        includeVariants: true,
      },
    },
    {
      seed: 3202,
      p1Theme: {
        label: 'BP03/BP04 冰空艺术协会与非战术瞬时',
        primaryAttributes: [ElementAttribute.ICE, ElementAttribute.VOID],
        preferredPacks: ['BP03', 'BP04', 'PR', 'ST04'],
        seedCards: [
          'BP03-054', 'BP03-054', 'BP03-054', 'BP03-054',
          'BP03-052', 'BP03-052', 'BP03-052',
          'BP03-053', 'BP03-053', 'BP03-053',
          'BP03-050', 'BP03-050', 'BP03-047', 'BP03-048',
          'BP04-001', 'BP04-004', 'BP04-004', 'BP04-007', 'BP04-007', 'BP04-008', 'BP04-008',
          'BP04-011', 'ST04-001', 'ST04-010',
        ],
      },
      p2Theme: {
        label: 'BP03/BP04 火暗渡边/拉弥亚/终焉体系',
        primaryAttributes: [ElementAttribute.FIRE, ElementAttribute.DARK],
        preferredPacks: ['BP03', 'BP04', 'PR', 'ST05'],
        seedCards: ['BP04-028', 'BP04-028', 'BP04-023', 'BP04-029', 'BP04-030', 'BP04-066', 'BP04-067', 'BP04-070', 'BP03-003【冠军】', 'ST05-010'],
        includeVariants: true,
      },
    },
    {
      seed: 3303,
      p1Theme: {
        label: 'ST06/BP04 物理协战与装备起动',
        primaryAttributes: [ElementAttribute.PHYSICAL],
        preferredPacks: ['ST06', 'BP04', 'BP01', 'PR'],
        seedCards: ['ST06-001', 'ST06-002', 'ST06-003', 'ST06-006', 'ST06-008', 'ST06-010', 'BP04-045', 'BP04-046', 'BP01-056a'],
        includeVariants: true,
      },
      p2Theme: {
        label: 'ST04/ST05/BP03 冰暗突击鹰与晖暮',
        primaryAttributes: [ElementAttribute.ICE, ElementAttribute.DARK],
        preferredPacks: ['ST04', 'ST05', 'BP03', 'PR'],
        seedCards: ['ST04-004', 'ST04-007', 'ST04-008', 'ST04-010', 'ST05-001', 'ST05-004', 'ST05-007', 'ST05-008', 'BP03-054'],
      },
    },
    {
      seed: 3404,
      p1Theme: {
        label: 'ST03/BP04 暗雷升变与卡列尼娜协战',
        primaryAttributes: [ElementAttribute.DARK, ElementAttribute.LIGHTNING],
        preferredPacks: ['ST03', 'BP04', 'BP03', 'PR'],
        seedCards: ['BP04-034', 'BP04-035', 'BP04-042', 'BP04-038', 'ST03-001', 'ST03-005', 'ST03-009', 'BP04-061', 'BP04-062', 'BP04-065'],
      },
      p2Theme: {
        label: 'ST01/BP01/BP03 火物理灰鸦连携',
        primaryAttributes: [ElementAttribute.FIRE, ElementAttribute.PHYSICAL],
        preferredPacks: ['ST01', 'BP01', 'BP03', 'PR'],
        seedCards: ['BP01-001', 'ST01-004', 'ST01-005', 'ST01-009', 'BP03-023', 'BP03-027', 'BP03-033', 'BP04-075'],
      },
    },
    {
      seed: 3505,
      p1Theme: {
        label: '全系列混搭随机抽样 A (BP02/BP03/ST02/PR)',
        primaryAttributes: [ElementAttribute.DARK, ElementAttribute.VOID],
        preferredPacks: ['BP02', 'BP03', 'ST02', 'PR'],
        seedCards: ['BP02-001', 'BP02-005', 'BP02-009', 'BP04-004', 'BP04-008', 'BP03-061', 'BP03-066', 'PR-020', 'PR-041'],
      },
      p2Theme: {
        label: '全系列混搭随机抽样 B (BP01/BP04/ST06/PR)',
        primaryAttributes: [ElementAttribute.PHYSICAL, ElementAttribute.FIRE],
        preferredPacks: ['BP01', 'BP04', 'ST06', 'PR'],
        seedCards: ['BP01-056b', 'BP01-057', 'BP01-058', 'BP01-068', 'ST06-001', 'ST06-002', 'BP04-058', 'PR-045'],
        includeVariants: true,
      },
    },
    {
      seed: 3606,
      p1Theme: {
        label: '全系列混搭随机抽样 C (ST04/BP02/BP03/BP04)',
        primaryAttributes: [ElementAttribute.ICE, ElementAttribute.FIRE],
        preferredPacks: ['ST04', 'BP02', 'BP03', 'BP04'],
        seedCards: ['BP03-054', 'BP03-047', 'ST04-005', 'ST04-007', 'ST04-010', 'BP02-067', 'BP04-023', 'BP04-029'],
      },
      p2Theme: {
        label: '全系列混搭随机抽样 D (ST05/ST06/BP01/BP04)',
        primaryAttributes: [ElementAttribute.PHYSICAL, ElementAttribute.DARK],
        preferredPacks: ['ST05', 'ST06', 'BP01', 'BP04'],
        seedCards: ['ST06-003', 'ST06-006', 'ST06-008', 'ST06-010', 'ST05-005', 'ST05-007', 'BP01-036', 'BP04-048'],
      },
    },
  ];

  const runFuzzMatchup = (label: string, p1Deck: string[], p2Deck: string[], seed: number, maxSteps: number) => {
    for (const num of [...p1Deck, ...p2Deck]) {
      seenPacksInDecks.add(getPackTag(num));
      const def = db.getCard(num);
      if (def) seenCardTypesInDecks.add(def.cardType);
      if (num !== extractCoreCardNumber(num)) seenVariantCards += 1;
    }

    let engine = new GameEngine(
      `fuzz-${seed}`,
      { playerId: 'p1', deckCardNumbers: p1Deck },
      { playerId: 'p2', deckCardNumbers: p2Deck },
      seed,
      db,
      { skipMulligan: false }
    );
    const rng = new SeedRng(seed ^ 0x9e3779b9);

    assertGameInvariants(engine);
    assertNoHiddenInfoLeak(engine);

    let steps = 0;
    let consecutiveFailures = 0;
    while (engine.getState().status !== 'FINISHED' && steps < maxSteps) {
      steps++;
      const action = pickNextAction(engine, rng);
      if (!action) break;

      const res = engine.dispatchAction(action);
      if (res.success) {
        consecutiveFailures = 0;
        actionStats.totalSteps += 1;
        actionStats.byType[action.type] = (actionStats.byType[action.type] ?? 0) + 1;
        if (action.type === 'PLAY_CARD') {
          if (action.isAscension) actionStats.playAscension += 1;
          if (action.costCardInstanceIds && action.costCardInstanceIds.length > 0) {
            actionStats.playWithCostSelection += 1;
          }
        } else if (action.type === 'USE_INSTANT' && action.cardInstanceId) {
          const card = engine.getState().cards[action.cardInstanceId];
          const def = card ? db.getCard(card.cardNumber) : undefined;
          if (def && def.cardType !== CardType.TACTICS) {
            actionStats.useNonTacticsInstant += 1;
          }
        }
      } else {
        consecutiveFailures += 1;
        const st = engine.getState();
        if (st.currentPendingChoice) {
          const ch = st.currentPendingChoice;
          const eligible = ch.options.filter(
            (o) => (o.payload as { eligible?: boolean } | undefined)?.eligible !== false
          );
          const fallbackSel = eligible.slice(0, Math.min(ch.minSelections, eligible.length)).map((o) => o.id);
          const fbRes = engine.dispatchAction({
            type: 'SELECT_CHOICE_OPTION',
            playerId: ch.playerId,
            pendingChoiceId: ch.id,
            selectedIds: fallbackSel,
          });
          if (fbRes.success) {
            actionStats.totalSteps += 1;
            actionStats.byType['SELECT_CHOICE_OPTION'] = (actionStats.byType['SELECT_CHOICE_OPTION'] ?? 0) + 1;
          }
        } else if (consecutiveFailures >= 3) {
          const fallbackPid =
            st.timingWindow?.priorityPlayerId ??
            (st.currentCombat?.step === 'BLOCK' ? st.nonActivePlayerId : st.activePlayerId);
          const fbRes = engine.dispatchAction({ type: 'PASS_ACTION_TIMING', playerId: fallbackPid });
          if (fbRes.success) {
            consecutiveFailures = 0;
            actionStats.totalSteps += 1;
            actionStats.byType['PASS_ACTION_TIMING'] = (actionStats.byType['PASS_ACTION_TIMING'] ?? 0) + 1;
          }
        }
      }

      assertGameInvariants(engine);
      assertNoHiddenInfoLeak(engine);

      // 当处于待决策/战斗/瞬时窗等复杂上下文时高频探测，或每 14 步探测一次深层失败回滚与快照往返一致性
      const st = engine.getState();
      const inComplexContext = Boolean(st.currentPendingChoice || st.timingWindow || st.currentCombat);
      if ((inComplexContext && steps % 7 === 0) || steps % 14 === 0) {
        probeIllegalActionRollback(engine, rng, actionStats);
      }

      if (steps % 24 === 0 && engine.getState().status !== 'FINISHED') {
        const pub1Before = JSON.stringify(engine.getPublicState('p1'));
        const pub2Before = JSON.stringify(engine.getPublicState('p2'));
        const stateBefore = JSON.stringify(engine.getState());
        const restored = GameEngine.fromSnapshot(engine.toSnapshot(), db);
        expect(JSON.stringify(restored.getState())).toBe(stateBefore);
        expect(JSON.stringify(restored.getPublicState('p1'))).toBe(pub1Before);
        expect(JSON.stringify(restored.getPublicState('p2'))).toBe(pub2Before);
        engine = restored;
      }
    }

    expect(engine.getState().turnNumber).toBeGreaterThanOrEqual(2);
    void label;
  };

  for (const [d1, d2, seed] of presetMatchups) {
    it(`官方预组对局不变量与全链路脱敏 (${d1} vs ${d2}, seed=${seed})`, () => {
      runFuzzMatchup(`${d1} vs ${d2}`, expandPresetDeck(d1), expandPresetDeck(d2), seed, 140);
    });
  }

  for (const m of randomMatchups) {
    it(`全 490 卡池随机合法构筑对抗 (${m.p1Theme.label} vs ${m.p2Theme.label}, seed=${m.seed})`, () => {
      const deckRng = new SeedRng(m.seed ^ 0x517cc1b7);
      const p1Deck = buildRandomValidDeckFromPool(deckRng, m.p1Theme);
      const p2Deck = buildRandomValidDeckFromPool(deckRng, m.p2Theme);
      runFuzzMatchup(`${m.p1Theme.label} vs ${m.p2Theme.label}`, p1Deck, p2Deck, m.seed, 160);
    });
  }

  it('校验多局合集已覆盖全 11 系列卡包、全部卡牌类型、异画、全新增动作路径与多上下文失败回滚', () => {
    // 1. 全卡池覆盖：ST01~ST06, BP01~BP04, PR 共 11 系列 + 全部 4 类卡牌 + 异画卡
    for (const pack of ['ST01', 'ST02', 'ST03', 'ST04', 'ST05', 'ST06', 'BP01', 'BP02', 'BP03', 'BP04', 'PR']) {
      expect(seenPacksInDecks.has(pack)).toBe(true);
    }
    expect(seenCardTypesInDecks.has(CardType.ROLE)).toBe(true);
    expect(seenCardTypesInDecks.has(CardType.TACTICS)).toBe(true);
    expect(seenCardTypesInDecks.has(CardType.EQUIPMENT)).toBe(true);
    expect(seenCardTypesInDecks.has(CardType.ASSIST)).toBe(true);
    expect(seenVariantCards).toBeGreaterThan(0);

    // 2. 全类型动作覆盖统计 (非死代码断言)
    expect(actionStats.byType['RESOLVE_MULLIGAN'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['CHARGE_COST_FROM_HAND'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['PLAY_CARD'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['SELECT_CHOICE_OPTION'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['DECLARE_ATTACK'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['DECLARE_BLOCK'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['PASS_ACTION_TIMING'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['ELIMINATE_3_ORBS'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['EQUIP_ITEM'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['ACTIVATE_ABILITY'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['PERFORM_ASSIST'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.byType['USE_INSTANT'] ?? 0).toBeGreaterThan(0);
    expect(actionStats.useNonTacticsInstant).toBeGreaterThan(0);
    expect(actionStats.playAscension).toBeGreaterThan(0);
    expect(actionStats.playWithCostSelection).toBeGreaterThan(0);

    // 3. 多种上下文回滚探针均实际执行
    const totalProbes = Object.values(actionStats.rollbackProbes).reduce((a, b) => a + b, 0);
    expect(totalProbes).toBeGreaterThan(20);
    expect(Object.keys(actionStats.rollbackProbes).length).toBeGreaterThanOrEqual(4);
  });
});
