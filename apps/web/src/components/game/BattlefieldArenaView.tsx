'use client';

import React, { useMemo, useCallback, useState } from 'react';
import { getTimingStatus } from '@/lib/timing';
import {
  BattlefieldSlot,
  PublicGameState,
  CardInstance,
  CardType,
} from '@zhanshuang/shared';
import { BattlefieldSlotView } from './BattlefieldSlotView';
import { ProcessingZoneView } from './ProcessingZoneView';
import { DeckZoneView } from './DeckZoneView';
import { GraveyardZoneView } from './GraveyardZoneView';
import { Swords, Shield, Zap, X } from 'lucide-react';
import { findCardByNumberOrId } from '@/lib/cards-data';
import {
  getSlotOccupancy,
  isBattlefieldSlotEmpty,
  isSlotEffectiveRoleCard,
  canPlayAssistOnSlot,
  canRolePerformAssist,
  getCardActivatedAbilityOptions,
  getAscensionPlan,
  getAttackerCapabilities,
  isLegalRoleAttackTarget,
  canRoleBlockAttacker,
  ActivatedAbilityOption,
  NonTacticsInstantOption,
} from '@/lib/battle-actions';
import {
  resolveFrontlinePrompt,
  resolveSlotDropHint,
  type ActiveDragIntent,
} from '@/lib/action-prompt';

const EMPTY_SLOTS: BattlefieldSlot[] = [];
const EMPTY_ABILITY_OPTIONS: ActivatedAbilityOption[] = [];

export interface AttackAnimInfo {
  attackerCardId: string;
  targetCardId?: string;
  targetType: 'PLAYER' | 'CHARACTER';
  direction: 'UP' | 'DOWN'; // UP: player attacking, DOWN: opponent attacking
  isClashing: boolean;
  clashX?: number; // %
  clashY?: number; // %
}

interface BattlefieldArenaViewProps {
  gameState: PublicGameState;
  resolvedMyUserId: string;
  opponentUserId: string;
  isMyTurn: boolean;
  selectedHandCardId: string | null;
  selectedBattlefieldCardId: string | null;
  attackAnim: AttackAnimInfo | null;
  myGraveyardCards: CardInstance[];
  opponentGraveyardCards: CardInstance[];
  usableNonTacticsInstants?: NonTacticsInstantOption[];
  targetingMode?: 'NONE' | 'ATTACK' | 'EQUIP';
  activeDragIntent?: ActiveDragIntent | null;
  onDragIntentChange?: (intent: ActiveDragIntent | null) => void;
  onDropTacticsCenter?: (cardInstanceId: string) => void;
  onCancelTargeting?: () => void;
  onRoleClick: (cardId: string) => void;
  onRoleDoubleClick: (cardId: string) => void;
  onRoleContextMenu: (e: React.MouseEvent, card: CardInstance) => void;
  onRoleLongPress: (card: CardInstance) => void;
  onRoleHover: (card: CardInstance | null) => void;
  onSlotClick: (slotIndex: number) => void;
  onActivateAbility: (cardId: string, abilityIndex?: number) => void;
  onOpenUnderneath?: (card: CardInstance) => void;
  onAttackClick: (cardId: string) => void;
  onBlockClick: (cardId: string) => void;
  onEquipStartClick?: (equipmentCardId: string) => void;
  onPerformAssistClick?: (hostRoleCardId: string) => void;
  onUseInstant?: (cardInstanceId: string) => void;
  onPassTiming: () => void;
  onDropCardToSlot: (slotIndex: number, cardInstanceId: string) => void;
  onDropAttackTarget: (targetCardId: string, attackerCardId: string) => void;
  onDropEquipToRole?: (targetRoleCardId: string, equipmentCardId: string) => void;
  onInspectCard: (card: CardInstance) => void;
  onOpenGraveyard: (cards: CardInstance[], title: string) => void;
}

// 己方 5 个卡位在 2560 x 1440 官方竞技对战场地上的定位百分比 (对应官方战场区 5 个卡位)
const MY_SLOT_POSITIONS = [
  { left: '14.06%', width: '13.28%' }, // 卡位 1 (Slot 0)
  { left: '27.97%', width: '13.28%' }, // 卡位 2 (Slot 1)
  { left: '41.88%', width: '13.28%' }, // 卡位 3 (Slot 2)
  { left: '55.78%', width: '13.28%' }, // 卡位 4 (Slot 3)
  { left: '69.69%', width: '13.28%' }, // 卡位 5 (Slot 4)
];

// 敌方 5 个卡位在 180° 旋转对决半场上的精准面对面定位百分比
const OPPONENT_SLOT_POSITIONS = [
  { left: '69.69%', width: '13.28%' }, // 敌方 Slot 0 (面对我方 Slot 4)
  { left: '55.78%', width: '13.28%' }, // 敌方 Slot 1 (面对我方 Slot 3)
  { left: '41.88%', width: '13.28%' }, // 敌方 Slot 2 (面对我方 Slot 2)
  { left: '27.97%', width: '13.28%' }, // 敌方 Slot 3 (面对我方 Slot 1)
  { left: '14.06%', width: '13.28%' }, // 敌方 Slot 4 (面对我方 Slot 0)
];

export const BattlefieldArenaView: React.FC<BattlefieldArenaViewProps> = React.memo(({
  gameState,
  resolvedMyUserId,
  opponentUserId,
  isMyTurn,
  selectedHandCardId,
  selectedBattlefieldCardId,
  attackAnim,
  myGraveyardCards,
  opponentGraveyardCards,
  usableNonTacticsInstants = [],
  targetingMode = 'NONE',
  activeDragIntent = null,
  onDragIntentChange,
  onDropTacticsCenter,
  onCancelTargeting,
  onRoleClick,
  onRoleDoubleClick,
  onRoleContextMenu,
  onRoleLongPress,
  onRoleHover,
  onSlotClick,
  onActivateAbility,
  onOpenUnderneath,
  onAttackClick,
  onBlockClick,
  onEquipStartClick,
  onPerformAssistClick,
  onUseInstant,
  onPassTiming,
  onDropCardToSlot,
  onDropAttackTarget,
  onDropEquipToRole,
  onInspectCard,
  onOpenGraveyard,
}) => {
  const timing = getTimingStatus(gameState, resolvedMyUserId);
  const mySlots = useMemo(
    () => gameState.battlefields?.[resolvedMyUserId] || EMPTY_SLOTS,
    [gameState.battlefields, resolvedMyUserId]
  );
  const opponentSlots = useMemo(
    () => gameState.battlefields?.[opponentUserId] || EMPTY_SLOTS,
    [gameState.battlefields, opponentUserId]
  );

  // 为每个己方卡位缓存【起】动能力列表引用，避免切换选中或播放动画时击穿 BattlefieldSlotView 的 memo
  const mySlotActivateOptions = useMemo(
    () =>
      mySlots.slice(0, 5).map((slot) => {
        const occupancy = getSlotOccupancy(slot, gameState.publicCards);
        const slotCard = occupancy.card;
        if (
          (occupancy.kind === 'ROLE' ||
            occupancy.kind === 'ASSIST' ||
            occupancy.kind === 'STANDALONE_EQUIPMENT') &&
          slotCard
        ) {
          const opts = getCardActivatedAbilityOptions(
            gameState,
            resolvedMyUserId,
            slotCard,
            'BATTLEFIELD'
          );
          return opts.length > 0 ? opts : EMPTY_ABILITY_OPTIONS;
        }
        return EMPTY_ABILITY_OPTIONS;
      }),
    [gameState, resolvedMyUserId, mySlots]
  );

  const handleOpenOpponentGraveyard = useCallback(() => {
    onOpenGraveyard(opponentGraveyardCards, '敌方墓地');
  }, [onOpenGraveyard, opponentGraveyardCards]);

  const handleOpenMyGraveyard = useCallback(() => {
    onOpenGraveyard(myGraveyardCards, '我方墓地');
  }, [onOpenGraveyard, myGraveyardCards]);
  const selectedHandCard = selectedHandCardId
    ? gameState.myHandCards?.find((c) => c.instanceId === selectedHandCardId)
    : undefined;
  const selectedHandDef = selectedHandCard
    ? findCardByNumberOrId(selectedHandCard.cardNumber || selectedHandCard.cardId)
    : null;
  const hasFriendlyRole = mySlots.some(
    (s) => getSlotOccupancy(s, gameState.publicCards).kind === 'ROLE'
  );
  const isSelectedStandaloneEquip = Boolean(
    selectedBattlefieldCardId &&
      mySlots.some((s) => s.standaloneEquipmentId === selectedBattlefieldCardId)
  );
  const selectedAttackerCard = useMemo(() => {
    if (!selectedBattlefieldCardId || !isMyTurn || gameState.phase !== 'MAIN_PHASE') {
      return undefined;
    }
    if (
      !mySlots.some((s) =>
        isSlotEffectiveRoleCard(s, gameState.publicCards, selectedBattlefieldCardId)
      )
    ) {
      return undefined;
    }
    const card = gameState.publicCards?.[selectedBattlefieldCardId];
    if (!card) return undefined;
    return getAttackerCapabilities(gameState, resolvedMyUserId, card).canAttack ? card : undefined;
  }, [selectedBattlefieldCardId, isMyTurn, gameState, mySlots, resolvedMyUserId]);

  const handAscensionPlan = useMemo(
    () => (selectedHandCard ? getAscensionPlan(gameState, resolvedMyUserId, selectedHandCard) : null),
    [gameState, resolvedMyUserId, selectedHandCard]
  );

  const selectedEquipCard = isSelectedStandaloneEquip && selectedBattlefieldCardId
    ? gameState.publicCards?.[selectedBattlefieldCardId]
    : undefined;

  const effectiveSlotIntent = useMemo<ActiveDragIntent | null>(() => {
    if (activeDragIntent) return activeDragIntent;
    if (selectedAttackerCard) {
      return { kind: 'ATTACKER', cardId: selectedAttackerCard.instanceId };
    }
    if (isSelectedStandaloneEquip && selectedBattlefieldCardId) {
      return { kind: 'EQUIP', cardId: selectedBattlefieldCardId };
    }
    if (selectedHandCard) {
      return {
        kind: 'HAND_CARD',
        cardId: selectedHandCard.instanceId,
        cardType: selectedHandDef?.cardType,
      };
    }
    return null;
  }, [
    activeDragIntent,
    selectedAttackerCard,
    isSelectedStandaloneEquip,
    selectedBattlefieldCardId,
    selectedHandCard,
    selectedHandDef?.cardType,
  ]);

  const frontline = useMemo(
    () =>
      resolveFrontlinePrompt(gameState, resolvedMyUserId, {
        targetingMode,
        selectedHandCard,
        selectedAttackerCard,
        selectedEquipCard,
        activeDragIntent,
        timing,
      }),
    [
      gameState,
      resolvedMyUserId,
      targetingMode,
      selectedHandCard,
      selectedAttackerCard,
      selectedEquipCard,
      activeDragIntent,
      timing,
    ]
  );

  const [isCenterDragOver, setIsCenterDragOver] = useState(false);

  const handleCenterDragOver = useCallback(
    (e: React.DragEvent) => {
      if (!onDropTacticsCenter || !frontline.canCenterDropTactics) return;
      if (!e.dataTransfer?.types?.includes('text/card-instance-id')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (!isCenterDragOver) setIsCenterDragOver(true);
    },
    [onDropTacticsCenter, frontline.canCenterDropTactics, isCenterDragOver]
  );

  const handleCenterDragLeave = useCallback(() => {
    setIsCenterDragOver(false);
  }, []);

  const handleCenterDrop = useCallback(
    (e: React.DragEvent) => {
      setIsCenterDragOver(false);
      if (!onDropTacticsCenter || !frontline.canCenterDropTactics) return;
      const cardId = e.dataTransfer?.getData('text/card-instance-id');
      if (!cardId) return;
      e.preventDefault();
      onDropTacticsCenter(cardId);
      onDragIntentChange?.(null);
    },
    [onDropTacticsCenter, frontline.canCenterDropTactics, onDragIntentChange]
  );

  const mirroredOpponentSlots = useMemo(
    () => [...opponentSlots.slice(0, 5)].reverse(),
    [opponentSlots]
  );

  return (
    <div className="relative w-full max-w-shell-wide h-full max-h-full mx-auto select-none rounded-panel border border-hairline-primary bg-surface-2/80 shadow-ceramic overflow-hidden ygo-battlefield-mat flex items-stretch gap-2 p-2 sm:p-2.5">
      {/* 顶/底阵营建筑指示细线 */}
      <div className="absolute inset-x-0 top-0 h-0.5 bg-vermilion/35 pointer-events-none z-20" />
      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-cobalt/40 pointer-events-none z-20" />

      {/* ================= 左翼：双方战术处理与浮空区 ================= */}
      <div className="relative z-10 w-24 sm:w-28 shrink-0 flex flex-col justify-between gap-2 min-h-0">
        <div className="flex-1 min-h-0 flex items-stretch">
          <ProcessingZoneView
            gameState={gameState}
            playerId={opponentUserId}
            isMyZone={false}
            compact={true}
            onCardClick={onInspectCard}
            onCardLongPress={onRoleLongPress}
            onCardHover={onRoleHover}
          />
        </div>
        <div className="flex-1 min-h-0 flex items-stretch">
          <ProcessingZoneView
            gameState={gameState}
            playerId={resolvedMyUserId}
            isMyZone={true}
            compact={true}
            onCardClick={onInspectCard}
            onCardLongPress={onRoleLongPress}
            onCardHover={onRoleHover}
          />
        </div>
      </div>

      {/* ================= 中央主战区：5×2 战场格与战术交战前线 ================= */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col justify-between gap-1.5 min-h-0">
        {/* 敌方战场 5 个对位卡位 (面对面 180° 镜像排列) */}
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2 flex-1 min-h-0 items-center">
          {mirroredOpponentSlots.map((slot) => {
            const occupancy = getSlotOccupancy(slot, gameState.publicCards);
            const slotCard = occupancy.card;
            const isLegalAttackTarget = Boolean(
              selectedAttackerCard &&
                occupancy.kind === 'ROLE' &&
                slotCard &&
                isLegalRoleAttackTarget(gameState, resolvedMyUserId, selectedAttackerCard, slotCard)
            );
            const slotDropHint = resolveSlotDropHint(
              gameState,
              resolvedMyUserId,
              slot.slotIndex,
              true,
              effectiveSlotIntent
            );

            const isAttacking =
              !!attackAnim &&
              occupancy.kind === 'ROLE' &&
              !!slotCard &&
              attackAnim.attackerCardId === slotCard.instanceId;
            const isHit =
              !!attackAnim &&
              occupancy.kind === 'ROLE' &&
              !!slotCard &&
              attackAnim.targetCardId === slotCard.instanceId &&
              attackAnim.isClashing;

            return (
              <div
                key={`opp-slot-${slot.slotIndex}`}
                className="h-full min-h-0 flex items-center justify-center"
              >
                <div className="h-full max-h-44 aspect-card max-w-full">
                  <BattlefieldSlotView
                    slotIndex={slot.slotIndex}
                    roleCard={slotCard}
                    slotCardKind={occupancy.kind}
                    isTransformed={occupancy.isTransformed}
                    isOpponent
                    isSelected={selectedBattlefieldCardId === slotCard?.instanceId}
                    isLegalAttackTarget={isLegalAttackTarget}
                    isAttacking={isAttacking}
                    attackDirection={isAttacking ? attackAnim?.direction : undefined}
                    isHit={isHit}
                    dropHint={slotDropHint}
                    onRoleClick={onRoleClick}
                    onRoleDoubleClick={onRoleDoubleClick}
                    onRoleContextMenu={onRoleContextMenu}
                    onRoleLongPress={onRoleLongPress}
                    onRoleHover={onRoleHover}
                    onOpenUnderneath={onOpenUnderneath}
                    onDropAttackTarget={onDropAttackTarget}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* 固定高度战术交战区中线 */}
        <div
          onDragOver={handleCenterDragOver}
          onDragLeave={handleCenterDragLeave}
          onDrop={handleCenterDrop}
          className={`shrink-0 min-h-9 px-3 py-1 rounded-panel border backdrop-blur-sm flex items-center justify-between gap-2 text-caption transition-colors duration-fast shadow-ceramic ${
            isCenterDragOver || frontline.canCenterDropTactics
              ? 'border-cobalt bg-cobalt-soft ring-1 ring-cobalt/40 shadow-float'
              : frontline.tone === 'crimson'
                ? 'border-vermilion-border bg-elevated/95'
                : frontline.tone === 'gold'
                  ? 'border-amber-border bg-elevated/95'
                  : 'border-hairline-primary bg-glass-board/95'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Swords
              className={`w-3.5 h-3.5 shrink-0 ${
                frontline.tone === 'crimson'
                  ? 'text-vermilion-ink'
                  : frontline.tone === 'gold'
                    ? 'text-amber-ink'
                    : 'text-cobalt-ink'
              }`}
            />
            <span className="font-semibold tracking-wider text-fg shrink-0">战术交战区</span>
            <span className="text-hairline-strong shrink-0">|</span>
            <span className="text-hud text-fg-secondary truncate" title={frontline.detail}>
              {frontline.headline}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
            {frontline.showCancelTargeting && onCancelTargeting && (
              <button
                type="button"
                onClick={onCancelTargeting}
                className="px-2 py-0.5 rounded-sm bg-surface-2 hover:bg-sunken border border-hairline-strong text-fg-secondary hover:text-fg text-hud flex items-center gap-1 cursor-pointer transition-colors"
              >
                <X className="w-3 h-3" />
                <span>取消目标</span>
              </button>
            )}

            {(timing.canDeclareBlock || timing.hasInstantPriority) && (
              <div className="flex items-center gap-1.5 flex-wrap justify-end">
                {timing.canDeclareBlock && (
                  <span className="px-2 py-0.5 rounded-full bg-vermilion-soft text-vermilion-ink border border-vermilion-border text-hud font-medium hidden sm:flex items-center gap-1">
                    <Shield className="w-3 h-3" />
                    <span>选择阻挡角色</span>
                  </span>
                )}
                {timing.hasInstantPriority &&
                  onUseInstant &&
                  usableNonTacticsInstants.map((inst) => (
                    <button
                      key={inst.card.instanceId}
                      type="button"
                      onClick={() => onUseInstant(inst.card.instanceId)}
                      className="px-2.5 py-0.5 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud font-sans flex items-center gap-1 active:scale-95 transition-all duration-fast cursor-pointer shadow-ceramic"
                      title={`从${inst.sourceLabel}发动非战术【瞬时】(${inst.costLabel})`}
                    >
                      <Zap className="w-3 h-3 fill-current" />
                      <span>
                        {inst.sourceLabel}·{inst.name}
                      </span>
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={onPassTiming}
                  className="px-2.5 py-0.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud font-sans active:scale-95 transition-all duration-fast cursor-pointer shadow-ceramic"
                  title="快捷键: Space"
                >
                  {timing.passLabel} [Space]
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 己方战场 5 个绝对卡位 */}
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2 flex-1 min-h-0 items-center">
          {mySlots.slice(0, 5).map((slot, index) => {
            const occupancy = getSlotOccupancy(slot, gameState.publicCards);
            const slotCard = occupancy.card;
            const isEmptySlot = isBattlefieldSlotEmpty(slot);

            const isAscensionTargetSlot = Boolean(
              handAscensionPlan &&
                slotCard &&
                handAscensionPlan.targets.some(
                  (t) => t.zone === 'BATTLEFIELD' && t.card.instanceId === slotCard.instanceId
                )
            );

            const isPlayTargetable = Boolean(
              selectedHandCardId &&
                (isAscensionTargetSlot ||
                  (selectedHandDef?.cardType === CardType.ASSIST
                    ? canPlayAssistOnSlot(slot, gameState.publicCards)
                    : selectedHandDef?.cardType === CardType.EQUIPMENT
                      ? isEmptySlot || occupancy.kind === 'ROLE'
                      : isEmptySlot))
            );
            const isEquipTargetable = isSelectedStandaloneEquip && occupancy.kind === 'ROLE';

            const activateOptions = mySlotActivateOptions[index] || EMPTY_ABILITY_OPTIONS;
            const hasAbility = activateOptions.length > 0;
            const canActivateAbility = activateOptions.some((o) => !o.disabled);
            const canEquipStandalone =
              isMyTurn &&
              gameState.phase === 'MAIN_PHASE' &&
              !gameState.currentCombat &&
              occupancy.kind === 'STANDALONE_EQUIPMENT' &&
              hasFriendlyRole;
            const canPerformAssist =
              occupancy.kind === 'ROLE' && canRolePerformAssist(gameState, resolvedMyUserId, slotCard);

            const attackerCaps =
              occupancy.kind === 'ROLE' && slotCard
                ? getAttackerCapabilities(gameState, resolvedMyUserId, slotCard)
                : undefined;
            const canAttack = Boolean(attackerCaps?.canAttack);
            const canAttackPlayer = Boolean(attackerCaps?.canAttackPlayer);
            const canBlock = Boolean(
              occupancy.kind === 'ROLE' &&
                slotCard &&
                canRoleBlockAttacker(gameState, resolvedMyUserId, slotCard)
            );
            const isLegalPlay = Boolean(
              canAttack || canBlock || canActivateAbility || canEquipStandalone || canPerformAssist
            );

            const slotDropHint = resolveSlotDropHint(
              gameState,
              resolvedMyUserId,
              slot.slotIndex,
              false,
              effectiveSlotIntent
            );

            const isAttacking =
              !!attackAnim &&
              occupancy.kind === 'ROLE' &&
              !!slotCard &&
              attackAnim.attackerCardId === slotCard.instanceId;
            const isHit =
              !!attackAnim &&
              occupancy.kind === 'ROLE' &&
              !!slotCard &&
              attackAnim.targetCardId === slotCard.instanceId &&
              attackAnim.isClashing;

            return (
              <div
                key={`my-slot-${slot.slotIndex}`}
                className="h-full min-h-0 flex items-center justify-center"
              >
                <div className="h-full max-h-44 aspect-card max-w-full">
                  <BattlefieldSlotView
                    slotIndex={slot.slotIndex}
                    roleCard={slotCard}
                    slotCardKind={occupancy.kind}
                    isTransformed={occupancy.isTransformed}
                    isSelected={selectedBattlefieldCardId === slotCard?.instanceId}
                    isLegalPlay={isLegalPlay}
                    isPlayTargetable={isPlayTargetable}
                    isEquipTargetable={isEquipTargetable}
                    canActivateAbility={canActivateAbility}
                    activateOptions={activateOptions}
                    canAttack={canAttack}
                    canAttackPlayer={canAttackPlayer}
                    canBlock={canBlock}
                    canEquipStandalone={canEquipStandalone}
                    canPerformAssist={canPerformAssist}
                    hasAbility={hasAbility}
                    isAttacking={isAttacking}
                    attackDirection={isAttacking ? attackAnim?.direction : undefined}
                    isHit={isHit}
                    dropHint={slotDropHint}
                    onDragIntentChange={onDragIntentChange}
                    onSlotClick={onSlotClick}
                    onRoleClick={onRoleClick}
                    onRoleDoubleClick={onRoleDoubleClick}
                    onRoleContextMenu={onRoleContextMenu}
                    onRoleLongPress={onRoleLongPress}
                    onRoleHover={onRoleHover}
                    onActivateAbility={onActivateAbility}
                    onOpenUnderneath={onOpenUnderneath}
                    onAttackClick={onAttackClick}
                    onBlockClick={onBlockClick}
                    onEquipStartClick={onEquipStartClick}
                    onPerformAssistClick={onPerformAssistClick}
                    onDropCard={onDropCardToSlot}
                    onDropEquipToRole={onDropEquipToRole}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ================= 右翼：双方牌库与墓地栈道 ================= */}
      <div className="relative z-10 w-20 xl:w-24 shrink-0 flex flex-col justify-between gap-1 min-h-0">
        <div className="flex flex-col gap-1">
          <GraveyardZoneView
            cards={opponentGraveyardCards}
            label="敌方墓地"
            isOpponent={true}
            onClick={handleOpenOpponentGraveyard}
            onCardHover={onRoleHover}
          />
          <DeckZoneView
            cardCount={gameState.opponentDeckCount}
            label="敌方牌组"
            isMyDeck={false}
          />
        </div>

        <div className="flex flex-col gap-1">
          <DeckZoneView
            cardCount={gameState.myDeckCount}
            label="我方牌组"
            isMyDeck={true}
          />
          <GraveyardZoneView
            cards={myGraveyardCards}
            label="我方墓地"
            isOpponent={false}
            onClick={handleOpenMyGraveyard}
            onCardHover={onRoleHover}
          />
        </div>
      </div>

      {/* ================= 攻击碰撞闪光与刀光特效图层 (单次爆发) ================= */}
      {attackAnim?.isClashing && (
        <div
          className="absolute z-50 pointer-events-none clash-flash-effect flex items-center justify-center"
          style={{
            left: attackAnim.clashX ? `${attackAnim.clashX}%` : '50%',
            top: attackAnim.clashY ? `${attackAnim.clashY}%` : '50%',
          }}
        >
          <div className="relative flex items-center justify-center">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-gradient-to-r from-vermilion via-amber to-elevated opacity-85 shadow-float" />
            <div className="absolute w-32 h-32 border border-elevated rotate-45" />
            <div className="absolute w-44 h-0.5 bg-elevated transform rotate-45 ring-1 ring-vermilion/60 shadow-float" />
            <div className="absolute w-44 h-0.5 bg-elevated transform -rotate-45 ring-1 ring-vermilion/60 shadow-float" />
          </div>
        </div>
      )}
    </div>
  );
});

BattlefieldArenaView.displayName = 'BattlefieldArenaView';
