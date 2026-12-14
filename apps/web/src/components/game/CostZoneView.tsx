'use client';

import React from 'react';
import { CardInstance } from '@zhanshuang/shared';
import { findCardByNumberOrId } from '@/lib/cards-data';
import '@/styles/game-cards.css';
import { Moon, Coins, Eye, Maximize2, Plus } from 'lucide-react';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';

interface CostZoneViewProps {
  cards: CardInstance[];
  availableCount: number;
  totalCount: number;
  hiddenCount: number;
  isOpponent?: boolean;
  compact?: boolean;
  stacked?: boolean;
  manualCostSelection?: boolean;
  selectedCostCardIds?: string[];
  isChargeDropTarget?: boolean;
  onToggleManualCostSelection?: () => void;
  onToggleSelectCostCard?: (cardId: string) => void;
  onDropCardToCostZone?: (cardInstanceId: string) => void;
  onOpenModal?: () => void;
  onCardClick?: (card: CardInstance) => void;
  onCardLongPress?: (card: CardInstance) => void;
  onHoverCard?: (card: CardInstance | null, point?: { x: number; y: number }) => void;
}

export const CostZoneView: React.FC<CostZoneViewProps> = React.memo(({
  cards,
  availableCount,
  totalCount,
  hiddenCount,
  isOpponent = false,
  compact = false,
  stacked = false,
  manualCostSelection = false,
  selectedCostCardIds = [],
  isChargeDropTarget = false,
  onToggleManualCostSelection,
  onToggleSelectCostCard,
  onDropCardToCostZone,
  onOpenModal,
  onCardClick,
  onCardLongPress,
  onHoverCard,
}) => {
  // 暗费可直接支付，availableCount 仅含竖直明费。两者分列，防止将暗费误算为不可用。
  const crystals = (
    <span className="orbit-cost-crystals" aria-hidden="true">
      {Array.from({ length: totalCount }, (_, index) => (
        <i
          key={index}
          className={
            index < availableCount
              ? 'bg-emerald'
              : index >= totalCount - hiddenCount
                ? 'bg-airborne/40 border border-airborne'
                : 'bg-sunken border border-hairline-strong'
          }
        />
      ))}
    </span>
  );
  const countLabel = `可用明费 ${availableCount}，暗费 ${hiddenCount}，共 ${totalCount} 张`;
  const dropProps = {
    'data-cost-dropzone': !isOpponent ? 'true' : undefined,
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (isOpponent || !isChargeDropTarget || !onDropCardToCostZone) return;
      if (!e.dataTransfer.types.includes('text/card-instance-id')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      if (isOpponent || !isChargeDropTarget || !onDropCardToCostZone) return;
      const cardId = e.dataTransfer.getData('text/card-instance-id');
      if (!cardId) return;
      e.preventDefault();
      onDropCardToCostZone(cardId);
    },
  };
  const surface = isChargeDropTarget
    ? 'border-emerald ring-2 ring-emerald/40'
    : 'border-hairline-primary';
  const open = () => {
    onHoverCard?.(null);
    onOpenModal?.();
  };

  if (stacked) {
    const isRestedInStack = (c: CardInstance) => c.isFaceUp && !c.isReady;
    // 分别计算最靠右的横置牌与竖直牌，确保混排时每一层都留有悬停入口。
    const rested = cards.map(isRestedInStack);
    const lastRested = rested.lastIndexOf(true);
    const stackStyle = {
      '--rested-index': Math.max(0, lastRested),
      '--rested-ratio': lastRested < 0 ? 0 : 1,
      '--upright-index': Math.max(0, rested.lastIndexOf(false)),
    } as React.CSSProperties;
    return (
      <div
        {...dropProps}
        className={`orbit-cost-pile flex flex-col rounded-panel border flex-1 select-none w-full h-full ${surface}`}
      >
        <button
          type="button"
          onClick={open}
          aria-label={`展开检视费用区，${countLabel}`}
          title={countLabel}
          className="flex flex-wrap items-center gap-1.5 px-2.5 pt-1.5 pb-1 text-caption text-fg hover:text-cobalt-ink"
        >
          <Coins className="w-3.5 h-3.5 text-cobalt-ink" />
          <span className="font-semibold">{isOpponent ? '对方费用区' : '费用区'}</span>
          {!isOpponent && manualCostSelection && (
            <span className="orbit-cost-manual font-semibold text-hud text-cobalt-ink">
              手选{selectedCostCardIds.length || ''}
            </span>
          )}
          <span className="ml-auto font-num font-bold text-emerald-ink">{availableCount}/{totalCount}</span>
          {hiddenCount > 0 && (
            <span className="inline-flex gap-0.5 items-center text-airborne font-num font-semibold">
              <Moon className="w-3 h-3" />{hiddenCount}
            </span>
          )}
          <Maximize2 className="w-3 h-3 text-fg-muted" />
        </button>
        {totalCount > 0 && (
          <div className="px-2.5 pb-1 flex items-center gap-2 justify-between text-hud text-fg-muted">
            {crystals}
            <span className="shrink-0">可支付 {availableCount + hiddenCount}</span>
          </div>
        )}
        <div className="orbit-cost-stage">
          {cards.length === 0 ? (
            <button
              onClick={open}
              type="button"
              className="absolute inset-0 flex flex-col items-center justify-center gap-1 border border-dashed border-cobalt-border rounded-panel text-fg-muted hover:text-cobalt-ink text-hud"
            >
              <Plus className="w-4 h-4 text-cobalt-ink" />
              {isChargeDropTarget ? '松手充为明费' : '抽牌填充时可放入手牌'}
            </button>
          ) : (
            <div className="orbit-cost-stack" style={stackStyle}>
              {cards.map((c, idx) => {
                const isTop = idx === cards.length - 1;
                const isHidden = !c.isFaceUp;
                const isRested = isRestedInStack(c);
                const def = isOpponent && isHidden ? null : findCardByNumberOrId(c.cardNumber || c.cardId);
                const isPreselected = !isOpponent && selectedCostCardIds.includes(c.instanceId);
                const displayName =
                  isHidden && isOpponent
                    ? '暗费'
                    : def?.name || (c.cardNumber && c.cardNumber !== 'HIDDEN_COST' ? c.cardNumber : '暗费');

                return (
                  <button
                    key={c.instanceId}
                    type="button"
                    data-cost-stack-card="true"
                    data-cost-stack-index={idx}
                    data-cost-stack-top={isTop ? 'true' : undefined}
                    data-cost-rested={isRested ? 'true' : undefined}
                    aria-label={
                      isTop
                        ? `最上方费用牌 ${displayName}，点击展开费用区`
                        : `费用牌 #${idx + 1} ${isHidden ? '暗费 ' : ''}${displayName}`
                    }
                    style={{ '--i': idx, zIndex: idx + 1 } as React.CSSProperties}
                    onMouseEnter={(e) => onHoverCard?.(c, { x: e.clientX, y: e.clientY })}
                    onMouseLeave={() => onHoverCard?.(null)}
                    onClick={() => {
                      onHoverCard?.(null);
                      if (!isTop) {
                        onCardClick?.(c);
                      }
                      onOpenModal?.();
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onCardLongPress?.(c);
                    }}
                    className={`${
                      isRested ? 'cost-stack-card-rested' : 'cost-stack-card-upright'
                    } rounded-card overflow-hidden border shadow-card-physical transition-transform duration-fast cursor-pointer ${
                      isPreselected
                        ? 'ring-2 ring-cobalt border-cobalt'
                        : isHidden
                          ? 'border-airborne/70 bg-sunken'
                          : isRested
                            ? 'border-hairline-strong bg-surface-2 saturate-75'
                            : 'border-emerald-border bg-surface'
                    }`}
                  >
                    <div className={isRested ? 'cost-stack-rested-inner' : 'w-full h-full'}>
                      {isHidden ? (
                        <div className="orbit-card-back relative w-full h-full flex flex-col items-center justify-center p-0.5">
                          <Moon className="w-4 h-4 text-airborne" />
                          <span className="text-micro font-sans font-semibold text-airborne mt-0.5">
                            暗
                          </span>
                        </div>
                      ) : (
                        <div className="relative w-full h-full flex flex-col items-center justify-center bg-surface-2 p-1 text-micro font-sans text-center">
                          <span className="font-num text-cobalt-ink font-semibold leading-none truncate max-w-full">
                            {c.cardNumber}
                          </span>
                          <span className="text-fg font-medium leading-tight mt-0.5 line-clamp-2">
                            {def?.name || c.cardNumber}
                          </span>
                          {def?.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={getCardThumbnailUrl(def.imageUrl, def.cardNumber)}
                              onError={(e) => handleThumbnailError(e, def.imageUrl)}
                              alt={def.name}
                              className="absolute inset-0 w-full h-full object-cover"
                            />
                          )}
                        </div>
                      )}
                    </div>

                  </button>
                );
              })}
            </div>

          )}
          {isChargeDropTarget && cards.length > 0 && (
            <div className="absolute inset-0 z-20 rounded-panel bg-emerald-soft/95 text-emerald-ink flex items-center justify-center text-caption font-semibold pointer-events-none">
              松手充为明费
            </div>
          )}
        </div>
      </div>
    );
  }

  if (compact) {
    return (
      <button
        type="button"
        {...dropProps}
        onClick={open}
        className={`orbit-cost-compact flex gap-1.5 items-center justify-between rounded-panel border px-2 py-1.5 bg-surface hover:bg-cobalt-soft w-full text-caption select-none ${surface}`}
        title={countLabel}
        aria-label={`${isOpponent ? '对方' : '我方'}费用区，${countLabel}，点击展开`}
      >
        <span className="font-semibold inline-flex items-center gap-1 shrink-0">
          <Coins className="w-3.5 h-3.5 text-cobalt-ink" />
          {isChargeDropTarget ? '充为明费' : isOpponent ? '对方费用' : '费用'}
        </span>
        {!isOpponent && manualCostSelection && (
          <span className="orbit-cost-manual text-hud text-cobalt-ink">手选</span>
        )}
        {crystals}
        <span className="text-emerald-ink font-num font-semibold">{availableCount}/{totalCount}</span>
        {hiddenCount > 0 && (
          <span className="text-airborne font-num inline-flex items-center">
            <Moon className="w-3 h-3" />{hiddenCount}
          </span>
        )}
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2 p-3 rounded-panel border border-hairline-primary bg-surface/95 shadow-ceramic select-none w-full">
      {/* 头部摘要统计 */}
      <div className="flex justify-between items-center text-caption">
        <span className="flex items-center gap-1.5 text-fg font-semibold tracking-wide">
          <Coins className="w-3.5 h-3.5 text-amber-ink" />
          <span>{isOpponent ? '对方费用区' : '费用区 (3.6)'}</span>

        </span>
        <div className="flex items-center gap-2">
          {!isOpponent && onToggleManualCostSelection && (
            <button
              type="button"
              aria-pressed={manualCostSelection}
              onClick={onToggleManualCostSelection}
              className={`px-2 py-0.5 rounded-sm border text-hud cursor-pointer transition-colors duration-fast ${
                manualCostSelection
                  ? 'bg-amber-soft border-amber-border text-amber-ink font-semibold'
                  : 'bg-surface-2 border-hairline-primary text-fg-secondary hover:border-hairline-strong'
              }`}
              title="开启后支付费用时可手动点选明费或暗费"
            >
              手选费用支付
            </button>
          )}
          {onOpenModal && (
            <button
              type="button"
              onClick={onOpenModal}
              className="px-2 py-0.5 rounded-sm bg-cobalt-soft hover:bg-cobalt hover:text-fg-on-accent text-cobalt-ink border border-cobalt-border text-hud flex items-center gap-1 cursor-pointer transition-colors duration-fast"
              title="检视费用区卡牌完整清单"
            >
              <Eye className="w-3 h-3" />
              <span>检视全部</span>
            </button>
          )}
          <span className="text-cobalt-ink font-bold font-num tabular-nums">
            明费可用 {availableCount} / {totalCount - hiddenCount}
          </span>
          {hiddenCount > 0 && (
            <span className="text-fg-secondary font-semibold font-num tabular-nums flex items-center gap-0.5 text-hud">
              <Moon className="w-3 h-3" /> 暗费 {hiddenCount}
            </span>
          )}
        </div>
      </div>

      {/* 费用卡牌阵列 */}
      <div className="flex items-center gap-2 overflow-x-auto py-1 min-h-16 px-1">
        {cards.length === 0 ? (
          <span className="text-caption text-fg-muted">
            费用区为空 (抽牌填充阶段可充能明费)
          </span>
        ) : (
          cards.map((c) => {
            const isHidden = !c.isFaceUp;
            const def = isHidden ? null : findCardByNumberOrId(c.cardNumber || c.cardId);
            const isPayable = isHidden || c.isReady;
            const isPreselected = !isOpponent && selectedCostCardIds.includes(c.instanceId);

            return (
              <div
                key={c.instanceId}
                onClick={() => {
                  if (!isOpponent && manualCostSelection && onToggleSelectCostCard && isPayable) {
                    onToggleSelectCostCard(c.instanceId);
                    return;
                  }
                  onCardClick?.(c);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onCardLongPress?.(c);
                }}
                className={`relative w-10 sm:w-11 aspect-card rounded-card border flex-shrink-0 transition-all duration-fast cursor-pointer overflow-hidden shadow-card-physical group ${
                  !c.isReady ? 'rotate-90 origin-center opacity-70 my-1' : 'hover:-translate-y-1'
                } ${
                  isPreselected
                    ? 'ring-2 ring-amber border-amber-border bg-amber-soft'
                    : isHidden
                    ? 'border-airborne/60 bg-surface-2 text-fg-secondary'
                    : c.isReady
                    ? 'border-cobalt-border bg-surface'
                    : 'border-hairline-primary bg-surface-2'
                }`}
                title={
                  isHidden
                    ? '暗费 (背面竖直)'
                    : `${def?.name || c.cardNumber} (${c.isReady ? '可用竖直明费' : '已横置明费'})`
                }
              >
                {isHidden ? (
                  <div className="w-full h-full flex flex-col items-center justify-center p-0.5 bg-sunken">
                    <Moon className="w-3.5 h-3.5 text-airborne" />
                    <span className="text-hud font-sans text-fg-secondary mt-0.5">
                      暗费
                    </span>
                  </div>
                ) : (
                  <>
                    {def?.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={getCardThumbnailUrl(def.imageUrl, def.cardNumber)}
                        onError={(e) => handleThumbnailError(e, def.imageUrl)}
                        alt={def.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-hud font-num text-cobalt-ink p-0.5">
                        <span>{def?.attribute || '明'}</span>
                        <span className="text-fg-muted">{c.cardNumber}</span>
                      </div>
                    )}
                    {c.isReady && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 inset-x-0 h-0.5 bg-cobalt"
                      />
                    )}
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
});

CostZoneView.displayName = 'CostZoneView';
