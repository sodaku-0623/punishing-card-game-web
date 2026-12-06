'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CardInstance } from '@zhanshuang/shared';
import { CardView } from './CardView';
import { findCardByNumberOrId, formatCardType } from '@/lib/cards-data';
import { Coins, Moon, Zap, Eye, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button, Dialog } from '@/components/ui';
import type { ActivatedAbilityOption } from '@/lib/battle-actions';

interface CostZoneModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: CardInstance[];
  availableCount: number;
  totalCount: number;
  hiddenCount: number;
  isOpponent?: boolean;
  manualCostSelection?: boolean;
  selectedCostCardIds?: string[];
  mustPayHiddenFirst?: boolean;
  onToggleManualCostSelection?: () => void;
  onToggleSelectCostCard?: (cardId: string) => void;
  onClearCostSelection?: () => void;
  usableInstantCardIds?: Set<string>;
  abilityOptionsByCardId?: Record<string, ActivatedAbilityOption[]>;
  onUseInstant?: (cardInstanceId: string) => void;
  onActivateAbility?: (card: CardInstance, abilityIndex: number) => void;
  onInspectCard?: (card: CardInstance) => void;
}

export const CostZoneModal: React.FC<CostZoneModalProps> = ({
  isOpen,
  onClose,
  cards,
  availableCount,
  totalCount,
  hiddenCount,
  isOpponent = false,
  manualCostSelection = false,
  selectedCostCardIds = [],
  mustPayHiddenFirst = false,
  onToggleManualCostSelection,
  onToggleSelectCostCard,
  onClearCostSelection,
  usableInstantCardIds,
  abilityOptionsByCardId,
  onUseInstant,
  onActivateAbility,
  onInspectCard,
}) => {
  const [openGen, setOpenGen] = useState(0);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      setOpenGen((g) => g + 1);
    }
    prevOpenRef.current = isOpen;
  }, [isOpen]);

  const cardPitchPx = 156;

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title={isOpponent ? '对方费用区卡牌检视' : '我方费用区卡牌检视'}
      subtitle={`COST ZONE · 可用 ${availableCount}/${totalCount}`}
      size="full"
      blurBackdrop
      allowPeekBoard
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-caption text-fg-muted">
            <Zap className="w-3.5 h-3.5 text-cobalt-ink shrink-0" />
            <span>点击任意明费卡牌可查看其技能与属性详情</span>
          </div>
          <Button variant="secondary" size="sm" onClick={onClose}>
            关闭
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 select-none">
        {/* 摘要条与手选费用控制 */}
        <div className="flex flex-wrap items-center gap-3 px-3 py-2.5 rounded-panel bg-sunken border border-hairline-subtle text-caption">
          <span className="flex items-center gap-1.5 text-cobalt-ink font-num tabular-nums font-bold">
            <Coins className="w-3.5 h-3.5 text-amber-ink" />
            可用 {availableCount} / {totalCount}
          </span>
          <span className="text-fg-secondary font-num tabular-nums">共 {cards.length} 张</span>
          {hiddenCount > 0 && (
            <span className="text-airborne flex items-center gap-1 font-num tabular-nums font-semibold">
              <Moon className="w-3 h-3" /> 暗费 {hiddenCount} 张
            </span>
          )}
          {!isOpponent && onToggleManualCostSelection && (
            <div className="flex items-center gap-2 ml-auto flex-wrap">
              <button
                type="button"
                role="switch"
                aria-checked={manualCostSelection}
                onClick={onToggleManualCostSelection}
                className={`px-2.5 py-1 rounded-sm border text-hud font-semibold cursor-pointer transition-colors ${
                  manualCostSelection
                    ? 'border-amber-border bg-amber-soft text-amber-ink'
                    : 'border-hairline-primary bg-surface text-fg-secondary hover:border-hairline-strong hover:text-fg'
                }`}
              >
                手选费用支付：{manualCostSelection ? '开启' : '关闭'}
              </button>
              {manualCostSelection && selectedCostCardIds.length > 0 && (
                <>
                  <span className="text-hud font-num text-amber-ink font-semibold">
                    已预选 {selectedCostCardIds.length} 张
                  </span>
                  {onClearCostSelection && (
                    <button
                      type="button"
                      onClick={onClearCostSelection}
                      className="text-hud text-cobalt-ink hover:underline cursor-pointer"
                    >
                      清空预选
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {isOpponent && (
            <span className="text-fg-muted text-hud ml-auto">
              规则 3.6 · 费用区卡牌每回合重置为竖直可用
            </span>
          )}
        </div>

        {!isOpponent && mustPayHiddenFirst && (
          <div className="px-3 py-2 rounded-panel border border-vermilion-border bg-vermilion-soft text-vermilion-ink text-caption flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              对方战场存在《人型生物体：男&amp;女》(BP03-080)：当前回合支付费用时若存在暗费，必须优先支付暗费。
            </span>
          </div>
        )}

        {/* 卡牌列表（按从下往上顺序从左往右展开；动画由最上方卡牌率先向右排开） */}
        {cards.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-fg-muted gap-2">
            <Coins className="w-9 h-9 opacity-30" />
            <span className="text-body-sm text-fg-secondary">当前费用区暂无任何卡牌</span>
            <span className="text-caption text-fg-muted text-center">
              {isOpponent
                ? '对方尚未在抽牌填充阶段充能或使用费用'
                : '在每回合的【抽牌填充阶段】，可从手牌选择 1 张卡充能为可用明费'}
            </span>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-1 text-hud text-fg-muted">
              <span>从下往上顺序 · 从左往右展开（由牌堆最上方依次向右排开）</span>
              <span className="font-num tabular-nums shrink-0">
                #1 底层 → #{cards.length} 顶层
              </span>
            </div>

            <div
              key={openGen}
              data-cost-fan-stage="true"
              className="flex items-stretch gap-3 overflow-x-auto overflow-y-hidden pb-2.5 pt-2 px-2 rounded-panel bg-board-zone/75 border border-hairline-subtle shadow-inset-well"
            >
              {cards.map((card, idx) => {
                const isHidden = !card.isFaceUp;
                const def = isHidden ? null : findCardByNumberOrId(card.cardNumber || card.cardId);
                const isReady = card.isReady;
                const isPayable = isHidden || isReady;
                const isPreselected = !isOpponent && selectedCostCardIds.includes(card.instanceId);
                const abilityOpts =
                  !isHidden && !isOpponent ? abilityOptionsByCardId?.[card.instanceId] ?? [] : [];
                const isBottom = idx === 0;
                const isTop = idx === cards.length - 1;
                const peelOrder = cards.length - 1 - idx;
                const fanStyle = {
                  '--cost-fan-from-x': `${-idx * cardPitchPx}px`,
                  '--cost-fan-from-y': `${-Math.min(idx, 5) * 2}px`,
                  animationDelay: `${peelOrder * 55}ms`,
                  zIndex: idx + 1,
                } as React.CSSProperties;

                return (
                  <div
                    key={card.instanceId}
                    data-cost-fan-card="true"
                    data-cost-fan-index={idx}
                    style={fanStyle}
                    className={`cost-pile-card-unfold relative w-36 shrink-0 flex flex-col items-center gap-1.5 p-2 rounded-panel border transition-colors group ${
                      isPreselected
                        ? 'border-amber bg-amber-soft shadow-ceramic'
                        : isTop
                        ? 'border-cobalt-border bg-surface shadow-ceramic'
                        : 'border-hairline-primary bg-surface-2 hover:border-cobalt-border'
                    }`}
                  >
                    {/* 状态顶标 */}
                    <div className="flex items-center justify-between w-full text-hud px-0.5 gap-1">
                      <span className="text-fg-muted font-num flex items-center gap-1 shrink-0">
                        <span>#{idx + 1}</span>
                        {cards.length > 1 && (isTop || isBottom) && (
                          <span
                            className={`px-1 py-px rounded-xs font-sans text-micro ${
                              isTop
                                ? 'bg-cobalt-soft text-cobalt-ink border border-cobalt-border'
                                : 'bg-sunken text-fg-muted border border-hairline-subtle'
                            }`}
                          >
                            {isTop ? '顶层' : '底层'}
                          </span>
                        )}
                      </span>
                      {isHidden ? (
                        <span className="px-1.5 py-px rounded-full bg-airborne/10 text-airborne border border-airborne/45 font-medium flex items-center gap-0.5 whitespace-nowrap">
                          <Moon className="w-2.5 h-2.5" /> 暗费
                        </span>
                      ) : isReady ? (
                        <span className="px-1.5 py-px rounded-full bg-cobalt-soft text-cobalt-ink border border-cobalt-border font-medium flex items-center gap-0.5 whitespace-nowrap">
                          <CheckCircle2 className="w-2.5 h-2.5" /> 可用明费
                        </span>
                      ) : (
                        <span className="px-1.5 py-px rounded-full bg-surface text-fg-muted border border-hairline-subtle font-medium whitespace-nowrap">
                          已横置
                        </span>
                      )}
                    </div>

                    {/* 卡牌视图 */}
                    <div
                      className="relative cursor-pointer transition-transform duration-fast group-hover:scale-105"
                      onClick={() => {
                        if (!isHidden) {
                          onInspectCard?.(card);
                        }
                      }}
                      title={isHidden ? '暗费未公开' : '点击检视卡牌详情'}
                    >
                      <CardView
                        card={card}
                        isFaceDown={isHidden && isOpponent}
                        isRested={!isReady}
                        hideStatusBadges={true}
                        size="sm"
                      />
                      {!isHidden && (
                        <div className="absolute inset-0 bg-scrim/0 group-hover:bg-scrim/35 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100 pointer-events-none">
                          <span className="px-2 py-0.5 rounded-full bg-elevated/95 text-hud text-cobalt-ink border border-cobalt-border flex items-center gap-1 shadow-ceramic">
                            <Eye className="w-3 h-3" /> 查看
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 底部名称与操作 */}
                    <div className="text-center w-full truncate">
                      {isHidden ? (
                        <span className="text-caption text-airborne font-medium">
                          {isOpponent ? '暗费 (对手隐藏)' : `我方暗费: ${card.cardNumber}`}
                        </span>
                      ) : (
                        <>
                          <div className="text-caption text-fg font-semibold truncate">
                            {def?.name || card.cardNumber}
                          </div>
                          <div className="text-hud text-fg-muted font-num">
                            {formatCardType(def?.cardType, def?.isInstant)} · 原费 {def?.cost ?? 0}
                          </div>
                        </>
                      )}
                      {!isOpponent && manualCostSelection && isPayable && onToggleSelectCostCard && (
                        <button
                          type="button"
                          aria-pressed={isPreselected}
                          onClick={() => onToggleSelectCostCard(card.instanceId)}
                          className={`mt-1.5 w-full px-2 py-1 rounded-sm border text-hud font-semibold cursor-pointer transition-colors ${
                            isPreselected
                              ? 'border-amber-border bg-amber text-fg-on-amber'
                              : 'border-hairline-primary bg-surface text-fg-secondary hover:border-amber-border hover:text-amber-ink'
                          }`}
                        >
                          {isPreselected ? '已预选支付' : '预选用于支付'}
                        </button>
                      )}
                      {!isHidden && !isOpponent && onUseInstant && usableInstantCardIds?.has(card.instanceId) && (
                        <button
                          type="button"
                          onClick={() => {
                            onUseInstant(card.instanceId);
                            onClose();
                          }}
                          className="mt-1.5 w-full px-2 py-1 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-ceramic"
                        >
                          <Zap className="w-3 h-3 fill-current" />
                          <span>发动【瞬时】</span>
                        </button>
                      )}
                      {!isHidden &&
                        !isOpponent &&
                        onActivateAbility &&
                        abilityOpts.map((opt) => (
                          <button
                            key={`cost-act-${card.instanceId}-${opt.abilityIndex}`}
                            type="button"
                            disabled={opt.disabled}
                            title={opt.disabled ? opt.reason : opt.label}
                            onClick={() => {
                              onActivateAbility(card, opt.abilityIndex);
                              onClose();
                            }}
                            className="mt-1.5 w-full px-2 py-1 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Zap className="w-3 h-3 fill-current" />
                            <span>发动【起】</span>
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};
