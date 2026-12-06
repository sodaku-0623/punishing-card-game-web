'use client';

import React from 'react';
import { CardInstance } from '@zhanshuang/shared';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { Moon, Coins, Eye } from 'lucide-react';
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
  // 战场左翼显眼堆叠展示模式：高存在感瓷面框架 + 等高填满堆叠卡牌 + 已使用 90° 横置 + 顶牌点击展开 + 任意牌悬停看卡
  if (stacked) {
    const isRestedInStack = (c: CardInstance) => c.isFaceUp && !c.isReady;
    const uprightEstW = 92;
    const restedEstW = 128;
    const availW = 198;
    let stepX = 0;
    if (cards.length > 1) {
      stepX = 24;
      for (let i = 1; i < cards.length; i++) {
        const cardW = isRestedInStack(cards[i]!) ? restedEstW : uprightEstW;
        const maxAllowedStep = Math.floor((availW - cardW) / i);
        stepX = Math.min(stepX, Math.max(0, maxAllowedStep));
      }
    }
    const stackWidth = cards.reduce(
      (maxW, c, idx) =>
        Math.max(maxW, idx * stepX + (isRestedInStack(c) ? restedEstW : uprightEstW)),
      0
    );

    return (
      <div
        data-cost-dropzone={!isOpponent ? 'true' : undefined}
        onDragOver={(e) => {
          if (isOpponent || !isChargeDropTarget || !onDropCardToCostZone) return;
          if (!e.dataTransfer.types.includes('text/card-instance-id')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(e) => {
          if (isOpponent || !isChargeDropTarget || !onDropCardToCostZone) return;
          const cardId = e.dataTransfer.getData('text/card-instance-id');
          if (!cardId) return;
          e.preventDefault();
          onDropCardToCostZone(cardId);
        }}
        className={`relative flex flex-col justify-between flex-1 rounded-panel border overflow-hidden select-none w-full shadow-ceramic transition-all duration-fast ${
          isChargeDropTarget
            ? 'border-amber bg-amber-soft ring-2 ring-amber/40 shadow-float'
            : 'border-amber-border/80 bg-surface/95'
        }`}
        title={
          isChargeDropTarget
            ? '松开手牌以充能为可用明费 (6.3.1.c) · 点击最上方费用牌展开检视'
            : '点击堆叠最上方费用牌展开全卡排布 · 悬停堆叠卡牌查看详情'
        }
      >
        <span
          aria-hidden="true"
          className={`block h-0.5 w-full shrink-0 ${
            isChargeDropTarget ? 'bg-amber' : 'bg-amber-bright'
          }`}
        />

        {/* 头部高识别标题与可用统计 */}
        <div className="flex items-center justify-between gap-1.5 px-2.5 py-1 text-caption">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-5 h-5 rounded-xs bg-amber-soft border border-amber-border flex items-center justify-center text-amber-ink shrink-0">
              <Coins className="w-3 h-3" />
            </span>
            <span className="font-sans font-bold text-fg whitespace-nowrap">
              {isOpponent ? '对方费用区' : '费用区'}
            </span>
            {!isOpponent && manualCostSelection && (
              <span className="px-1.5 py-px rounded-full bg-amber-soft border border-amber-border text-amber-ink text-hud font-semibold whitespace-nowrap">
                {selectedCostCardIds.length > 0 ? `手选${selectedCostCardIds.length}` : '手选'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="px-1.5 py-px rounded-full bg-cobalt-soft border border-cobalt-border text-cobalt-ink font-num tabular-nums font-bold text-hud">
              {availableCount}/{totalCount}
            </span>
            {hiddenCount > 0 && (
              <span className="px-1 py-px rounded-full bg-sunken border border-hairline-primary text-airborne font-num tabular-nums font-semibold flex items-center gap-0.5 text-hud">
                <Moon className="w-2.5 h-2.5" />
                <span>{hiddenCount}</span>
              </span>
            )}
            {onOpenModal && (
              <button
                type="button"
                aria-label="展开检视费用区"
                onClick={() => {
                  onHoverCard?.(null);
                  onOpenModal();
                }}
                className="px-1.5 py-px rounded-sm bg-surface-2 hover:bg-cobalt-soft text-cobalt-ink border border-hairline-primary hover:border-cobalt-border text-hud flex items-center gap-0.5 cursor-pointer transition-colors"
                title="点击展开费用区全部卡牌"
              >
                <Eye className="w-2.5 h-2.5" />
                <span>展开</span>
              </button>
            )}
          </div>
        </div>

        {/* 费用牌物理堆叠展示槽（卡牌等高填满托盘，保留微缝，已用费用 90° 横置） */}
        <div className="relative flex-1 min-h-28 mx-1.5 mb-1.5 px-1.5 py-1 rounded-sm bg-board-zone/85 border border-hairline-subtle shadow-inset-well flex items-center overflow-hidden">
          {cards.length === 0 ? (
            <div className="w-full text-center text-hud text-fg-muted leading-tight px-1">
              {isChargeDropTarget ? '拖放手牌至此充能明费' : '暂无费用牌 · 抽充阶段可充能'}
            </div>
          ) : (
            <>
              <div className="relative h-full shrink-0" style={{ width: `${stackWidth}px` }}>
                {cards.map((c, idx) => {
                  const isTop = idx === cards.length - 1;
                  const isHidden = !c.isFaceUp;
                  const isRested = isRestedInStack(c);
                  const def = findCardByNumberOrId(c.cardNumber || c.cardId);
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
                      style={{ left: `${idx * stepX}px`, zIndex: idx + 1 }}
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
                          ? 'ring-2 ring-amber border-amber'
                          : isTop
                          ? isRested
                            ? 'border-cobalt-border ring-1 ring-cobalt/50 bg-surface-2 opacity-85 saturate-75'
                            : 'border-cobalt ring-1 ring-cobalt/70 bg-surface'
                          : isHidden
                          ? 'border-airborne/70 bg-sunken'
                          : isRested
                          ? 'border-hairline-strong bg-surface-2 opacity-80 saturate-75'
                          : 'border-cobalt-border bg-surface'
                      }`}
                    >
                      <div className={isRested ? 'cost-stack-rested-inner' : 'w-full h-full'}>
                        {isHidden ? (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-sunken p-0.5">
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

                      {isTop ? (
                        <span className="absolute bottom-1 right-1 z-10 px-1.5 py-px rounded-xs bg-cobalt text-fg-on-accent text-micro font-sans font-semibold leading-tight shadow-ceramic">
                          展开
                        </span>
                      ) : (
                        !isHidden &&
                        c.isReady && (
                          <span
                            aria-hidden="true"
                            className="absolute bottom-0 inset-x-0 h-0.5 bg-cobalt"
                          />
                        )
                      )}
                    </button>
                  );
                })}
              </div>

              {cards.length <= 2 && stackWidth <= 132 && (
                <div className="ml-auto pl-2 text-right text-micro text-fg-muted leading-tight hidden sm:block pointer-events-none">
                  <div>点击顶牌</div>
                  <div className="text-cobalt-ink font-medium">向右展开</div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  // 紧凑单行模式 (节约对战桌面高度，点击可弹窗检视全部明/暗费；抽牌填充阶段支持拖放手牌充费)
  if (compact) {
    return (
      <button
        type="button"
        data-cost-dropzone={!isOpponent ? 'true' : undefined}
        onClick={onOpenModal}
        onDragOver={(e) => {
          if (isOpponent || !isChargeDropTarget || !onDropCardToCostZone) return;
          if (!e.dataTransfer.types.includes('text/card-instance-id')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(e) => {
          if (isOpponent || !isChargeDropTarget || !onDropCardToCostZone) return;
          const cardId = e.dataTransfer.getData('text/card-instance-id');
          if (!cardId) return;
          e.preventDefault();
          onDropCardToCostZone(cardId);
        }}
        className={`flex items-center justify-between px-2.5 py-1 rounded-panel border backdrop-blur-sm select-none w-full text-caption cursor-pointer hover:border-cobalt-border hover:bg-surface-2 active:scale-99 transition-all duration-fast group text-left shadow-ceramic ${
          isChargeDropTarget
            ? 'border-amber bg-amber-soft ring-1 ring-amber/50 shadow-float'
            : 'border-hairline-primary bg-surface/95'
        }`}
        title={
          isChargeDropTarget
            ? '松开手牌以充能为可用明费 (6.3.1.c) · 点击检视费用区'
            : '点击检视费用区卡牌明细 (明费公开透明 / 暗费保密)'
        }
      >
        <div className="flex items-center gap-1.5">
          <Coins className="w-3.5 h-3.5 text-amber-ink flex-shrink-0" />
          <span className="text-hud font-sans font-semibold text-fg-secondary group-hover:text-cobalt-ink transition-colors">
            {isOpponent ? '对方费用' : '费用'}
          </span>
          <span className="px-1.5 py-px rounded-full bg-surface-2 text-cobalt-ink text-hud border border-hairline-primary flex items-center gap-0.5 opacity-85 group-hover:opacity-100 group-hover:border-cobalt-border transition-all">
            <Eye className="w-2.5 h-2.5" />
            <span>检视</span>
          </span>
          {!isOpponent && manualCostSelection && (
            <span className="px-1.5 py-px rounded-full bg-amber-soft border border-amber-border text-amber-ink text-hud font-semibold">
              {selectedCostCardIds.length > 0 ? `手选 ${selectedCostCardIds.length}` : '手选'}
            </span>
          )}
        </div>

        {/* 费用晶格阵列 */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5">
            {Array.from({ length: totalCount }).map((_, i) => {
              const isAvailable = i < availableCount;
              const isDark = i >= totalCount - hiddenCount;
              return (
                <div
                  key={i}
                  className={`w-2 h-2 rounded-xs transition-colors duration-fast ${
                    isDark
                      ? 'bg-airborne/35 border border-airborne/70'
                      : isAvailable
                      ? 'bg-cobalt'
                      : 'bg-sunken border border-hairline-strong'
                  }`}
                  title={isDark ? '暗费' : isAvailable ? '可用明费' : '已横置明费'}
                />
              );
            })}
          </div>

          <span className="text-cobalt-ink font-num tabular-nums font-bold text-caption ml-0.5">
            {availableCount}/{totalCount}
          </span>

          {hiddenCount > 0 && (
            <span className="text-fg-muted font-num tabular-nums font-semibold flex items-center gap-0.5 text-hud">
              <Moon className="w-2.5 h-2.5" />
              <span>{hiddenCount}</span>
            </span>
          )}
        </div>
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
          <span className="text-micro text-fg-muted font-display uppercase tracking-widest">
            COST ZONE
          </span>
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
            可用: {availableCount} / {totalCount}
          </span>
          {hiddenCount > 0 && (
            <span className="text-fg-secondary font-semibold font-num tabular-nums flex items-center gap-0.5 text-hud">
              <Moon className="w-3 h-3" /> 暗: {hiddenCount}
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
