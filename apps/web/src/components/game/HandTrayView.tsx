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
  isBattlefieldSlotEmpty,
  isHandCardLegalToPlay,
  type ActivatedAbilityOption,
  type AscensionPlan,
} from '@/lib/battle-actions';
import { sfx } from '@/lib/audio';

interface TouchDragInfo {
  cardId: string;
  x: number;
  y: number;
  isDragging: boolean;
}

interface HandCardItemProps {
  card: CardInstance;
  index: number;
  isSelected: boolean;
  isLegalPlay: boolean;
  onSelect: (card: CardInstance) => void;
  onDoubleClick: (card: CardInstance) => void;
  onContextMenu: (e: React.MouseEvent, card: CardInstance) => void;
  onHoverChange: (card: CardInstance | null) => void;
  onLongPress: (card: CardInstance) => void;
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
  index,
  isSelected,
  isLegalPlay,
  onSelect,
  onDoubleClick,
  onContextMenu,
  onHoverChange,
  onLongPress,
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

  return (
    <div
      className="relative group transition-transform duration-fast ease-enter hover:-translate-y-2.5 hover:scale-105 hover:z-30 card-interactive select-none flex-shrink-0"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={onTouchCancel}
    >
      {/* 数字键序号提示角标 */}
      <div className="absolute -top-2 left-1.5 z-20 px-1 py-px bg-ink-950 border border-line text-hud font-num text-fg-muted group-hover:text-teal-400 group-hover:border-teal-400/60 transition-colors">
        {index + 1}
      </div>

      <CardView
        card={card}
        isSelected={isSelected}
        isLegalPlay={isLegalPlay}
        isDraggable={isLegalPlay}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onLongPress={handleLongPress}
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
}) => {
  // 移动端手牌触控拖拽状态与 rAF 节流缓存完全收口在托盘组件内部，避免拖拽期间触发父组件重渲染
  const [touchDragInfo, setTouchDragInfo] = useState<TouchDragInfo | null>(null);
  const touchDragInfoRef = useRef<TouchDragInfo | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const pendingTouchRef = useRef<{ cardId: string; x: number; y: number } | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const mySlotsRef = useRef(mySlots);
  mySlotsRef.current = mySlots;
  const onDropCardToSlotRef = useRef(onDropCardToSlot);
  onDropCardToSlotRef.current = onDropCardToSlot;

  const resetTouchDrag = useCallback(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingTouchRef.current = null;
    touchStartPosRef.current = null;
    touchDragInfoRef.current = null;
    setTouchDragInfo(null);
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

    if (isAlreadyDragging || (dy < -18 && Math.abs(dy) > Math.abs(dx))) {
      if (e.cancelable) e.preventDefault();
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
          const slotEl = elem?.closest('[data-slot-index]');
          if (slotEl) {
            const sIndex = Number(slotEl.getAttribute('data-slot-index'));
            onDropCardToSlotRef.current(sIndex, cardId);
          } else {
            const arenaEl = elem?.closest('.ygo-battlefield-mat');
            if (arenaEl) {
              const emptySlot = mySlotsRef.current.find(isBattlefieldSlotEmpty);
              if (emptySlot !== undefined) {
                onDropCardToSlotRef.current(emptySlot.slotIndex, cardId);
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

  const draggedCard = useMemo(
    () =>
      touchDragInfo?.isDragging
        ? myHandCards.find((c) => c.instanceId === touchDragInfo.cardId)
        : undefined,
    [myHandCards, touchDragInfo]
  );

  return (
    <>
      {/* 手牌快捷操作提示与行动栏 */}
      {selectedHandCard && (
        <div className="flex items-center justify-between px-3 py-1 bg-ink-900 border border-teal-400/50 text-caption">
          <div className="flex items-center gap-2 min-w-0">
            <Info className="w-3.5 h-3.5 text-teal-400 shrink-0" />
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
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {selectedHandCardDef?.cardType === CardType.TACTICS && (
              <button
                type="button"
                onClick={() => onPlayTactics(selectedHandCard.instanceId)}
                className="pgr-sweep px-2.5 py-0.5 clip-corner-sm bg-teal-400 hover:bg-teal-400/90 text-ink-950 font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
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
                onClick={() => onPlayEquipment(selectedHandCard.instanceId)}
                className="px-2.5 py-0.5 clip-corner-sm bg-gold-300 hover:bg-gold-300/90 text-ink-950 font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Shield className="w-3 h-3" />
                <span>使用装备卡</span>
              </button>
            )}

            {selectedHandCardDef?.cardType === CardType.ASSIST && (
              <button
                type="button"
                onClick={() => onPlayAssist(selectedHandCard.instanceId)}
                className="px-2.5 py-0.5 clip-corner-sm bg-teal-400 hover:bg-teal-400/90 text-ink-950 font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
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
                className="px-2.5 py-0.5 clip-corner-sm bg-gold-300 hover:bg-gold-300/90 text-ink-950 font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed max-w-[200px]"
              >
                <Zap className="w-3 h-3 fill-current shrink-0" />
                <span className="truncate">{opt.label}</span>
              </button>
            ))}

            {usableInstantCardIds.has(selectedHandCard.instanceId) && (
              <button
                type="button"
                onClick={() => onUseInstant(selectedHandCard.instanceId)}
                className="pgr-sweep px-2.5 py-0.5 clip-corner-sm bg-gold-300 hover:bg-gold-300/90 text-ink-950 font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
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
                className="pgr-sweep px-2.5 py-0.5 clip-corner-sm bg-gold-300 hover:bg-gold-300/90 text-ink-950 font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
              >
                <ArrowUpRight className="w-3 h-3" />
                <span>升变出场</span>
              </button>
            )}

            {gameState.phase === 'DRAW_CHARGE_PHASE' && isMyTurn && (
              <button
                type="button"
                onClick={() => onChargeCostFromHand()}
                className="px-2.5 py-0.5 clip-corner-sm bg-gold-300 hover:bg-gold-300/90 text-ink-950 font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Layers className="w-3 h-3" />
                <span>充为明费</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClearSelectedHandCard}
              className="px-2 py-0.5 bg-ink-850 hover:bg-ink-700 border border-line text-fg-muted hover:text-fg text-hud cursor-pointer transition-colors"
            >
              取消 [Esc]
            </button>
          </div>
        </div>
      )}

      {/* 己方手牌行 */}
      <div className="flex flex-col gap-0.5">
        <div className="flex justify-between items-center text-hud text-fg-muted px-3">
          <span>我方手牌 · 1~7 选择 / 右键菜单 / 双击或拖拽出牌</span>
          <span className="font-num tabular-nums">手牌 {myHandCards.length} / 7</span>
        </div>

        <div className="flex gap-2.5 overflow-x-auto py-1 px-3 bg-ink-900/75 border border-line min-h-[120px] max-h-[128px] items-center touch-pan-x">
          {myHandCards.map((card, idx) => {
            const isSelected = selectedHandCardId === card.instanceId;
            const isLegalHandPlay = isHandCardLegalToPlay(
              gameState,
              resolvedMyUserId,
              card,
              usableInstantCardIds,
              zoneAbilityMap
            );
            return (
              <HandCardItem
                key={card.instanceId}
                card={card}
                index={idx}
                isSelected={isSelected}
                isLegalPlay={isLegalHandPlay}
                onSelect={onSelectHandCard}
                onDoubleClick={onDoubleClickHandCard}
                onContextMenu={onContextMenuCard}
                onHoverChange={onHoverCard}
                onLongPress={onLongPressCard}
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
            className="fixed pointer-events-none z-50 -translate-x-1/2 -translate-y-1/2 opacity-95 scale-110 shadow-glow-teal"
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
