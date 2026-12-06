import {
  CardInstance,
  CardType,
  PublicGameState,
} from '@zhanshuang/shared';
import { findCardByNumberOrId } from '@/lib/cards-data';
import {
  canEquipToRoleFrontend,
  canPlayAssistOnSlot,
  getAscensionPlan,
  getCardEffectiveCostInfo,
  getSlotOccupancy,
  isBattlefieldSlotEmpty,
  isLegalRoleAttackTarget,
  isSlotEffectiveRoleCard,
} from '@/lib/battle-actions';
import { getTimingStatus, type TimingStatus } from '@/lib/timing';

export type PrimaryActionKind =
  | 'PASS_TIMING'
  | 'SKIP_CHARGE'
  | 'OPEN_CHOICE'
  | 'WAITING'
  | 'NONE';

export type PrimaryActionTone = 'teal' | 'gold' | 'crimson' | 'neutral';

export interface PrimaryActionSpec {
  kind: PrimaryActionKind;
  label: string;
  subLabel?: string;
  hotkey?: string;
  tone: PrimaryActionTone;
  disabled: boolean;
}

export interface ActiveDragIntent {
  kind: 'HAND_CARD' | 'ATTACKER' | 'EQUIP';
  cardId: string;
  cardType?: CardType;
}

export interface FrontlinePromptSpec {
  badge: string;
  headline: string;
  detail?: string;
  tone: PrimaryActionTone;
  showCancelTargeting: boolean;
  canCenterDropTactics: boolean;
}

export interface SlotDropHint {
  kind:
    | 'NONE'
    | 'PLAY_ROLE'
    | 'ASCEND'
    | 'EQUIP'
    | 'ASSIST'
    | 'REPLACE_ASSIST'
    | 'ATTACK'
    | 'INVALID';
  label?: string;
  tone?: 'teal' | 'gold' | 'crimson' | 'muted';
}

/**
 * 推导底部战术控制台右侧唯一核心主操作按钮规格。
 */
export function resolvePrimaryAction(
  gameState: PublicGameState | null | undefined,
  myUserId: string,
  timing: TimingStatus | null,
  hasMyPendingChoice: boolean
): PrimaryActionSpec {
  if (!gameState) {
    return {
      kind: 'NONE',
      label: '未连接',
      tone: 'neutral',
      disabled: true,
    };
  }

  if (gameState.status === 'FINISHED') {
    return {
      kind: 'WAITING',
      label: '对局已结束',
      tone: 'neutral',
      disabled: true,
    };
  }

  if (hasMyPendingChoice) {
    return {
      kind: 'OPEN_CHOICE',
      label: '处理待决效果',
      subLabel: '当前需要完成卡牌抉择',
      tone: 'gold',
      disabled: false,
    };
  }

  if (gameState.currentPendingChoice || gameState.opponentPendingChoice) {
    return {
      kind: 'WAITING',
      label: '对手决策中',
      subLabel: '等待效果处理完成',
      tone: 'neutral',
      disabled: true,
    };
  }

  if (timing?.canPass) {
    let tone: PrimaryActionTone = 'teal';
    if (
      timing.canDeclareBlock ||
      (timing.hasInstantPriority && timing.timingWindowKind === 'FREE_TIMING')
    ) {
      tone = 'crimson';
    } else if (timing.hasInstantPriority && timing.timingWindowKind === 'END_PHASE') {
      tone = 'gold';
    }

    return {
      kind: 'PASS_TIMING',
      label: timing.passLabel || '结束阶段',
      subLabel: timing.hasInstantPriority
        ? '让渡当前【瞬时】优先权'
        : timing.canDeclareBlock
          ? '不指派阻挡角色'
          : '推进至下一阶段',
      hotkey: 'Space',
      tone,
      disabled: false,
    };
  }

  if (gameState.phase === 'DRAW_CHARGE_PHASE' && gameState.activePlayerId === myUserId) {
    return {
      kind: 'SKIP_CHARGE',
      label: '跳过充能填充',
      subLabel: '直接进入主要阶段 (或点击手牌充费)',
      hotkey: 'Space',
      tone: 'gold',
      disabled: false,
    };
  }

  if (timing?.waitingHint) {
    return {
      kind: 'WAITING',
      label: timing.waitingHint,
      tone: 'neutral',
      disabled: true,
    };
  }

  if (gameState.phase === 'MULLIGAN_PHASE') {
    return {
      kind: 'WAITING',
      label: '开局调度中',
      subLabel: '等待双方完成手牌调度',
      tone: 'neutral',
      disabled: true,
    };
  }

  return {
    kind: 'WAITING',
    label: gameState.activePlayerId === myUserId ? '阶段自动推进' : '对手行动中',
    subLabel: gameState.activePlayerId === myUserId ? '系统正在结算阶段动作' : '等待对手完成操作',
    tone: 'neutral',
    disabled: true,
  };
}

/**
 * 推导中央「战术交战区」前沿横条的实时交互与交战引导。
 */
export function resolveFrontlinePrompt(
  gameState: PublicGameState,
  myUserId: string,
  options: {
    targetingMode?: 'NONE' | 'ATTACK' | 'EQUIP';
    selectedHandCard?: CardInstance;
    selectedAttackerCard?: CardInstance;
    selectedEquipCard?: CardInstance;
    activeDragIntent?: ActiveDragIntent | null;
    timing?: TimingStatus | null;
  }
): FrontlinePromptSpec {
  const {
    targetingMode = 'NONE',
    selectedHandCard,
    selectedAttackerCard,
    selectedEquipCard,
    activeDragIntent,
    timing,
  } = options;

  const isCombatDrag = activeDragIntent?.kind === 'HAND_CARD';
  const draggedCard = isCombatDrag
    ? gameState.myHandCards?.find((c) => c.instanceId === activeDragIntent.cardId)
    : undefined;
  const draggedDef = draggedCard
    ? findCardByNumberOrId(draggedCard.cardNumber || draggedCard.cardId)
    : undefined;
  const canCenterDropTactics = Boolean(
    draggedDef && draggedDef.cardType === CardType.TACTICS
  );

  if (canCenterDropTactics && draggedDef) {
    return {
      badge: 'DROP ZONE',
      headline: `松开手牌以使用战术《${draggedDef.name}》`,
      detail: '无需指定具体卡位，放入中央交战区即可直接发动',
      tone: 'teal',
      showCancelTargeting: false,
      canCenterDropTactics: true,
    };
  }

  if (targetingMode === 'ATTACK' && selectedAttackerCard) {
    const def = findCardByNumberOrId(
      selectedAttackerCard.cardNumber || selectedAttackerCard.cardId
    );
    return {
      badge: 'ATTACK TARGETING',
      headline: `《${def?.name || selectedAttackerCard.cardNumber}》攻击目标选择中`,
      detail: '点击高亮敌方角色发起交战，或点击敌方侵蚀面板直接攻击玩家 (右键 / Esc 取消)',
      tone: 'crimson',
      showCancelTargeting: true,
      canCenterDropTactics: false,
    };
  }

  if (targetingMode === 'EQUIP' && selectedEquipCard) {
    const def = findCardByNumberOrId(
      selectedEquipCard.cardNumber || selectedEquipCard.cardId
    );
    return {
      badge: 'EQUIP TARGETING',
      headline: `正在为《${def?.name || selectedEquipCard.cardNumber}》选择装备对象`,
      detail: '点击高亮己方角色完成装备附着 (右键 / Esc 取消)',
      tone: 'gold',
      showCancelTargeting: true,
      canCenterDropTactics: false,
    };
  }

  if (gameState.currentCombat) {
    const combat = gameState.currentCombat;
    const attacker = gameState.publicCards?.[combat.attackerCardId];
    const targetCard = combat.targetCardId
      ? gameState.publicCards?.[combat.targetCardId]
      : undefined;
    const attackerName = attacker
      ? findCardByNumberOrId(attacker.cardNumber || attacker.cardId)?.name || attacker.cardNumber
      : '攻击角色';
    const isMyAttack = attacker?.controllerPlayerId === myUserId;
    const targetLabel =
      combat.targetType === 'PLAYER'
        ? isMyAttack
          ? '对方玩家'
          : '我方玩家'
        : targetCard
          ? `《${findCardByNumberOrId(targetCard.cardNumber || targetCard.cardId)?.name || targetCard.cardNumber}》`
          : '敌方角色';
    return {
      badge: timing?.canDeclareBlock ? 'BLOCK STEP' : 'COMBAT CLASH',
      headline: `${isMyAttack ? '我方' : '敌方'}《${attackerName}》 ▸ 攻击${targetLabel}`,
      detail: timing?.canDeclareBlock
        ? '请点击己方可用角色「宣告阻挡」，或按 Space 放弃阻挡'
        : timing?.hasInstantPriority
          ? '自由时点：可使用【瞬时】手牌/能力或按 Space 让渡'
          : undefined,
      tone: 'crimson',
      showCancelTargeting: false,
      canCenterDropTactics: false,
    };
  }

  if (selectedHandCard) {
    const def = findCardByNumberOrId(selectedHandCard.cardNumber || selectedHandCard.cardId);
    const name = def?.name || selectedHandCard.cardNumber;
    if (gameState.phase === 'DRAW_CHARGE_PHASE' && gameState.activePlayerId === myUserId) {
      return {
        badge: 'CHARGE COST',
        headline: `已选中《${name}》`,
        detail: '点击下方「充能为明费」或拖拽至己方费用区以补充 1 点明费',
        tone: 'gold',
        showCancelTargeting: false,
        canCenterDropTactics: false,
      };
    }
    if (def?.cardType === CardType.ROLE) {
      return {
        badge: 'DEPLOY',
        headline: `已选中角色《${name}》`,
        detail: '点击或拖拽至下方高亮卡位登场；若下方支持升变则可叠置在对应角色上',
        tone: 'teal',
        showCancelTargeting: false,
        canCenterDropTactics: false,
      };
    }
    if (def?.cardType === CardType.EQUIPMENT) {
      return {
        badge: 'EQUIPMENT',
        headline: `已选中装备《${name}》`,
        detail: '可放置到己方空卡位独立在场，或直接点击/拖放到己方角色卡位装备',
        tone: 'gold',
        showCancelTargeting: false,
        canCenterDropTactics: false,
      };
    }
    if (def?.cardType === CardType.ASSIST) {
      return {
        badge: 'ASSIST',
        headline: `已选中辅助机《${name}》`,
        detail: '点击高亮己方卡位或下方操作栏部署（已有辅助机的卡位将被替换）',
        tone: 'teal',
        showCancelTargeting: false,
        canCenterDropTactics: false,
      };
    }
    return {
      badge: 'TACTICS',
      headline: `已选中战术《${name}》`,
      detail: '点击下方「发动战术 / 放置信号球」或直接拖放到中央战术交战区使用',
      tone: 'teal',
      showCancelTargeting: false,
      canCenterDropTactics: false,
    };
  }

  if (gameState.phase === 'DRAW_CHARGE_PHASE') {
    const isMine = gameState.activePlayerId === myUserId;
    return {
      badge: '6.3 CHARGE',
      headline: isMine ? '抽牌填充阶段：选择 1 张手牌充能为明费' : '对手正在进行抽牌与充能判断',
      detail: isMine ? '点击「充能为明费」放入费用区，或按 Space 跳过进入主要阶段' : undefined,
      tone: isMine ? 'gold' : 'neutral',
      showCancelTargeting: false,
      canCenterDropTactics: false,
    };
  }

  return {
    badge: timing?.hasInstantPriority ? 'INSTANT TIMING' : 'BATTLEFIELD READY',
    headline: timing?.hasInstantPriority
      ? timing.windowTitle || '瞬时响应窗口已开启'
      : gameState.activePlayerId === myUserId
        ? '我方主要阶段：点击或拖拽手牌登场，点击角色发起交战'
        : '对手回合进行中：随时关注对方动向与瞬时防线',
    tone: timing?.hasInstantPriority ? 'gold' : 'neutral',
    showCancelTargeting: false,
    canCenterDropTactics: false,
  };
}

/**
 * 推导单个卡位在拖拽或选中目标模式下的语义落地提示。
 */
export function resolveSlotDropHint(
  gameState: PublicGameState,
  myUserId: string,
  slotIndex: number,
  isOpponent: boolean,
  intent: ActiveDragIntent | null | undefined
): SlotDropHint {
  if (!intent) return { kind: 'NONE' };

  const publicCards = gameState.publicCards || {};
  const timing = getTimingStatus(gameState, myUserId);

  if (intent.kind === 'ATTACKER') {
    if (!isOpponent) return { kind: 'NONE' };
    if (!timing.canActMainPhase) return { kind: 'NONE' };
    const attacker = publicCards[intent.cardId];
    if (!attacker) return { kind: 'NONE' };
    const oppId = Object.keys(gameState.players || {}).find((id) => id !== myUserId);
    if (!oppId) return { kind: 'NONE' };
    const slot = (gameState.battlefields?.[oppId] || []).find((s) => s.slotIndex === slotIndex);
    if (!slot) return { kind: 'NONE' };
    const occ = getSlotOccupancy(slot, publicCards);
    if (occ.kind !== 'ROLE' || !occ.card) return { kind: 'NONE' };
    if (isLegalRoleAttackTarget(gameState, myUserId, attacker, occ.card)) {
      return { kind: 'ATTACK', label: '点击发起攻击', tone: 'crimson' };
    }
    return { kind: 'INVALID', label: '非合法目标', tone: 'muted' };
  }

  if (intent.kind === 'EQUIP') {
    if (isOpponent || !timing.canActMainPhase) return { kind: 'NONE' };
    const equipCard = publicCards[intent.cardId];
    const slot = (gameState.battlefields?.[myUserId] || []).find((s) => s.slotIndex === slotIndex);
    if (!equipCard || !slot) return { kind: 'NONE' };
    const occ = getSlotOccupancy(slot, publicCards);
    if (occ.kind !== 'ROLE' || !occ.card) return { kind: 'NONE' };
    if (canEquipToRoleFrontend(gameState, myUserId, equipCard, occ.card)) {
      return { kind: 'EQUIP', label: '装备给此角色', tone: 'gold' };
    }
    return { kind: 'INVALID', label: '不可叠装', tone: 'muted' };
  }

  // HAND_CARD
  if (isOpponent || !timing.canActMainPhase) return { kind: 'NONE' };
  const handCard = gameState.myHandCards?.find((c) => c.instanceId === intent.cardId);
  if (!handCard) return { kind: 'NONE' };
  const def = findCardByNumberOrId(handCard.cardNumber || handCard.cardId);
  const slot = (gameState.battlefields?.[myUserId] || []).find((s) => s.slotIndex === slotIndex);
  if (!def || !slot) return { kind: 'NONE' };

  const occ = getSlotOccupancy(slot, publicCards);
  const availCost =
    (gameState.players?.[myUserId]?.availableOpenCostCount ?? 0) +
    (gameState.players?.[myUserId]?.hiddenCostCount ?? 0);

  if (def.cardType === CardType.ROLE) {
    const ascPlan = getAscensionPlan(gameState, myUserId, handCard);
    const targetRoleCard = occ.kind === 'ROLE' ? occ.card : undefined;
    if (
      targetRoleCard &&
      ascPlan?.targets.some(
        (t) => t.zone === 'BATTLEFIELD' && t.card.instanceId === targetRoleCard.instanceId
      )
    ) {
      if (ascPlan.canAscend) {
        return { kind: 'ASCEND', label: `升变叠置 (${ascPlan.ascensionCost}费)`, tone: 'teal' };
      }
      return { kind: 'INVALID', label: ascPlan.reason || '暂不可升变', tone: 'muted' };
    }
    if (isBattlefieldSlotEmpty(slot)) {
      const cost = getCardEffectiveCostInfo(gameState, myUserId, handCard).minPayableCost;
      if (cost <= availCost) {
        return { kind: 'PLAY_ROLE', label: `投放登场 (${cost}费)`, tone: 'teal' };
      }
      return { kind: 'INVALID', label: `费用不足 (${cost}费)`, tone: 'muted' };
    }
    return { kind: 'NONE' };
  }

  if (def.cardType === CardType.EQUIPMENT) {
    const cost = getCardEffectiveCostInfo(gameState, myUserId, handCard).minPayableCost;
    if (cost > availCost) {
      return occ.kind === 'ROLE' || isBattlefieldSlotEmpty(slot)
        ? { kind: 'INVALID', label: `费用不足 (${cost}费)`, tone: 'muted' }
        : { kind: 'NONE' };
    }
    if (occ.kind === 'ROLE' && occ.card) {
      if (canEquipToRoleFrontend(gameState, myUserId, handCard, occ.card)) {
        return { kind: 'EQUIP', label: '装备到此角色', tone: 'gold' };
      }
      return { kind: 'INVALID', label: '不可重复装备', tone: 'muted' };
    }
    if (isBattlefieldSlotEmpty(slot)) {
      return { kind: 'EQUIP', label: '独立放置卡位', tone: 'teal' };
    }
    return { kind: 'NONE' };
  }

  if (def.cardType === CardType.ASSIST) {
    if (!canPlayAssistOnSlot(slot, publicCards)) return { kind: 'NONE' };
    const cost = getCardEffectiveCostInfo(gameState, myUserId, handCard).minPayableCost;
    if (cost > availCost) {
      return { kind: 'INVALID', label: `费用不足 (${cost}费)`, tone: 'muted' };
    }
    return isSlotEffectiveRoleCard(slot, publicCards, slot.assistCardId || '') || slot.assistCardId
      ? { kind: 'REPLACE_ASSIST', label: '替换部署辅助机', tone: 'gold' }
      : { kind: 'ASSIST', label: '部署辅助机', tone: 'teal' };
  }

  return { kind: 'NONE' };
}
