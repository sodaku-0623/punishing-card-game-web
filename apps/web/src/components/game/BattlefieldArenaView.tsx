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
import { BattlePiles } from './BattlePiles';
import { Swords, Zap, X } from 'lucide-react';
import { findCardByNumberOrId } from '@/lib/cards-data';
import {
  getSlotOccupancy,
  isSlotEffectiveRoleCard,
  canRolePerformAssist,
  getCardActivatedAbilityOptions,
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

  const hasInstants = timing.hasInstantPriority && onUseInstant && usableNonTacticsInstants.length > 0;
  const canCommitTactics = selectedHandCard && selectedHandDef?.cardType === CardType.TACTICS &&
    (timing.canActMainPhase || (timing.hasInstantPriority && selectedHandDef.isInstant));
  const headline = gameState.opponentPendingChoice ? '等待对手完成选择'
    : gameState.phase === 'MULLIGAN_PHASE' ? '开局调度中'
    : timing.canDeclareBlock ? '选择一名角色阻挡，或放弃阻挡'
    : timing.windowTitle || frontline.headline;

  return (
    <div className="orbit-field ygo-battlefield-mat relative w-full h-full min-h-0 rounded-panel border border-hairline-primary select-none">
      {/* 背景以两条偏心轨道标记主战场中心，不参与点击和拖放。 */}
      <svg aria-hidden="true" className="orbit-field-arc absolute inset-0 w-full h-full pointer-events-none"
        viewBox="0 0 960 460" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor">
        <circle cx="480" cy="230" r="212" />
        <circle cx="480" cy="230" r="195" strokeDasharray="1 10" strokeWidth="4" />
        <ellipse cx="480" cy="230" rx="550" ry="135" transform="rotate(-19 480 230)" />
        <ellipse cx="480" cy="230" rx="589" ry="155" transform="rotate(-19 480 230)" strokeDasharray="3 9" />
        <path d="M480 0v460M0 230h960" strokeDasharray="3 9" />
      </svg>
      <div className="orbit-zone-column orbit-process">
        <div className="orbit-process-lane">
          <ProcessingZoneView
            gameState={gameState}
            playerId={opponentUserId}
            isMyZone={false}
            compact
            onCardClick={onInspectCard}
            onCardLongPress={onRoleLongPress}
            onCardHover={onRoleHover}
          />
        </div>
        <div className="orbit-process-lane">
          <ProcessingZoneView
            gameState={gameState}
            playerId={resolvedMyUserId}
            isMyZone={true}
            compact
            onCardClick={onInspectCard}
            onCardLongPress={onRoleLongPress}
            onCardHover={onRoleHover}
          />
        </div>
      </div>
      <div className="orbit-lanes relative min-w-0 min-h-0 grid">
        <div className="orbit-lane" aria-label="对手战场">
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
                <div className="orbit-slot-box">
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

        {/* 中线只显示与当前决策相关的操作，多个瞬时可横向浏览。 */}
        <div
          onDragOver={handleCenterDragOver}
          onDragLeave={handleCenterDragLeave}
          onDrop={handleCenterDrop}
          aria-label={timing.windowTitle || '战术交战区'}
          role="region"
          className={`orbit-frontline relative flex items-center justify-center text-caption gap-2 rounded-panel border min-w-0 transition-colors ${isCenterDragOver || frontline.canCenterDropTactics
            ? 'border-cobalt bg-cobalt-soft ring-2 ring-cobalt/40'
            : timing.hasInstantPriority || timing.canDeclareBlock || frontline.tone === 'crimson'
              ? 'border-vermilion-border bg-vermilion-soft'
              : frontline.tone === 'gold'
                ? 'border-amber-border bg-amber-soft'
                : 'border-hairline-primary bg-surface/90'
          }`}
        >
          <Swords className={`w-4 h-4 shrink-0 ${frontline.tone === 'crimson' ? 'text-vermilion-ink' : 'text-cobalt-ink'}`} aria-hidden="true" />
          <span className="text-fg-secondary truncate" role="status" title={frontline.detail || headline}>
            {headline}
          </span>
          {frontline.showCancelTargeting && onCancelTargeting && (
            <button type="button" onClick={onCancelTargeting}
              className="orbit-lane-action bg-surface border-hairline-primary text-fg-secondary">
              <X className="w-3 h-3" />取消目标
            </button>
          )}
          {canCommitTactics && onDropTacticsCenter && (
            <button type="button" onClick={() => onDropTacticsCenter(selectedHandCard.instanceId)}
              className="orbit-lane-action bg-cobalt border-cobalt text-fg-on-accent">
              <Zap className="w-3 h-3" />发动战术
            </button>
          )}
          {hasInstants && (
            <div className="orbit-instants flex items-center min-w-0 gap-1.5 overflow-x-auto">
              {usableNonTacticsInstants.map((inst) => (
                <button key={inst.card.instanceId} type="button"
                  onClick={() => onUseInstant(inst.card.instanceId)}
                  className="orbit-lane-action bg-cobalt border-cobalt text-fg-on-accent"
                  title={`从${inst.sourceLabel}发动【瞬时】(${inst.costLabel})`}>
                  <Zap className="w-3 h-3" />
                  {inst.sourceLabel}·{inst.name} ({inst.costLabel})
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="orbit-lane" aria-label="我方战场">
          {mySlots.slice(0, 5).map((slot, index) => {
            const occupancy = getSlotOccupancy(slot, gameState.publicCards);
            const slotCard = occupancy.card;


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
                <div className="orbit-slot-box">
                  <BattlefieldSlotView
                    slotIndex={slot.slotIndex}
                    roleCard={slotCard}
                    slotCardKind={occupancy.kind}
                    isTransformed={occupancy.isTransformed}
                    isSelected={selectedBattlefieldCardId === slotCard?.instanceId}
                    isLegalPlay={isLegalPlay}
                    isPlayTargetable={['PLAY_ROLE', 'ASSIST', 'REPLACE_ASSIST', 'ASCEND', 'EQUIP'].includes(slotDropHint.kind)}
                    isEquipTargetable={slotDropHint.kind === 'EQUIP'}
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

      <div className="orbit-zone-column orbit-piles">
        <BattlePiles opponent count={gameState.opponentDeckCount} graveyard={opponentGraveyardCards}
          onOpen={handleOpenOpponentGraveyard} onHover={onRoleHover} />
        <BattlePiles count={gameState.myDeckCount} graveyard={myGraveyardCards}
          onOpen={handleOpenMyGraveyard} onHover={onRoleHover} />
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
