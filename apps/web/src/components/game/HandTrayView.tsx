'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BattlefieldSlot,
  CardInstance,
  CardType,
  PublicGameState,
} from '@zhanshuang/shared';
import { ArrowUpRight, Check, Cpu, Hand, Layers, ScanEye, Shield, Zap } from 'lucide-react';
import '@/styles/game-cards.css';
import { CardView } from './CardView';
import { findCardByNumberOrId } from '@/lib/cards-data';
import {
  getCardEffectiveCostInfo,
  getHandCardPlayabilityDetail,
  isBattlefieldSlotEmpty,
  isHandCardLegalToPlay,
  type ActivatedAbilityOption,
  type AscensionPlan,
} from '@/lib/battle-actions';
import type { ActiveDragIntent } from '@/lib/action-prompt';
import { getTimingStatus } from '@/lib/timing';
import { sfx } from '@/lib/audio';

interface TouchDragInfo {
  cardId: string;
  x: number;
  y: number;
  isDragging: boolean;
}

interface HandCardItemProps {
  card: CardInstance;
  effectiveCost: number;
  baseCost: number;
  isSelected: boolean;
  isLegalPlay: boolean;
  isDimmed: boolean;
  onSelect: (card: CardInstance) => void;
  onDoubleClick: (card: CardInstance) => void;
  onContextMenu: (e: React.MouseEvent, card: CardInstance) => void;
  onHoverChange: (card: CardInstance | null) => void;
  onLongPress: (card: CardInstance) => void;
  onDragStartIntent: (card: CardInstance) => void;
  onDragEndIntent: () => void;
  onTouchStart: (e: React.TouchEvent, cardId: string) => void;
  onTouchMove: (e: React.TouchEvent, cardId: string) => void;
  onTouchEnd: (e: React.TouchEvent, cardId: string) => void;
  onTouchCancel: () => void;
}

/**
 * 单张手牌包装项：以 React.memo 隔离列表与拖拽状态刷新，
 * 并通过稳定回调避免内联箭头函数击穿 CardView 的 memo 缓存。
 */
const HandCardItem: React.FC<HandCardItemProps> = React.memo(({
  card,
  effectiveCost,
  baseCost,
  isSelected,
  isLegalPlay,
  isDimmed,
  onSelect,
  onDoubleClick,
  onContextMenu,
  onHoverChange,
  onLongPress,
  onDragStartIntent,
  onDragEndIntent,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
}) => {
  const handleClick = useCallback(() => {
    onSelect(card);
  }, [card, onSelect]);

  const handleDoubleClick = useCallback(() => {
    onDoubleClick(card);
  }, [card, onDoubleClick]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      onContextMenu(e, card);
    },
    [card, onContextMenu]
  );

  const handleMouseEnter = useCallback(() => {
    onHoverChange(card);
  }, [card, onHoverChange]);

  const handleMouseLeave = useCallback(() => {
    onHoverChange(null);
  }, [onHoverChange]);

  const handleLongPress = useCallback(() => {
    onLongPress(card);
  }, [card, onLongPress]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      onTouchStart(e, card.instanceId);
    },
    [card.instanceId, onTouchStart]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      onTouchMove(e, card.instanceId);
    },
    [card.instanceId, onTouchMove]
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      onTouchEnd(e, card.instanceId);
    },
    [card.instanceId, onTouchEnd]
  );

  const handleCardDragStart = useCallback(() => {
    onDragStartIntent(card);
  }, [card, onDragStartIntent]);

  return (
    <div
      className="orbit-hand-item relative shrink-0 select-none"
      data-selected={isSelected}
      data-legal={isLegalPlay}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={onTouchCancel}
    >
      {/* 左上角费用角标 */}
      <div
        data-hand-cost-badge="true"
        title={
          effectiveCost !== baseCost
            ? `当前费用 ${effectiveCost} (原费 ${baseCost})`
            : `费用 ${effectiveCost}`
        }
        className={`orbit-fee absolute z-20 rounded-full border-2 flex items-center justify-center text-caption font-num tabular-nums font-bold leading-none shadow-card-physical pointer-events-none ${
          effectiveCost < baseCost
            ? 'bg-cobalt text-fg-on-accent border-cobalt-border'
            : effectiveCost > baseCost
              ? 'bg-vermilion text-fg-on-accent border-vermilion-border'
              : 'bg-elevated text-fg border-cobalt-border'
        }`}
      >
        {effectiveCost}
      </div>

      {isSelected && (
        <span className="absolute bottom-1 right-1 z-20 p-0.5 bg-cobalt text-fg-on-accent rounded-full pointer-events-none">
          <Check className="w-3.5 h-3.5" />
        </span>
      )}
      <CardView
        card={card}
        isSelected={isSelected}
        isLegalPlay={isLegalPlay}
        isDraggable={isLegalPlay}
        isUnavailable={isDimmed}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onLongPress={handleLongPress}
        onDragStart={handleCardDragStart}
        onDragEnd={onDragEndIntent}
        size="full"
      />
    </div>
  );
});

HandCardItem.displayName = 'HandCardItem';

export interface HandTrayViewProps {
  gameState: PublicGameState;
  resolvedMyUserId: string;
  isMyTurn: boolean;
  myHandCards: CardInstance[];
  mySlots: BattlefieldSlot[];
  selectedHandCardId: string | null;
  usableInstantCardIds: Set<string>;
  zoneAbilityMap: Record<string, ActivatedAbilityOption[]>;
  selectedHandAscensionPlan: AscensionPlan | null;
  selectedHandActivateOptions: ActivatedAbilityOption[];
  onSelectHandCard: (card: CardInstance) => void;
  onClearSelectedHandCard: () => void;
  onDoubleClickHandCard: (card: CardInstance) => void;
  onContextMenuCard: (e: React.MouseEvent, card: CardInstance) => void;
  onHoverCard: (card: CardInstance | null) => void;
  onLongPressCard: (card: CardInstance) => void;
  onDropCardToSlot: (slotIndex: number, cardInstanceId: string) => void;
  onPlayTactics: (cardInstanceId: string) => void;
  onPlayEquipment: (cardInstanceId: string) => void;
  onPlayAssist: (cardInstanceId: string) => void;
  onActivateAbility: (cardId: string, abilityIndex?: number) => void;
  onUseInstant: (cardInstanceId: string) => void;
  onOpenAscensionModal: (card: CardInstance) => void;
  onChargeCostFromHand: (cardId?: string) => void;
  onDragIntentChange?: (intent: ActiveDragIntent | null) => void;
  onDropCardToCostZone?: (cardInstanceId: string) => void;
  onDropCardToArena?: (cardInstanceId: string) => void;
}

export const HandTrayView: React.FC<HandTrayViewProps> = React.memo(({
  gameState,
  resolvedMyUserId,
  isMyTurn,
  myHandCards,
  mySlots,
  selectedHandCardId,
  usableInstantCardIds,
  zoneAbilityMap,
  selectedHandAscensionPlan,
  selectedHandActivateOptions,
  onSelectHandCard,
  onClearSelectedHandCard,
  onDoubleClickHandCard,
  onContextMenuCard,
  onHoverCard,
  onLongPressCard,
  onDropCardToSlot,
  onPlayTactics,
  onPlayEquipment,
  onPlayAssist,
  onActivateAbility,
  onUseInstant,
  onOpenAscensionModal,
  onChargeCostFromHand,
  onDragIntentChange,
  onDropCardToCostZone,
  onDropCardToArena,
}) => {
  // 移动端手牌触控拖拽状态与 rAF 节流缓存完全收口在托盘组件内部，避免拖拽期间触发父组件重渲染
  const [touchDragInfo, setTouchDragInfo] = useState<TouchDragInfo | null>(null);
  const touchDragInfoRef = useRef<TouchDragInfo | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const pendingTouchRef = useRef<{ cardId: string; x: number; y: number } | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const mySlotsRef = useRef(mySlots);
  mySlotsRef.current = mySlots;
  const myHandCardsRef = useRef(myHandCards);
  myHandCardsRef.current = myHandCards;
  const onDropCardToSlotRef = useRef(onDropCardToSlot);
  onDropCardToSlotRef.current = onDropCardToSlot;
  const onDropCardToCostZoneRef = useRef(onDropCardToCostZone);
  onDropCardToCostZoneRef.current =
    isMyTurn && gameState.phase === 'DRAW_CHARGE_PHASE' ? onDropCardToCostZone : undefined;
  const onDropCardToArenaRef = useRef(onDropCardToArena);
  onDropCardToArenaRef.current = onDropCardToArena;
  const onDragIntentChangeRef = useRef(onDragIntentChange);
  onDragIntentChangeRef.current = onDragIntentChange;

  const resetTouchDrag = useCallback(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingTouchRef.current = null;
    touchStartPosRef.current = null;
    touchDragInfoRef.current = null;
    setTouchDragInfo(null);
    onDragIntentChangeRef.current?.(null);
  }, []);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  const handleCardTouchStart = useCallback((e: React.TouchEvent, _cardId: string) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartPosRef.current = { x: t.clientX, y: t.clientY };
  }, []);

  const handleCardTouchMove = useCallback((e: React.TouchEvent, cardId: string) => {
    if (!touchStartPosRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    const dy = t.clientY - touchStartPosRef.current.y;
    const dx = t.clientX - touchStartPosRef.current.x;
    const isAlreadyDragging = Boolean(
      touchDragInfoRef.current?.isDragging || pendingTouchRef.current
    );

    if (isAlreadyDragging || (dy < -12 && Math.abs(dy) > Math.abs(dx))) {
      // 交给 touch-action: pan-x 区分水平滚动和向上出牌，避免触发被动监听警告。
      if (!isAlreadyDragging) {
        const card = myHandCardsRef.current.find((c) => c.instanceId === cardId);
        const def = card ? findCardByNumberOrId(card.cardNumber || card.cardId) : undefined;
        onDragIntentChangeRef.current?.({
          kind: 'HAND_CARD',
          cardId,
          cardType: def?.cardType,
        });
      }
      pendingTouchRef.current = {
        cardId,
        x: t.clientX,
        y: t.clientY,
      };
      if (rafIdRef.current === null && typeof requestAnimationFrame === 'function') {
        rafIdRef.current = requestAnimationFrame(() => {
          rafIdRef.current = null;
          const pending = pendingTouchRef.current;
          if (!pending) return;
          const next: TouchDragInfo = {
            cardId: pending.cardId,
            x: pending.x,
            y: pending.y,
            isDragging: true,
          };
          touchDragInfoRef.current = next;
          setTouchDragInfo(next);
        });
      }
    }
  }, []);

  const handleCardTouchEnd = useCallback(
    (e: React.TouchEvent, cardId: string) => {
      const wasDragging = Boolean(
        touchDragInfoRef.current?.isDragging || pendingTouchRef.current
      );
      if (wasDragging) {
        const t = e.changedTouches[0];
        if (t && typeof document !== 'undefined') {
          const elem = document.elementFromPoint(t.clientX, t.clientY);
          const costZoneEl = elem?.closest('[data-cost-dropzone="true"]');
          const slotEl = elem?.closest('[data-slot-index]');
          if (costZoneEl) {
            onDropCardToCostZoneRef.current?.(cardId);
          } else if (slotEl) {
            const sIndex = Number(slotEl.getAttribute('data-slot-index'));
            onDropCardToSlotRef.current(sIndex, cardId);
          } else {
            const arenaEl = elem?.closest('.ygo-battlefield-mat');
            if (arenaEl) {
              const card = myHandCardsRef.current.find((c) => c.instanceId === cardId);
              const def = card ? findCardByNumberOrId(card.cardNumber || card.cardId) : undefined;
              if (def?.cardType === CardType.TACTICS && onDropCardToArenaRef.current) {
                onDropCardToArenaRef.current(cardId);
              } else {
                const emptySlot = mySlotsRef.current.find(isBattlefieldSlotEmpty);
                if (emptySlot !== undefined) {
                  onDropCardToSlotRef.current(emptySlot.slotIndex, cardId);
                }
              }
            }
          }
        }
      }
      resetTouchDrag();
    },
    [resetTouchDrag]
  );

  const selectedHandCard = useMemo(
    () =>
      selectedHandCardId
        ? myHandCards.find((c) => c.instanceId === selectedHandCardId)
        : undefined,
    [myHandCards, selectedHandCardId]
  );

  const selectedHandCardDef = useMemo(
    () =>
      selectedHandCard
        ? findCardByNumberOrId(selectedHandCard.cardNumber || selectedHandCard.cardId)
        : null,
    [selectedHandCard]
  );

  const selectedCostInfo = useMemo(
    () =>
      selectedHandCard && selectedHandCardDef
        ? getCardEffectiveCostInfo(gameState, resolvedMyUserId, selectedHandCard)
        : null,
    [gameState, resolvedMyUserId, selectedHandCard, selectedHandCardDef]
  );

  const selectedPlayability = useMemo(
    () =>
      selectedHandCard
        ? getHandCardPlayabilityDetail(
            gameState,
            resolvedMyUserId,
            selectedHandCard,
            usableInstantCardIds,
            zoneAbilityMap
          )
        : null,
    [gameState, resolvedMyUserId, selectedHandCard, usableInstantCardIds, zoneAbilityMap]
  );

  const timingStatus = useMemo(
    () => getTimingStatus(gameState, resolvedMyUserId),
    [gameState, resolvedMyUserId]
  );

  const handleDragStartIntent = useCallback(
    (card: CardInstance) => {
      const def = findCardByNumberOrId(card.cardNumber || card.cardId);
      onDragIntentChange?.({
        kind: 'HAND_CARD',
        cardId: card.instanceId,
        cardType: def?.cardType,
      });
    },
    [onDragIntentChange]
  );

  const handleDragEndIntent = useCallback(() => {
    onDragIntentChange?.(null);
  }, [onDragIntentChange]);

  const draggedCard = useMemo(
    () =>
      touchDragInfo?.isDragging
        ? myHandCards.find((c) => c.instanceId === touchDragInfo.cardId)
        : undefined,
    [myHandCards, touchDragInfo]
  );

  const charging = gameState.phase === 'DRAW_CHARGE_PHASE' && isMyTurn;
  const instant = timingStatus.hasInstantPriority;
  const help = charging
    ? '选中一张手牌充为明费，也可拖入费用区'
    : instant
      ? '可用的瞬时牌已点亮'
      : isMyTurn && gameState.phase === 'MAIN_PHASE'
        ? '点选查看行动，拖至战场出牌'
        : '点击检视手牌，长按查看大图';

  return (
    <>
      <section aria-label="我的手牌" className="orbit-hand rounded-panel border border-hairline-primary">
        <div className="orbit-hand-tools flex items-center gap-2 px-2 text-caption">
          <span className="inline-flex items-center gap-1 text-fg font-semibold shrink-0">
            <Hand className="w-3.5 h-3.5 text-cobalt-ink" />
            <span className="font-num tabular-nums">手牌 {myHandCards.length} / 7</span>
          </span>
          {selectedHandCard ? (
            <>
              <div className="orbit-hand-actions flex items-center gap-1.5 overflow-x-auto min-w-0 flex-1">
                <button
                  type="button"
                  className="flex items-center gap-1 px-2 rounded-full bg-cobalt-soft text-cobalt-ink font-semibold"
                  onClick={() => onLongPressCard(selectedHandCard)}
                  title="查看卡牌详情"
                >
                  <ScanEye className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-36">{selectedHandCardDef?.name || selectedHandCard.cardNumber}</span>
                  {selectedCostInfo && (
                    <span className="font-num text-hud">
                      费用 {selectedCostInfo.effectiveCost}
                      {selectedCostInfo.effectiveCost !== selectedCostInfo.baseCost && (
                        <s className="ml-1 text-fg-muted">{selectedCostInfo.baseCost}</s>
                      )}
                    </span>
                  )}
                </button>
                {charging && (
                  <button
                    type="button"
                    onClick={() => onChargeCostFromHand(selectedHandCard.instanceId)}
                    className="px-3 rounded-full bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-caption flex items-center gap-1"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>充为明费</span>
                  </button>
                )}
                {selectedHandCardDef?.cardType === CardType.ROLE && selectedPlayability?.canPlayNormal && (
                  <button
                    type="button"
                    className="px-3 rounded-full bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-caption"
                    title="自动放入第一个可用卡位，也可手动拖入指定位置"
                    onClick={() => onDoubleClickHandCard(selectedHandCard)}
                  >
                    自动选位出场
                  </button>
                )}
                {selectedHandCardDef?.cardType === CardType.TACTICS && (
                <button
                  type="button"
                  disabled={
                    selectedPlayability
                      ? !(selectedPlayability.canPlayNormal || selectedPlayability.canUseInstant)
                      : false
                  }
                  onClick={() => onPlayTactics(selectedHandCard.instanceId)}
                  title={
                    selectedPlayability &&
                    !(selectedPlayability.canPlayNormal || selectedPlayability.canUseInstant)
                      ? selectedPlayability.normalReason || '当前不可使用'
                      : '发动战术卡'
                  }
                  className="px-2.5 py-0.5 rounded-full bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Zap className="w-3 h-3 fill-current" />
                  <span>
                    {selectedHandCardDef.signalOrb || selectedHandCard.cardNumber?.startsWith('ORB-')
                      ? '放置信号球'
                      : '发动战术卡'}
                  </span>
                </button>
              )}

              {selectedHandCardDef?.cardType === CardType.EQUIPMENT && (
                <button
                  type="button"
                  disabled={selectedPlayability ? !selectedPlayability.canPlayNormal : false}
                  onClick={() => onPlayEquipment(selectedHandCard.instanceId)}
                  title={
                    selectedPlayability && !selectedPlayability.canPlayNormal
                      ? selectedPlayability.normalReason || '当前不可使用'
                      : '使用装备卡'
                  }
                  className="px-2.5 py-0.5 rounded-full bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Shield className="w-3 h-3" />
                  <span>使用装备卡</span>
                </button>
              )}

              {selectedHandCardDef?.cardType === CardType.ASSIST && (
                <button
                  type="button"
                  disabled={selectedPlayability ? !selectedPlayability.canPlayNormal : false}
                  onClick={() => onPlayAssist(selectedHandCard.instanceId)}
                  title={
                    selectedPlayability && !selectedPlayability.canPlayNormal
                      ? selectedPlayability.normalReason || '当前不可部署'
                      : '部署辅助机'
                  }
                  className="px-2.5 py-0.5 rounded-full bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Cpu className="w-3 h-3" />
                  <span>部署辅助机</span>
                </button>
              )}

              {selectedHandActivateOptions.map((opt) => (
                <button
                  key={`hand-act-${opt.abilityIndex}`}
                  type="button"
                  disabled={opt.disabled}
                  onClick={() => onActivateAbility(selectedHandCard.instanceId, opt.abilityIndex)}
                  title={opt.disabled ? opt.reason : opt.label}
                  className="px-2.5 py-0.5 rounded-full bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed max-w-48"
                >
                  <Zap className="w-3 h-3 fill-current shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              ))}

              {usableInstantCardIds.has(selectedHandCard.instanceId) && (
                <button
                  type="button"
                  onClick={() => onUseInstant(selectedHandCard.instanceId)}
                  className="px-2.5 py-0.5 rounded-full bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic"
                >
                  <Zap className="w-3 h-3 fill-current" />
                  <span>发动非战术【瞬时】</span>
                </button>
              )}

              {selectedHandAscensionPlan && (
                <button
                  type="button"
                  onClick={() => {
                    sfx.playClick();
                    onOpenAscensionModal(selectedHandCard);
                  }}
                  className="px-2.5 py-0.5 rounded-full bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic"
                >
                  <ArrowUpRight className="w-3 h-3" />
                  <span>升变出场</span>
                </button>
              )}

              {!charging && selectedPlayability && !selectedPlayability.isAnyPlayable && selectedPlayability.normalReason && (
                <span className="text-hud text-fg-secondary" role="status">{selectedPlayability.normalReason}</span>
              )}
              {selectedCostInfo?.hasOptionalDiscount && selectedCostInfo.optionalDiscountLabel && (
                <span className="text-hud text-emerald-ink">{selectedCostInfo.optionalDiscountLabel}</span>
              )}
              </div>
              <button
                type="button"
                className="shrink-0 px-2 py-1 rounded-full text-hud text-fg-secondary hover:bg-sunken"
                onClick={onClearSelectedHandCard}
              >
                取消 [Esc]
              </button>
            </>
          ) : (
            <>
              <span className="text-fg-secondary truncate" role="status">{help}</span>
              <span className="hidden xl:inline ml-auto text-hud text-fg-muted shrink-0">右键菜单 · 双击出牌</span>
            </>
          )}
        </div>

        <div
          className="orbit-hand-track flex items-center overflow-x-auto touch-pan-x"
          style={{ '--hand-count': Math.max(1, myHandCards.length) } as React.CSSProperties}
        >
          {myHandCards.length === 0 && (
            <span className="mx-auto text-caption text-fg-muted">暂无手牌</span>
          )}
          {myHandCards.map((card) => {
            const isSelected = selectedHandCardId === card.instanceId;
            const costInfo = getCardEffectiveCostInfo(gameState, resolvedMyUserId, card);
            const isLegalHandPlay = isHandCardLegalToPlay(
              gameState,
              resolvedMyUserId,
              card,
              usableInstantCardIds,
              zoneAbilityMap
            );
            const isInstantDimmed = timingStatus.hasInstantPriority && !isLegalHandPlay;
            return (
              <HandCardItem
                key={card.instanceId}
                card={card}
                effectiveCost={costInfo.effectiveCost}
                baseCost={costInfo.baseCost}
                isSelected={isSelected}
                isLegalPlay={isLegalHandPlay}
                isDimmed={isInstantDimmed}
                onSelect={onSelectHandCard}
                onDoubleClick={onDoubleClickHandCard}
                onContextMenu={onContextMenuCard}
                onHoverChange={onHoverCard}
                onLongPress={onLongPressCard}
                onDragStartIntent={handleDragStartIntent}
                onDragEndIntent={handleDragEndIntent}
                onTouchStart={handleCardTouchStart}
                onTouchMove={handleCardTouchMove}
                onTouchEnd={handleCardTouchEnd}
                onTouchCancel={resetTouchDrag}
              />
            );
          })}
        </div>

      </section>

      {/* 移动端拖拽光标与手牌滚动容器分离，防止裁切。 */}
        {touchDragInfo?.isDragging && (
          <div
            className="fixed pointer-events-none z-50 -translate-x-1/2 -translate-y-1/2 opacity-95 scale-110 shadow-float"
            style={{ left: touchDragInfo.x, top: touchDragInfo.y }}
          >
            <CardView card={draggedCard} size="sm" />
          </div>
        )}
    </>
  );
});

HandTrayView.displayName = 'HandTrayView';
