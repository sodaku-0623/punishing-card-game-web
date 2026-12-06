'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BattlefieldSlot,
  CardInstance,
  CardType,
  PublicGameState,
} from '@zhanshuang/shared';
import { ArrowUpRight, Cpu, Info, Layers, Shield, Zap } from 'lucide-react';
import { CardView } from './CardView';
import { findCardByNumberOrId, formatCardType } from '@/lib/cards-data';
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
      className={`relative group transition-transform duration-fast ease-enter hover:-translate-y-2.5 hover:scale-105 hover:z-30 card-interactive select-none flex-shrink-0 ${
        isSelected ? '-translate-y-2 z-20' : ''
      }`}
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
        className={`absolute top-1 left-1 z-20 min-w-5 h-5 px-1 rounded-sm border flex items-center justify-center text-hud font-num tabular-nums font-bold leading-none shadow-ceramic pointer-events-none transition-colors ${
          effectiveCost < baseCost
            ? 'bg-cobalt text-fg-on-accent border-cobalt-border'
            : effectiveCost > baseCost
              ? 'bg-vermilion text-fg-on-accent border-vermilion-border'
              : 'bg-elevated/95 text-amber-ink border-amber-border'
        }`}
      >
        {effectiveCost}
      </div>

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
        size="sm"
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
  onDropCardToCostZoneRef.current = onDropCardToCostZone;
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
      if (e.cancelable) e.preventDefault();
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
          if (costZoneEl && onDropCardToCostZoneRef.current) {
            onDropCardToCostZoneRef.current(cardId);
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

  return (
    <>
      {/* 零布局抖动固定高度手牌快捷操作栏 */}
      <div
        className={`flex items-center justify-between px-3 py-1 min-h-8 rounded-panel border text-caption transition-colors shadow-ceramic ${
          selectedHandCard
            ? 'bg-elevated border-cobalt-border'
            : 'bg-surface/90 border-hairline-primary text-fg-muted'
        }`}
      >
        {selectedHandCard ? (
          <>
            <div className="flex items-center gap-2 min-w-0">
              <Info className="w-3.5 h-3.5 text-cobalt-ink shrink-0" />
              <span className="text-fg-secondary text-hud truncate">
                选中：<strong className="text-fg">【{selectedHandCardDef?.name || selectedHandCard.cardNumber}】</strong>
                {selectedHandCardDef && selectedCostInfo && (() => {
                  const costText =
                    selectedCostInfo.effectiveCost < selectedCostInfo.baseCost
                      ? `${selectedCostInfo.effectiveCost} (原${selectedCostInfo.baseCost})`
                      : `${selectedCostInfo.effectiveCost}`;
                  const optHint =
                    selectedCostInfo.hasOptionalDiscount && selectedCostInfo.optionalDiscountLabel
                      ? ` · ${selectedCostInfo.optionalDiscountLabel}`
                      : '';
                  return ` (${formatCardType(selectedHandCardDef.cardType, selectedHandCardDef.isInstant)} · 费用 ${costText}${optHint})`;
                })()}
              </span>
              {selectedPlayability &&
                !selectedPlayability.isAnyPlayable &&
                selectedPlayability.normalReason && (
                <span className="hidden sm:inline px-1.5 py-px rounded-full bg-surface-2 border border-hairline-primary text-hud text-fg-muted shrink-0">
                  {selectedPlayability.normalReason}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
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
                  className="px-2.5 py-0.5 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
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
                  className="px-2.5 py-0.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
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
                  className="px-2.5 py-0.5 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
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
                  className="px-2.5 py-0.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed max-w-48"
                >
                  <Zap className="w-3 h-3 fill-current shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              ))}

              {usableInstantCardIds.has(selectedHandCard.instanceId) && (
                <button
                  type="button"
                  onClick={() => onUseInstant(selectedHandCard.instanceId)}
                  className="px-2.5 py-0.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic"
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
                  className="px-2.5 py-0.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic"
                >
                  <ArrowUpRight className="w-3 h-3" />
                  <span>升变出场</span>
                </button>
              )}

              {gameState.phase === 'DRAW_CHARGE_PHASE' && isMyTurn && (
                <button
                  type="button"
                  onClick={() => onChargeCostFromHand(selectedHandCard.instanceId)}
                  className="px-2.5 py-0.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic"
                >
                  <Layers className="w-3 h-3" />
                  <span>充为明费</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClearSelectedHandCard}
                className="px-2 py-0.5 rounded-sm bg-surface-2 hover:bg-sunken border border-hairline-primary text-fg-muted hover:text-fg text-hud cursor-pointer transition-colors"
              >
                取消 [Esc]
              </button>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between w-full text-hud text-fg-muted">
            <span className="truncate">
              {gameState.phase === 'DRAW_CHARGE_PHASE' && isMyTurn
                ? '抽牌填充阶段：点击手牌充能为明费，或拖拽至左侧费用区'
                : timingStatus.hasInstantPriority
                  ? '瞬时窗口开启：高亮手牌可用作【瞬时】响应，非瞬时卡牌已暂暗'
                  : isMyTurn && gameState.phase === 'MAIN_PHASE'
                    ? '我方主要阶段：点击或拖放手牌至对应区域完成部署 / 战术发动'
                    : '手牌待命 · 点击或拖拽出牌 / 右键菜单 / 悬停检视规则'}
            </span>
          </div>
        )}
      </div>

      {/* 己方手牌行 */}
      <div className="flex flex-col gap-0.5">
        <div className="flex justify-between items-center text-hud text-fg-muted px-3">
          <span>我方手牌 · 点击选牌 / 右键菜单 / 双击或拖拽出牌</span>
          <span className="font-num tabular-nums">手牌 {myHandCards.length} / 7</span>
        </div>

        <div className="flex gap-2.5 overflow-x-auto py-1 px-3 rounded-panel bg-surface-2/85 border border-hairline-primary shadow-inset-well min-h-30 max-h-32 items-center touch-pan-x">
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

        {/* 移动端手牌触控拖拽光标跟随预览 */}
        {touchDragInfo?.isDragging && (
          <div
            className="fixed pointer-events-none z-50 -translate-x-1/2 -translate-y-1/2 opacity-95 scale-110 shadow-float"
            style={{ left: touchDragInfo.x, top: touchDragInfo.y }}
          >
            <CardView card={draggedCard} size="sm" />
          </div>
        )}
      </div>
    </>
  );
});

HandTrayView.displayName = 'HandTrayView';
