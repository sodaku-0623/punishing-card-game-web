import type {
  CardInstance,
  GameAction,
  GameEvent,
  GameState,
  PlayerState,
  PublicGameState,
} from '@zhanshuang/shared';
import { findOfficialStarterDeck } from '@zhanshuang/game-rules';

export type ReplayPov = 'GOD' | 'P0' | 'P1';

export interface ReplayPlayerRecord {
  userId: string;
  deckId: string;
  seatOrder: number;
  deckCardNumbers?: string[];
  deckCardImageUrls?: string[];
}

export interface ReplayActionRecord {
  seq: number;
  playerId: string;
  actionType: string;
  payload: GameAction;
  timestamp: string;
}

export interface ReplayEventRecord {
  seq: number;
  eventType: string;
  payload: GameEvent;
  timestamp: string;
}

export interface ReplayDataPayload {
  game: {
    id: string;
    roomId: string;
    rngSeed: string;
    winnerUserId?: string | null;
    isDraw: boolean;
    finishReason?: string | null;
    startedAt: string;
    finishedAt?: string | null;
  };
  players: ReplayPlayerRecord[];
  actions: ReplayActionRecord[];
  events: ReplayEventRecord[];
}

export interface ReplayStepEntry {
  step: number;
  action: ReplayActionRecord | null;
  events: GameEvent[];
  rawState: GameState;
}

export interface ReplayTimelineResult {
  mode: 'ENGINE_SIMULATED' | 'EVENT_LOG_ONLY';
  fallbackReason?: string;
  p1Id: string;
  p2Id: string;
  steps: ReplayStepEntry[];
  sanitizeStateForPlayer?: (state: GameState, forPlayerId: string) => PublicGameState;
}

export interface ReplaySideSnapshot {
  playerId: string;
  seatOrder: number;
  playerState: PlayerState;
  slots: PublicGameState['battlefields'][string];
  handCards: CardInstance[];
  handCount: number;
  isHandVisible: boolean;
  deckCount: number;
  costCards: CardInstance[];
  orbCards: CardInstance[];
  graveyardCards: CardInstance[];
  processingCards: CardInstance[];
}

export interface ReplayBoardPerspective {
  pov: ReplayPov;
  topSide: ReplaySideSnapshot;
  bottomSide: ReplaySideSnapshot;
  publicState: PublicGameState;
}

/**
 * 为回放玩家解析出战卡组卡号序列：
 * 1. 优先使用对局保存的完整 `deckCardNumbers` / `deckCardImageUrls`；
 * 2. 若历史对局未记录该字段，则回退匹配官方预组卡表 (`findOfficialStarterDeck`)；
 * 3. 若仍无法解析（如无卡号记录的旧自定义卡组），返回 `null` 以便回退为事件时间线。
 */
export function resolveReplayDeckForPlayer(player: ReplayPlayerRecord): {
  playerId: string;
  deckCardNumbers: string[];
  deckCardImageUrls?: string[];
} | null {
  if (Array.isArray(player.deckCardNumbers) && player.deckCardNumbers.length > 0) {
    return {
      playerId: player.userId,
      deckCardNumbers: player.deckCardNumbers,
      ...(Array.isArray(player.deckCardImageUrls) &&
      player.deckCardImageUrls.length === player.deckCardNumbers.length
        ? { deckCardImageUrls: player.deckCardImageUrls }
        : {}),
    };
  }

  const starter = findOfficialStarterDeck(player.deckId);
  if (starter) {
    const deckCardNumbers: string[] = [];
    const deckCardImageUrls: string[] = [];
    for (const entry of starter.cards) {
      for (let i = 0; i < entry.count; i++) {
        deckCardNumbers.push(entry.cardNumber);
        deckCardImageUrls.push(entry.imageUrl);
      }
    }
    return {
      playerId: player.userId,
      deckCardNumbers,
      deckCardImageUrls,
    };
  }

  return null;
}

/**
 * 懒加载 `@zhanshuang/game-engine`，按真实种子、双方卡组序列与行动记录确定性重演整局状态快照。
 */
export async function buildReplayTimeline(
  replayData: ReplayDataPayload
): Promise<ReplayTimelineResult> {
  const sortedPlayers = [...(replayData.players || [])].sort(
    (a, b) => a.seatOrder - b.seatOrder
  );
  const p1 = sortedPlayers[0];
  const p2 = sortedPlayers[1];
  const p1Id = p1?.userId ?? '';
  const p2Id = p2?.userId ?? '';

  if (!p1 || !p2) {
    return {
      mode: 'EVENT_LOG_ONLY',
      fallbackReason: '对局参与者信息不完整，已切换为真实记录事件时间线回放。',
      p1Id,
      p2Id,
      steps: [],
    };
  }

  const seed = Number(replayData.game.rngSeed);
  if (!Number.isFinite(seed)) {
    return {
      mode: 'EVENT_LOG_ONLY',
      fallbackReason: '对局随机种子缺失或无效，无法重建牌局状态，已切换为事件时间线回放。',
      p1Id,
      p2Id,
      steps: [],
    };
  }

  const p1Cfg = resolveReplayDeckForPlayer(p1);
  const p2Cfg = resolveReplayDeckForPlayer(p2);
  if (!p1Cfg || !p2Cfg) {
    return {
      mode: 'EVENT_LOG_ONLY',
      fallbackReason:
        '该历史自定义卡组对局未保存完整卡表序列 (deckCardNumbers)，无法重建棋盘，已切换为真实事件时间线回放。',
      p1Id,
      p2Id,
      steps: [],
    };
  }

  try {
    const {
      GameEngine,
      MemoryCardDatabase,
      OFFICIAL_CARDS_DATA,
      fastDeepClone,
      sanitizeGameStateForPlayer,
    } = await import('@zhanshuang/game-engine');

    const cardDb = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);
    const engine = new GameEngine(replayData.game.id, p1Cfg, p2Cfg, seed, cardDb, {
      skipMulligan: false,
    });

    const steps: ReplayStepEntry[] = [
      {
        step: 0,
        action: null,
        events: [...engine.getEvents()],
        rawState: fastDeepClone(engine.getState()),
      },
    ];

    const sortedActions = [...(replayData.actions || [])].sort((a, b) => a.seq - b.seq);
    for (let i = 0; i < sortedActions.length; i++) {
      const rec = sortedActions[i]!;
      const rawPayload = (rec.payload && typeof rec.payload === 'object'
        ? rec.payload
        : {}) as Partial<GameAction>;
      const action = {
        ...rawPayload,
        type: (rawPayload.type || rec.actionType) as GameAction['type'],
        playerId: rawPayload.playerId || rec.playerId,
      } as GameAction;

      const res = engine.dispatchAction(action);
      if (!res.success) {
        return {
          mode: 'EVENT_LOG_ONLY',
          fallbackReason: `第 ${i + 1} 步行动 (${rec.actionType}) 重演校验不一致：${
            res.error || '规则引擎拒绝'
          }，已降级展示真实记录事件流。`,
          p1Id,
          p2Id,
          steps: [],
        };
      }

      steps.push({
        step: i + 1,
        action: rec,
        events: [...res.events],
        rawState: fastDeepClone(engine.getState()),
      });
    }

    return {
      mode: 'ENGINE_SIMULATED',
      p1Id,
      p2Id,
      steps,
      sanitizeStateForPlayer: sanitizeGameStateForPlayer,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      mode: 'EVENT_LOG_ONLY',
      fallbackReason: `规则引擎重演初始化失败（${msg}），已降级展示真实记录事件流。`,
      p1Id,
      p2Id,
      steps: [],
    };
  }
}

function buildGodPublicState(rawState: GameState, bottomPlayerId: string, topPlayerId: string): PublicGameState {
  const publicCards: Record<string, CardInstance> = {};
  const myHandCards: CardInstance[] = [];
  let opponentHandCount = 0;
  let myDeckCount = 0;
  let opponentDeckCount = 0;

  for (const card of Object.values(rawState.cards)) {
    if (card.zone === 'DECK') {
      if (card.ownerPlayerId === bottomPlayerId) myDeckCount++;
      else opponentDeckCount++;
      continue;
    }
    if (card.zone === 'HAND') {
      if (card.controllerPlayerId === bottomPlayerId) myHandCards.push(card);
      else opponentHandCount++;
      publicCards[card.instanceId] = card;
      continue;
    }
    publicCards[card.instanceId] = card;
  }

  return {
    gameId: rawState.gameId,
    status: rawState.status,
    winnerId: rawState.winnerId,
    isDraw: rawState.isDraw,
    finishReason: rawState.finishReason,
    turnNumber: rawState.turnNumber,
    activePlayerId: rawState.activePlayerId,
    nonActivePlayerId: rawState.nonActivePlayerId,
    phase: rawState.phase,
    priorityPlayerId: rawState.priorityPlayerId,
    players: rawState.players,
    battlefields: rawState.battlefields,
    myHandCards,
    opponentHandCount,
    myDeckCount,
    opponentDeckCount,
    publicCards,
    currentCombat: rawState.currentCombat,
    timingWindow: rawState.timingWindow,
    currentPendingChoice: rawState.currentPendingChoice,
  };
}

/**
 * 基于当前步快照与视角 (`GOD` / `P0` / `P1`) 投影双方战区视图数据。
 * 当处于 `P0` / `P1` 视角时，严格调用引擎 `sanitizeGameStateForPlayer` 脱敏隐藏信息。
 */
export function projectReplayBoardPerspective(
  rawState: GameState,
  pov: ReplayPov,
  p1Id: string,
  p2Id: string,
  sanitizeStateForPlayer?: (state: GameState, forPlayerId: string) => PublicGameState
): ReplayBoardPerspective {
  const perspectivePlayerId = pov === 'P1' ? p2Id : p1Id;
  const opponentPlayerId = pov === 'P1' ? p1Id : p2Id;

  const publicState =
    pov !== 'GOD' && sanitizeStateForPlayer
      ? sanitizeStateForPlayer(rawState, perspectivePlayerId)
      : buildGodPublicState(rawState, perspectivePlayerId, opponentPlayerId);

  const collectSide = (
    pid: string,
    seatOrder: number,
    isPerspectiveOwner: boolean
  ): ReplaySideSnapshot => {
    const allCards = Object.values(publicState.publicCards || {});
    const costCards = allCards.filter(
      (c) => c.controllerPlayerId === pid && c.zone === 'COST'
    );
    const orbCards = allCards.filter(
      (c) => c.controllerPlayerId === pid && c.zone === 'SIGNAL_ORB'
    );
    const graveyardCards = allCards.filter(
      (c) => c.controllerPlayerId === pid && c.zone === 'GRAVEYARD'
    );
    const processingCards = allCards.filter(
      (c) => c.controllerPlayerId === pid && c.zone === 'PROCESSING'
    );

    const resolvedMyHandCards = publicState.myHandCards ?? [];
    const handCards =
      pov === 'GOD'
        ? Object.values(rawState.cards).filter(
            (c) => c.controllerPlayerId === pid && c.zone === 'HAND'
          )
        : isPerspectiveOwner
        ? resolvedMyHandCards
        : [];
    const handCount =
      pov === 'GOD'
        ? handCards.length
        : isPerspectiveOwner
        ? resolvedMyHandCards.length
        : publicState.opponentHandCount;
    const deckCount = isPerspectiveOwner
      ? publicState.myDeckCount
      : publicState.opponentDeckCount;

    return {
      playerId: pid,
      seatOrder,
      playerState: publicState.players[pid]!,
      slots: publicState.battlefields?.[pid] ?? [],
      handCards,
      handCount,
      isHandVisible: pov === 'GOD' || isPerspectiveOwner,
      deckCount,
      costCards,
      orbCards,
      graveyardCards,
      processingCards,
    };
  };

  const bottomSeat = pov === 'P1' ? 1 : 0;
  const topSeat = pov === 'P1' ? 0 : 1;

  return {
    pov,
    bottomSide: collectSide(perspectivePlayerId, bottomSeat, true),
    topSide: collectSide(opponentPlayerId, topSeat, false),
    publicState,
  };
}

/**
 * 校验当前检视卡牌在当前回放视角 (`pov`) 与步进视角投影下是否依然可见：
 * 仅允许匹配当前视角的 `publicCards`、`bottomSide.handCards`，或（仅 `pov === 'GOD'` 时）`topSide.handCards`；
 * 切换 POV 后跨视角隐藏手牌/暗区卡牌或过期实例一律返回 `null`，绝不泄露隐藏信息。
 */
export function resolveVisibleInspectedCard(
  inspectedCard: CardInstance | null,
  boardPerspective: ReplayBoardPerspective | null,
  pov: ReplayPov
): CardInstance | null {
  if (!inspectedCard || !boardPerspective) return null;
  const targetId = inspectedCard.instanceId;
  const inPublic = boardPerspective.publicState.publicCards?.[targetId];
  if (inPublic) return inPublic;
  const inBottomHand = boardPerspective.bottomSide.handCards.find(
    (c) => c.instanceId === targetId
  );
  if (inBottomHand) return inBottomHand;
  if (pov === 'GOD') {
    const inTopHand = boardPerspective.topSide.handCards.find(
      (c) => c.instanceId === targetId
    );
    if (inTopHand) return inTopHand;
  }
  return null;
}
