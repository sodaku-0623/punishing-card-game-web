import type { GameEvent, GamePhase, ZoneId } from '@zhanshuang/shared';
import { findCardByNumberOrId } from '@/lib/cards-data';

export interface CombatLogContext {
  myUserId?: string | null;
  playerNames?: Record<string, string>;
  cardNameLookup?: (idOrNumber: string) => string | undefined;
}

const PHASE_LABELS: Record<GamePhase, string> = {
  MULLIGAN_PHASE: '开局调度阶段',
  STAND_PHASE: '竖直阶段',
  DRAW_CHARGE_PHASE: '抽牌填充阶段',
  MAIN_PHASE: '主要阶段',
  COMBAT_ATTACK_DECLARATION: '攻击宣言步骤',
  COMBAT_FREE_TIMING: '自由时点步骤',
  COMBAT_CHARGE: '充能步骤',
  COMBAT_DAMAGE: '伤害步骤',
  COMBAT_BATTLE: '角色战斗步骤',
  END_PHASE: '结束阶段',
};

const ZONE_LABELS: Record<ZoneId, string> = {
  BATTLEFIELD: '战场',
  DECK: '牌组',
  HAND: '手牌',
  GRAVEYARD: '墓地',
  COST: '费用区',
  SIGNAL_ORB: '信号球区',
  PROCESSING: '处理区',
  EROSION: '侵蚀计数区',
  REMOVED: '游戏外',
};

export function formatPhaseLabel(phase: GamePhase): string {
  return PHASE_LABELS[phase] ?? phase;
}

export function formatZoneLabel(zone: ZoneId): string {
  return ZONE_LABELS[zone] ?? zone;
}

function formatPlayerLabel(playerId: string, ctx?: CombatLogContext): string {
  if (!playerId) return '玩家';
  if (ctx?.playerNames?.[playerId]) {
    return ctx.playerNames[playerId]!;
  }
  if (ctx?.myUserId) {
    return playerId === ctx.myUserId ? '己方' : '对方';
  }
  return playerId.length > 10 ? `${playerId.slice(0, 8)}…` : playerId;
}

function formatCardLabel(idOrNumber: string | undefined, ctx?: CombatLogContext): string {
  if (!idOrNumber) return '卡牌';
  if (idOrNumber.startsWith('hidden-cost:') || idOrNumber === 'HIDDEN_COST') return '暗费';
  if (idOrNumber.startsWith('hidden-orb:') || idOrNumber === 'HIDDEN_ORB') return '背面信号球';
  if (idOrNumber.startsWith('hidden-card:') || idOrNumber === 'HIDDEN_CARD') return '未公开卡牌';
  const fromCtx = ctx?.cardNameLookup?.(idOrNumber);
  if (fromCtx) return `《${fromCtx}》`;
  const def = findCardByNumberOrId(idOrNumber);
  if (def?.name) return `《${def.name}》`;
  return idOrNumber.length > 14 ? `${idOrNumber.slice(0, 12)}…` : idOrNumber;
}

/**
 * 将引擎发出的全部 26 类 GameEvent 格式化为可读的简体中文战局日志
 */
export function formatCombatLogEvent(evt: GameEvent, context?: CombatLogContext): string {
  switch (evt.type) {
    case 'GAME_STARTED':
      return `[开局] 对局开始，先攻玩家为 ${formatPlayerLabel(evt.firstPlayerId, context)}`;

    case 'TURN_STARTED':
      return `[回合] 第 ${evt.turnNumber} 回合开始 · 行动玩家：${formatPlayerLabel(evt.activePlayerId, context)}`;

    case 'PHASE_CHANGED':
      return `[阶段] ${formatPhaseLabel(evt.fromPhase)} → ${formatPhaseLabel(evt.toPhase)}`;

    case 'CARDS_DRAWN':
      return `[抽牌] ${formatPlayerLabel(evt.playerId, context)} 抽取了 ${evt.count} 张牌`;

    case 'MULLIGAN_COMPLETED':
      return `[调度] ${formatPlayerLabel(evt.playerId, context)} 将 ${evt.bottomCount} 张手牌放回牌组底并重抽 ${evt.redrawCount} 张`;

    case 'CARD_MOVED': {
      const cardName = evt.revealedCardNumber
        ? formatCardLabel(evt.revealedCardNumber, context)
        : formatCardLabel(evt.cardInstanceId, context);
      const fromText =
        evt.fromSlot !== undefined
          ? `${formatZoneLabel(evt.fromZone)}(位${evt.fromSlot + 1})`
          : formatZoneLabel(evt.fromZone);
      const toText =
        evt.toSlot !== undefined
          ? `${formatZoneLabel(evt.toZone)}(位${evt.toSlot + 1})`
          : formatZoneLabel(evt.toZone);
      return `[移动] ${cardName} 从${fromText}移至${toText}`;
    }

    case 'CARDS_SHUFFLED':
      return `[洗切] ${formatPlayerLabel(evt.playerId, context)} 洗切了${formatZoneLabel(evt.zone)}`;

    case 'COST_PAID': {
      const openCnt = evt.openCostTappedIds.length;
      const hiddenCnt = evt.hiddenCostDiscardedIds.length;
      const total = openCnt + hiddenCnt;
      const details: string[] = [];
      if (openCnt > 0) details.push(`横置明费 ${openCnt} 张`);
      if (hiddenCnt > 0) details.push(`支付暗费 ${hiddenCnt} 张`);
      return `[费用] ${formatPlayerLabel(evt.playerId, context)} 支付了 ${total} 费${
        details.length > 0 ? `（${details.join('，')}）` : ''
      }`;
    }

    case 'CARD_PLAYED': {
      const playerLabel = formatPlayerLabel(evt.playerId, context);
      const cardLabel = formatCardLabel(evt.cardInstanceId, context);
      const slotLabel = evt.slotIndex >= 0 ? `至卡位 ${evt.slotIndex + 1}` : '';
      return evt.isAscension
        ? `[升变] ${playerLabel} 升变出场了 ${cardLabel}${slotLabel}`
        : `[出牌] ${playerLabel} 使用了 ${cardLabel}${slotLabel}`;
    }

    case 'CARD_ASCENDED':
      return `[升变] ${formatCardLabel(evt.parentCardId, context)} 完成叠置，下方垫层共 ${evt.underneathCardIds.length} 张`;

    case 'CARD_EQUIPPED':
      return `[装备] ${formatCardLabel(evt.equipmentCardId, context)} 装备至 ${formatCardLabel(evt.roleCardId, context)}`;

    case 'ORBS_ELIMINATED':
      return `[信号球] ${formatPlayerLabel(evt.playerId, context)} 消除了 ${evt.orbCardIds.length} 张信号球，抽 ${evt.cardDrawnCount} 张牌`;

    case 'ATTACK_DECLARED': {
      const attackerLabel = formatCardLabel(evt.attackerCardId, context);
      const targetLabel =
        evt.targetType === 'PLAYER'
          ? '对方玩家'
          : formatCardLabel(evt.targetCardId, context);
      return `[攻击] ${attackerLabel} 宣告对 ${targetLabel} 发动进攻`;
    }

    case 'BLOCK_DECLARED':
      return evt.isBlocked
        ? `[阻挡] 守方以 ${formatCardLabel(evt.blockerCardId, context)} 宣告阻挡！`
        : '[阻挡] 守方放弃阻挡';

    case 'ATTACK_CHARGE_PERFORMED': {
      const destLabel = evt.resultDestination === 'HAND' ? '加入手牌' : '置入信号球区';
      return `[攻击充能] ${formatCardLabel(evt.attackerCardId, context)} 第 ${evt.chargeIndex} 次充能：翻出 ${formatCardLabel(evt.revealedCardId, context)} 并${destLabel}`;
    }

    case 'DAMAGE_CHARGE_PERFORMED':
      return `[伤害充能] ${formatPlayerLabel(evt.defenderPlayerId, context)} 翻出牌组顶 ${formatCardLabel(evt.revealedCardId, context)}，${
        evt.placedToCostFaceDown ? '背面置入费用区（暗费）' : '处理完毕'
      }`;

    case 'EROSION_INCREASED': {
      const reasonMap: Record<typeof evt.reason, string> = {
        DAMAGE: '战斗/伤害',
        DECK_REFRESH: '牌组耗尽刷新',
        EFFECT: '卡牌效果',
      };
      return `[侵蚀] ${formatPlayerLabel(evt.playerId, context)} 侵蚀计数 ${evt.previousValue} → ${evt.newValue}/7（${reasonMap[evt.reason]}）`;
    }

    case 'BATTLE_COMPARED':
      return `[战斗] ${formatCardLabel(evt.attackerCardId, context)} (${evt.attackerPP} PP) vs ${formatCardLabel(evt.defenderCardId, context)} (${evt.defenderPP} PP)${
        evt.destroyedDefenderCardId
          ? ` → ${formatCardLabel(evt.destroyedDefenderCardId, context)} 被战斗破坏！`
          : ' → 双方均未破坏 (7.6.1.b)'
      }`;

    case 'CARD_DESTROYED': {
      const reasonText =
        evt.reason === 'BATTLE'
          ? '战斗破坏'
          : evt.reason === 'PP_ZERO'
          ? 'PP≤0 规则破坏'
          : '效果破坏';
      return `[破坏] ${formatCardLabel(evt.cardInstanceId, context)} 因${reasonText}离开战场`;
    }

    case 'DECK_REFRESHED':
      return `[牌组更新] ${formatPlayerLabel(evt.playerId, context)} 牌组耗尽，将 ${evt.cardsShuffledCount} 张墓地牌洗回牌组并侵蚀至 ${evt.newErosionCount}/7 (9.2)`;

    case 'CHOICE_REQUIRED':
      return `[决策] 等待 ${formatPlayerLabel(evt.pendingChoice.playerId, context)} 做出选择：${evt.pendingChoice.prompt}`;

    case 'ABILITY_ACTIVATED':
      return `[能力] ${formatPlayerLabel(evt.playerId, context)} 发动了 ${evt.abilityName}`;

    case 'CHOICE_RESOLVED':
      return `[结算] ${formatPlayerLabel(evt.playerId, context)} 完成决策（已选 ${evt.selectedIds.length} 项）`;

    case 'PLAYER_DISCONNECTED':
      return `[断线] ${formatPlayerLabel(evt.playerId, context)}：${evt.message}`;

    case 'PLAYER_RECONNECTED':
      return `[重连] ${formatPlayerLabel(evt.playerId, context)}：${evt.message}`;

    case 'GAME_OVER':
      return evt.isDraw
        ? `[终局] 对局平局：${evt.reason}`
        : `[终局] ${evt.winnerPlayerId ? formatPlayerLabel(evt.winnerPlayerId, context) : '一方'} 获胜：${evt.reason}`;

    default: {
      const _exhaustive: never = evt;
      return `[事件] ${String(_exhaustive)}`;
    }
  }
}

export type CombatLogCategory = 'ALL' | 'COMBAT' | 'PLAY' | 'EFFECT' | 'ORB' | 'SYSTEM';

export interface ParsedCombatLogEntry {
  raw: string;
  tag: string;
  category: Exclude<CombatLogCategory, 'ALL'>;
  body: string;
  isSelf: boolean;
  isOpponent: boolean;
}

const LOG_TAG_TO_CATEGORY: Record<string, Exclude<CombatLogCategory, 'ALL'>> = {
  攻击: 'COMBAT',
  战斗结果: 'COMBAT',
  破坏: 'COMBAT',
  阻挡: 'COMBAT',
  攻击充能: 'COMBAT',
  伤害充能: 'COMBAT',
  出牌: 'PLAY',
  填费: 'PLAY',
  升变: 'PLAY',
  装备: 'PLAY',
  费用: 'PLAY',
  调度: 'PLAY',
  效果: 'EFFECT',
  能力: 'EFFECT',
  结算: 'EFFECT',
  决策: 'EFFECT',
  移动: 'EFFECT',
  洗切: 'EFFECT',
  牌组更新: 'EFFECT',
  信号球: 'ORB',
  开局: 'SYSTEM',
  回合: 'SYSTEM',
  阶段: 'SYSTEM',
  抽牌: 'SYSTEM',
  系统: 'SYSTEM',
  侵蚀: 'SYSTEM',
  胜利: 'SYSTEM',
  终局: 'SYSTEM',
  断线: 'SYSTEM',
  重连: 'SYSTEM',
  事件: 'SYSTEM',
};

/**
 * 解析 `formatCombatLogEvent` 输出的标准战斗日志行，供战斗日志过滤与着色渲染。
 */
export function parseCombatLogLine(line: string): ParsedCombatLogEntry {
  const match = line.match(/^\[([^\]]+)\]\s*(.*)$/);
  const tag = match ? match[1]! : '记录';
  const body = match ? match[2]! : line;
  const category = LOG_TAG_TO_CATEGORY[tag] ?? 'SYSTEM';
  return {
    raw: line,
    tag,
    category,
    body,
    isSelf: line.includes('己方'),
    isOpponent: line.includes('敌方'),
  };
}
