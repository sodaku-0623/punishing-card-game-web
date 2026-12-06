import type { CardInstance, GameState } from '@zhanshuang/shared';
import type { ReplayStepEntry } from '@/lib/replay-engine';
import { findCardByNumberOrId } from '@/lib/cards-data';

export type ReplayKeyMomentKind =
  | 'EROSION'
  | 'ASCENSION'
  | 'TRIPLE_ORB'
  | 'COMBAT'
  | 'GAME_OVER';

export interface ReplayKeyMoment {
  kind: ReplayKeyMomentKind;
  stepIndex: number;
  turnNumber: number;
  label: string;
  actor?: string;
  tone: 'crimson' | 'teal' | 'gold';
}

export interface ReplayTurnSummary {
  turnNumber: number;
  startStep: number;
  endStep: number;
  activePlayerId: string;
  erosionDeltaByPlayer: Record<string, number>;
  eventsCount: number;
}

export interface ReplayStepDiff {
  erosionDeltas: Record<string, number>;
  handCountDeltas: Record<string, number>;
  costCountDeltas: Record<string, number>;
  enteredField: CardInstance[];
  leftField: CardInstance[];
}

const ACTION_TYPE_LABELS: Record<string, string> = {
  RESOLVE_MULLIGAN: '完成手牌调度',
  CHARGE_COST_FROM_HAND: '抽牌填充明费',
  PLAY_CARD: '使用卡牌',
  ACTIVATE_ABILITY: '发动【起】动能力',
  ELIMINATE_3_ORBS: '信号球三消抽牌',
  DECLARE_ATTACK: '角色攻击宣言',
  DECLARE_BLOCK: '防守阻挡宣言',
  PERFORM_ASSIST: '发动【协战】',
  USE_INSTANT: '使用【瞬时】能力',
  PASS_ACTION_TIMING: '让渡时点 / 结束阶段',
  SUBMIT_CHOICE: '提交效果抉择',
};

function resolveActorName(
  playerId: string,
  playerNames?: Record<string, string>
): string {
  return playerNames?.[playerId] || playerId.slice(0, 8);
}

/**
 * 提取高价值回放节点（终局、侵蚀上升、升变登场、信号球三消、交战宣言），供时间轴快速跳转。
 */
export function extractReplayKeyMoments(
  steps: ReplayStepEntry[],
  playerNames?: Record<string, string>
): ReplayKeyMoment[] {
  const moments: ReplayKeyMoment[] = [];

  for (let i = 0; i < steps.length; i++) {
    const entry = steps[i]!;
    const turnNumber = entry.rawState.turnNumber;

    const gameOverEvt = entry.events.find((e) => e.type === 'GAME_OVER');
    if (gameOverEvt && gameOverEvt.type === 'GAME_OVER') {
      moments.push({
        kind: 'GAME_OVER',
        stepIndex: i,
        turnNumber,
        label: gameOverEvt.isDraw ? '平局终局' : '终局分出胜负',
        actor: gameOverEvt.winnerPlayerId
          ? resolveActorName(gameOverEvt.winnerPlayerId, playerNames)
          : undefined,
        tone: 'gold',
      });
      continue;
    }

    const erosionEvt = entry.events.find(
      (e) => e.type === 'EROSION_INCREASED' && e.newValue !== e.previousValue
    );
    if (erosionEvt && erosionEvt.type === 'EROSION_INCREASED') {
      const actor = resolveActorName(erosionEvt.playerId, playerNames);
      moments.push({
        kind: 'EROSION',
        stepIndex: i,
        turnNumber,
        label: `${actor} 侵蚀 ${erosionEvt.previousValue}→${erosionEvt.newValue}`,
        actor,
        tone: 'crimson',
      });
      continue;
    }

    const ascEvt = entry.events.find(
      (e) => (e.type === 'CARD_PLAYED' && e.isAscension) || e.type === 'CARD_ASCENDED'
    );
    if (ascEvt) {
      const actorId =
        ascEvt.type === 'CARD_PLAYED'
          ? ascEvt.playerId
          : entry.action?.playerId || entry.rawState.activePlayerId;
      const actor = resolveActorName(actorId, playerNames);
      const cardId =
        ascEvt.type === 'CARD_PLAYED'
          ? ascEvt.cardInstanceId
          : ascEvt.type === 'CARD_ASCENDED'
            ? ascEvt.parentCardId
            : '';
      const cardObj = entry.rawState.cards[cardId];
      const cardName = cardObj
        ? findCardByNumberOrId(cardObj.cardNumber || cardObj.cardId)?.name || cardObj.cardNumber
        : '角色';
      moments.push({
        kind: 'ASCENSION',
        stepIndex: i,
        turnNumber,
        label: `${actor} 升变《${cardName}》`,
        actor,
        tone: 'teal',
      });
      continue;
    }

    const orbEvt = entry.events.find((e) => e.type === 'ORBS_ELIMINATED');
    if (orbEvt && orbEvt.type === 'ORBS_ELIMINATED') {
      const actor = resolveActorName(orbEvt.playerId, playerNames);
      moments.push({
        kind: 'TRIPLE_ORB',
        stepIndex: i,
        turnNumber,
        label: `${actor} 三消抽 ${orbEvt.cardDrawnCount} 牌`,
        actor,
        tone: 'gold',
      });
      continue;
    }

    const atkEvt = entry.events.find((e) => e.type === 'ATTACK_DECLARED');
    if (atkEvt && atkEvt.type === 'ATTACK_DECLARED') {
      const atkCard = entry.rawState.cards[atkEvt.attackerCardId];
      const atkName = atkCard
        ? findCardByNumberOrId(atkCard.cardNumber || atkCard.cardId)?.name || atkCard.cardNumber
        : '角色';
      const actor = resolveActorName(
        atkCard?.controllerPlayerId || entry.rawState.activePlayerId,
        playerNames
      );
      moments.push({
        kind: 'COMBAT',
        stepIndex: i,
        turnNumber,
        label: `${actor}《${atkName}》发起攻击`,
        actor,
        tone: 'crimson',
      });
    }
  }

  return moments;
}

/**
 * 按回合编号归并回放步骤索引区间与侵蚀度净变化。
 */
export function groupReplayTurns(steps: ReplayStepEntry[]): ReplayTurnSummary[] {
  if (steps.length === 0) return [];
  const groups: ReplayTurnSummary[] = [];

  for (let i = 0; i < steps.length; i++) {
    const entry = steps[i]!;
    const turnNumber = entry.rawState.turnNumber;
    const prev = groups[groups.length - 1];
    if (!prev || prev.turnNumber !== turnNumber) {
      const prevStep = i > 0 ? steps[i - 1] : undefined;
      const erosionDeltas: Record<string, number> = {};
      for (const pid of Object.keys(entry.rawState.players || {})) {
        const before = prevStep
          ? prevStep.rawState.players[pid]?.erosionCount ?? 0
          : entry.rawState.players[pid]?.erosionCount ?? 0;
        const after = entry.rawState.players[pid]?.erosionCount ?? 0;
        erosionDeltas[pid] = after - before;
      }
      groups.push({
        turnNumber,
        startStep: i,
        endStep: i,
        activePlayerId: entry.rawState.activePlayerId,
        erosionDeltaByPlayer: erosionDeltas,
        eventsCount: entry.events.length,
      });
    } else {
      prev.endStep = i;
      prev.eventsCount += entry.events.length;
      const baseStep = prev.startStep > 0 ? steps[prev.startStep - 1] : steps[prev.startStep];
      for (const pid of Object.keys(entry.rawState.players || {})) {
        const before = baseStep?.rawState.players[pid]?.erosionCount ?? 0;
        const after = entry.rawState.players[pid]?.erosionCount ?? 0;
        prev.erosionDeltaByPlayer[pid] = after - before;
      }
    }
  }

  return groups;
}

function countHandByPlayer(state: GameState): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const pid of Object.keys(state.players || {})) {
    counts[pid] = 0;
  }
  for (const card of Object.values(state.cards || {})) {
    if (card.zone === 'HAND') {
      counts[card.controllerPlayerId] = (counts[card.controllerPlayerId] ?? 0) + 1;
    }
  }
  return counts;
}

/**
 * 计算相邻两步状态之间的关键桌面与资源增量差异。
 */
export function computeReplayDiff(
  prevStep: ReplayStepEntry | null | undefined,
  currStep: ReplayStepEntry | null | undefined
): ReplayStepDiff {
  if (!currStep || !prevStep) {
    return {
      erosionDeltas: {},
      handCountDeltas: {},
      costCountDeltas: {},
      enteredField: [],
      leftField: [],
    };
  }

  const prevState = prevStep.rawState;
  const currState = currStep.rawState;
  const erosionDeltas: Record<string, number> = {};
  const costCountDeltas: Record<string, number> = {};
  const handCountDeltas: Record<string, number> = {};

  const prevHandCounts = countHandByPlayer(prevState);
  const currHandCounts = countHandByPlayer(currState);

  for (const pid of Object.keys(currState.players || {})) {
    const eDelta =
      (currState.players[pid]?.erosionCount ?? 0) -
      (prevState.players[pid]?.erosionCount ?? 0);
    if (eDelta !== 0) erosionDeltas[pid] = eDelta;

    const cDelta =
      (currState.players[pid]?.totalCostCount ?? 0) -
      (prevState.players[pid]?.totalCostCount ?? 0);
    if (cDelta !== 0) costCountDeltas[pid] = cDelta;

    const hDelta = (currHandCounts[pid] ?? 0) - (prevHandCounts[pid] ?? 0);
    if (hDelta !== 0) handCountDeltas[pid] = hDelta;
  }

  const prevFieldMap = new Map<string, CardInstance>();
  const currFieldMap = new Map<string, CardInstance>();
  for (const c of Object.values(prevState.cards || {})) {
    if (c.zone === 'BATTLEFIELD') prevFieldMap.set(c.instanceId, c);
  }
  for (const c of Object.values(currState.cards || {})) {
    if (c.zone === 'BATTLEFIELD') currFieldMap.set(c.instanceId, c);
  }

  const enteredField: CardInstance[] = [];
  const leftField: CardInstance[] = [];

  for (const [id, c] of currFieldMap) {
    if (!prevFieldMap.has(id)) enteredField.push(c);
  }
  for (const [id, c] of prevFieldMap) {
    if (!currFieldMap.has(id)) leftField.push(c);
  }

  return {
    erosionDeltas,
    handCountDeltas,
    costCountDeltas,
    enteredField,
    leftField,
  };
}

/**
 * 格式化当前回放帧的核心操作标题。
 */
export function formatReplayActionHeadline(
  stepEntry: ReplayStepEntry,
  playerNames?: Record<string, string>
): string {
  if (!stepEntry.action) {
    return '开局初始桌面状态';
  }
  const actor = resolveActorName(stepEntry.action.playerId, playerNames);
  const payload = stepEntry.action.payload as { isAscension?: boolean; cardInstanceId?: string };
  if (stepEntry.action.actionType === 'PLAY_CARD' && payload?.cardInstanceId) {
    const card = stepEntry.rawState.cards[payload.cardInstanceId];
    const name = card
      ? findCardByNumberOrId(card.cardNumber || card.cardId)?.name || card.cardNumber
      : undefined;
    if (name) {
      return `${actor} ${payload.isAscension ? '升变登场' : '使用'}《${name}》`;
    }
  }
  const verb = ACTION_TYPE_LABELS[stepEntry.action.actionType] || stepEntry.action.actionType;
  return `${actor} · ${verb}`;
}
