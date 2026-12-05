'use client';

import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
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
import { Swords, Clock, Shield, Zap } from 'lucide-react';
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

  const wrapperRef = useRef<HTMLDivElement>(null);
  const [arenaStyle, setArenaStyle] = useState<React.CSSProperties>({
    aspectRatio: '2560 / 1440',
    maxWidth: '100%',
    maxHeight: '100%',
    width: 'auto',
    height: '100%',
  });

  useEffect(() => {
    const parent = wrapperRef.current?.parentElement;
    if (!parent) return;

    const updateDimensions = () => {
      const { clientWidth, clientHeight } = parent;
      if (clientWidth <= 0 || clientHeight <= 0) return;

      const targetRatio = 2560 / 1440;
      const currentRatio = clientWidth / clientHeight;

      let w: number;
      let h: number;

      if (currentRatio > targetRatio) {
        h = clientHeight;
        w = Math.floor(h * targetRatio);
      } else {
        w = clientWidth;
        h = Math.floor(w / targetRatio);
      }

      setArenaStyle({
        width: `${w}px`,
        height: `${h}px`,
        maxWidth: '100%',
        maxHeight: '100%',
        aspectRatio: '2560 / 1440',
      });
    };

    updateDimensions();
    const observer = new ResizeObserver(updateDimensions);
    observer.observe(parent);
    window.addEventListener('resize', updateDimensions);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateDimensions);
    };
  }, []);

  return (
    <div
      ref={wrapperRef}
      className="relative mx-auto select-none border border-line-strong overflow-hidden ygo-battlefield-mat flex-shrink-0"
      style={arenaStyle}
    >
      {/* 顶/底阵营边线与微暗边缘过渡 */}
      <div className="absolute inset-x-0 top-0 h-px bg-crimson-500/40 pointer-events-none z-20" />
      <div className="absolute inset-x-0 bottom-0 h-px bg-teal-400/40 pointer-events-none z-20" />
      <div className="absolute inset-0 bg-gradient-to-b from-ink-950/35 via-transparent to-ink-950/40 pointer-events-none" />

      {/* ================= 敌方战场 5 个绝对卡位 ================= */}
      {opponentSlots.slice(0, 5).map((slot, index) => {
        const pos = OPPONENT_SLOT_POSITIONS[index] || OPPONENT_SLOT_POSITIONS[0];
        const occupancy = getSlotOccupancy(slot, gameState.publicCards);
        const slotCard = occupancy.card;
        const isLegalAttackTarget = Boolean(
          selectedAttackerCard &&
            occupancy.kind === 'ROLE' &&
            slotCard &&
            isLegalRoleAttackTarget(gameState, resolvedMyUserId, selectedAttackerCard, slotCard)
        );

        const isAttacking =
          !!attackAnim && occupancy.kind === 'ROLE' && !!slotCard && attackAnim.attackerCardId === slotCard.instanceId;
        const isHit =
          !!attackAnim &&
          occupancy.kind === 'ROLE' &&
          !!slotCard &&
          attackAnim.targetCardId === slotCard.instanceId &&
          attackAnim.isClashing;

        return (
          <div
            key={`opp-slot-${slot.slotIndex}`}
            className="absolute z-10"
            style={{
              left: pos.left,
              top: '11.11%',
              width: pos.width,
              height: '33.33%',
            }}
          >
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
              onRoleClick={onRoleClick}
              onRoleDoubleClick={onRoleDoubleClick}
              onRoleContextMenu={onRoleContextMenu}
              onRoleLongPress={onRoleLongPress}
              onRoleHover={onRoleHover}
              onOpenUnderneath={onOpenUnderneath}
              onDropAttackTarget={onDropAttackTarget}
            />
          </div>
        );
      })}

      {/* ================= 战术交战中线与对决状态指示 (MIDFIELD) ================= */}
      <div
        className="absolute z-20 flex items-center justify-between px-3"
        style={{
          left: '14.0%',
          right: '17.0%',
          top: '46.5%',
          height: '7.0%',
        }}
      >
        <div
          className={`w-full flex items-center justify-center gap-2 border-y bg-ink-950/80 backdrop-blur-sm py-1 text-caption font-sans text-fg-secondary transition-colors duration-fast ${
            gameState.currentCombat || timing.hasInstantPriority ? 'border-crimson-500/60' : 'border-line'
          }`}
        >
          <div className="h-px bg-line flex-1" />
          <div className="flex items-center gap-2 flex-wrap justify-center">
            <Swords className={`w-3.5 h-3.5 ${gameState.currentCombat ? 'text-crimson-400' : 'text-teal-400'}`} />
            <span className="font-semibold tracking-wider text-fg">
              战术交战区
            </span>
            <span className="font-display text-hud tracking-widest text-fg-muted uppercase hidden sm:inline">
              5V5 TACTICAL GRID
            </span>

            {gameState.currentCombat && (
              <span className="ml-1 px-2 py-0.5 bg-crimson-500/20 text-crimson-400 border border-crimson-500/60 font-semibold text-hud">
                交战中 · 目标：{gameState.currentCombat.targetType === 'PLAYER' ? '对方玩家' : '角色卡'}
              </span>
            )}

            {timing.waitingHint &&
              (gameState.phase === 'COMBAT_FREE_TIMING' ||
                gameState.phase === 'END_PHASE' ||
                Boolean(gameState.timingWindow)) && (
              <span className="px-2 py-0.5 bg-gold-300/15 text-gold-300 border border-gold-300/40 text-hud font-medium flex items-center gap-1">
                <Clock className="w-3 h-3 text-gold-300" />
                <span>{timing.waitingHint}</span>
              </span>
            )}

            {(timing.canDeclareBlock || timing.hasInstantPriority) && (
              <div className="flex items-center gap-1.5 ml-1 flex-wrap justify-center">
                <span className="px-2 py-0.5 bg-crimson-500/20 text-fg border border-crimson-500/60 text-hud font-medium flex items-center gap-1">
                  <Shield className="w-3 h-3 text-gold-300" />
                  <span>
                    {timing.canDeclareBlock
                      ? '请选择角色【阻挡】，或：'
                      : gameState.timingWindow?.kind === 'END_PHASE' || gameState.phase === 'END_PHASE'
                      ? '结束阶段【瞬时】窗口：'
                      : '自由时点可使用【瞬时】/【协战】：'}
                  </span>
                </span>
                {timing.hasInstantPriority &&
                  onUseInstant &&
                  usableNonTacticsInstants.map((inst) => (
                    <button
                      key={inst.card.instanceId}
                      type="button"
                      onClick={() => onUseInstant(inst.card.instanceId)}
                      className="px-2 py-0.5 clip-corner-sm bg-teal-400 hover:bg-teal-400/90 text-ink-950 font-semibold text-hud font-sans flex items-center gap-1 active:scale-95 transition-all duration-fast cursor-pointer"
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
                  className="px-2.5 py-0.5 clip-corner-sm bg-gold-300 hover:bg-gold-300/90 text-ink-950 font-semibold text-hud font-sans active:scale-95 transition-all duration-fast cursor-pointer"
                  title="快捷键: Space"
                >
                  {timing.passLabel} [Space]
                </button>
              </div>
            )}
          </div>
          <div className="h-px bg-line flex-1" />
        </div>
      </div>

      {/* ================= 己方战场 5 个绝对卡位 ================= */}
      {mySlots.slice(0, 5).map((slot, index) => {
        const pos = MY_SLOT_POSITIONS[index] || MY_SLOT_POSITIONS[0];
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

        const isAttacking =
          !!attackAnim && occupancy.kind === 'ROLE' && !!slotCard && attackAnim.attackerCardId === slotCard.instanceId;
        const isHit =
          !!attackAnim &&
          occupancy.kind === 'ROLE' &&
          !!slotCard &&
          attackAnim.targetCardId === slotCard.instanceId &&
          attackAnim.isClashing;

        return (
          <div
            key={`my-slot-${slot.slotIndex}`}
            className="absolute z-10"
            style={{
              left: pos.left,
              top: '54.86%',
              width: pos.width,
              height: '33.33%',
            }}
          >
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
        );
      })}

      {/* ================= 左翼：官方战术处理区 ================= */}
      <div
        className="absolute z-10 flex flex-col items-center justify-center"
        style={{
          left: '2.34%',
          top: '38.88%',
          width: '10.15%',
          height: '22.22%',
        }}
      >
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

      {/* ================= 敌方牌库与墓地 (右侧上方) ================= */}
      <div
        className="absolute z-10 flex flex-col items-center justify-center gap-1"
        style={{
          left: '85.15%',
          top: '11.11%',
          width: '10.94%',
          height: '15.97%',
        }}
      >
        <GraveyardZoneView
          cards={opponentGraveyardCards}
          label="敌方墓地"
          isOpponent={true}
          onClick={handleOpenOpponentGraveyard}
          onCardHover={onRoleHover}
        />
      </div>

      <div
        className="absolute z-10 flex flex-col items-center justify-center gap-1"
        style={{
          left: '85.15%',
          top: '28.47%',
          width: '10.94%',
          height: '15.97%',
        }}
      >
        <DeckZoneView
          cardCount={gameState.opponentDeckCount}
          label="敌方牌组"
          isMyDeck={false}
        />
      </div>

      {/* ================= 我方牌库与墓地 (右侧下方) ================= */}
      <div
        className="absolute z-10 flex flex-col items-center justify-center gap-1"
        style={{
          left: '85.15%',
          top: '54.86%',
          width: '10.94%',
          height: '15.97%',
        }}
      >
        <DeckZoneView
          cardCount={gameState.myDeckCount}
          label="我方牌组"
          isMyDeck={true}
        />
      </div>

      <div
        className="absolute z-10 flex flex-col items-center justify-center gap-1"
        style={{
          left: '85.15%',
          top: '72.22%',
          width: '10.94%',
          height: '15.97%',
        }}
      >
        <GraveyardZoneView
          cards={myGraveyardCards}
          label="我方墓地"
          isOpponent={false}
          onClick={handleOpenMyGraveyard}
          onCardHover={onRoleHover}
        />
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
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-gradient-to-r from-crimson-500 via-gold-300 to-fg opacity-90 blur-[2px] shadow-glow-crimson" />
            <div className="absolute w-32 h-32 border border-fg/80 rotate-45" />
            <div className="absolute w-44 h-0.5 bg-fg transform rotate-45 ring-1 ring-fg/60 shadow-overlay" />
            <div className="absolute w-44 h-0.5 bg-fg transform -rotate-45 ring-1 ring-fg/60 shadow-overlay" />
          </div>
        </div>
      )}
    </div>
  );
});

BattlefieldArenaView.displayName = 'BattlefieldArenaView';
