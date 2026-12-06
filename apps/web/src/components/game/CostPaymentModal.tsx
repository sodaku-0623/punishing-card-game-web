'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CardInstance, ElementAttribute } from '@zhanshuang/shared';
import { AlertTriangle, CheckCircle2, Coins, Moon, Sparkles } from 'lucide-react';
import { Button, Dialog } from '@/components/ui';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { validateManualCostSelection } from '@/lib/battle-actions';

export interface CostPaymentModalProps {
  isOpen: boolean;
  actionSummary: string;
  requiredCost: number;
  hasOptionalDiscount?: boolean;
  optionalDiscountLabel?: string;
  costCards: CardInstance[];
  initialSelectedIds?: string[];
  mustPayHiddenFirst: boolean;
  onConfirm: (costCardInstanceIds: string[]) => void;
  onAutoPay: () => void;
  onClose: () => void;
}

const ATTRIBUTE_BADGE: Record<ElementAttribute, { label: string; cls: string }> = {
  [ElementAttribute.FIRE]: { label: '火', cls: 'border-crimson-500/50 bg-crimson-500/15 text-crimson-400' },
  [ElementAttribute.ICE]: { label: '冰', cls: 'border-teal-400/50 bg-teal-400/15 text-teal-400' },
  [ElementAttribute.LIGHTNING]: { label: '雷', cls: 'border-gold-300/50 bg-gold-300/15 text-gold-300' },
  [ElementAttribute.DARK]: { label: '暗', cls: 'border-steel-500/60 bg-steel-700/25 text-steel-300' },
  [ElementAttribute.PHYSICAL]: { label: '物理', cls: 'border-line-strong bg-ink-800 text-fg-secondary' },
  [ElementAttribute.VOID]: { label: '空', cls: 'border-teal-400/50 bg-teal-400/10 text-teal-400' },
  [ElementAttribute.NONE]: { label: '无', cls: 'border-line bg-ink-900 text-fg-muted' },
};

/**
 * 当 BP03-080 约束与可选减费同时生效时，按「暗费排前、同组保序」整理待提交/已选费用卡牌 ID，
 * 避免引擎按实付费用截取时丢弃暗费导致 payCost 误拒。
 */
export function buildCostPaymentSubmitIds(
  selectedIds: string[],
  costCards: CardInstance[],
  mustPayHiddenFirst: boolean,
  hasOptionalDiscount: boolean
): string[] {
  if (!(mustPayHiddenFirst && hasOptionalDiscount)) return selectedIds;
  const hiddenSet = new Set(costCards.filter((c) => !c.isFaceUp).map((c) => c.instanceId));
  return [
    ...selectedIds.filter((id) => hiddenSet.has(id)),
    ...selectedIds.filter((id) => !hiddenSet.has(id)),
  ];
}

function computeInitialPickedIds(
  isOpen: boolean,
  costCards: CardInstance[],
  requiredCost: number,
  initialSelectedIds?: string[]
): string[] {
  if (!isOpen || requiredCost <= 0) return [];
  const payableSet = new Set(
    costCards.filter((c) => !c.isFaceUp || c.isReady).map((c) => c.instanceId)
  );
  const seeded: string[] = [];
  for (const id of initialSelectedIds ?? []) {
    if (payableSet.has(id) && !seeded.includes(id)) {
      seeded.push(id);
      if (seeded.length >= requiredCost) break;
    }
  }
  return seeded;
}

/**
 * 2.5 手选费用支付弹窗：
 * 支持自选可用明费 (竖直) 与暗费 (背面)，并在对方存在有效 BP03-080 时强制校验优先支付暗费。
 */
export const CostPaymentModal: React.FC<CostPaymentModalProps> = ({
  isOpen,
  actionSummary,
  requiredCost,
  hasOptionalDiscount = false,
  optionalDiscountLabel,
  costCards,
  initialSelectedIds,
  mustPayHiddenFirst,
  onConfirm,
  onAutoPay,
  onClose,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    computeInitialPickedIds(isOpen, costCards, requiredCost, initialSelectedIds)
  );

  useEffect(() => {
    setSelectedIds(computeInitialPickedIds(isOpen, costCards, requiredCost, initialSelectedIds));
  }, [isOpen, costCards, requiredCost, initialSelectedIds]);

  const readyOpenCards = useMemo(
    () => costCards.filter((c) => c.isFaceUp && c.isReady),
    [costCards]
  );
  const hiddenCards = useMemo(
    () => costCards.filter((c) => !c.isFaceUp),
    [costCards]
  );

  const validation = useMemo(
    () => validateManualCostSelection(costCards, requiredCost, selectedIds, mustPayHiddenFirst),
    [costCards, requiredCost, selectedIds, mustPayHiddenFirst]
  );

  const orderedIdsForSubmit = useMemo(
    () =>
      buildCostPaymentSubmitIds(
        selectedIds,
        costCards,
        mustPayHiddenFirst,
        Boolean(hasOptionalDiscount)
      ),
    [selectedIds, costCards, mustPayHiddenFirst, hasOptionalDiscount]
  );

  const toggleCard = (cardId: string) => {
    setSelectedIds((prev) => {
      const next = prev.includes(cardId)
        ? prev.filter((id) => id !== cardId)
        : prev.length >= requiredCost
        ? prev
        : [...prev, cardId];
      return buildCostPaymentSubmitIds(
        next,
        costCards,
        mustPayHiddenFirst,
        Boolean(hasOptionalDiscount)
      );
    });
  };

  const handleAutoSelectHiddenFirst = () => {
    const picked: string[] = [];
    for (const c of hiddenCards) {
      if (picked.length >= requiredCost) break;
      picked.push(c.instanceId);
    }
    for (const c of readyOpenCards) {
      if (picked.length >= requiredCost) break;
      picked.push(c.instanceId);
    }
    setSelectedIds(picked);
  };

  const handleQuickFillOpenFirst = () => {
    const picked: string[] = [];
    if (mustPayHiddenFirst) {
      for (const c of hiddenCards) {
        if (picked.length >= validation.minHiddenRequired) break;
        picked.push(c.instanceId);
      }
    }
    for (const c of readyOpenCards) {
      if (picked.length >= requiredCost) break;
      picked.push(c.instanceId);
    }
    for (const c of hiddenCards) {
      if (picked.length >= requiredCost) break;
      if (!picked.includes(c.instanceId)) picked.push(c.instanceId);
    }
    setSelectedIds(picked);
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="手选费用支付"
      subtitle={`COST PAYMENT · 需支付 ${requiredCost} 费`}
      size="lg"
      blurBackdrop
      allowPeekBoard
      footer={
        <div className="w-full flex items-center justify-between gap-2 flex-wrap">
          <div className="text-caption font-num tabular-nums text-fg-secondary flex items-center gap-2">
            <span>
              已选 <strong className="text-teal-400">{selectedIds.length}</strong> / {requiredCost} 张
            </span>
            <span className="text-fg-muted">
              (明费 {validation.selectedOpenCount} · 暗费 {validation.selectedHiddenCount})
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <Button variant="ghost" size="sm" onClick={onClose}>
              取消
            </Button>
            <Button variant="secondary" size="sm" onClick={onAutoPay}>
              <Sparkles className="w-3.5 h-3.5" />
              <span>由系统自动支付</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!validation.valid}
              onClick={() => {
                if (!validation.valid) return;
                onConfirm(orderedIdsForSubmit);
              }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>确认支付 ({selectedIds.length}/{requiredCost})</span>
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3 select-none">
        {/* 行动与费用摘要 */}
        <div className="px-3 py-2.5 border border-line bg-ink-950 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Coins className="w-4 h-4 text-gold-300 shrink-0" />
            <span className="text-body-sm font-semibold text-fg truncate">{actionSummary}</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            <Button variant="ghost" size="sm" onClick={handleAutoSelectHiddenFirst}>
              优先暗费
            </Button>
            <Button variant="ghost" size="sm" onClick={handleQuickFillOpenFirst}>
              优先明费
            </Button>
            {selectedIds.length > 0 && (
              <Button variant="ghost" size="sm" onClick={handleClearSelection}>
                清空
              </Button>
            )}
            <span className="px-2 py-0.5 border border-gold-300/60 bg-gold-300/15 text-gold-300 text-caption font-num tabular-nums font-semibold shrink-0">
              需要支付 {requiredCost} 费
            </span>
          </div>
        </div>

        {/* 可选减费说明 */}
        {hasOptionalDiscount && (
          <div className="px-3 py-2 border border-teal-400/40 bg-teal-400/10 text-teal-400 text-caption space-y-1">
            {optionalDiscountLabel && <div className="font-medium">{optionalDiscountLabel}</div>}
            <div>
              {mustPayHiddenFirst
                ? '受 BP03-080 约束，将优先消耗所选暗费；若后续减费降低实付费用，再按暗费优先顺序截取所需张数。'
                : '若后续抉择减少实付费用，引擎将按所选顺序截取实际所需张数。'}
            </div>
          </div>
        )}

        {/* BP03-080 强规则提示 */}
        {mustPayHiddenFirst && (
          <div
            role="alert"
            className="px-3 py-2 border border-crimson-500/80 bg-crimson-500/15 text-crimson-400 text-caption flex items-center justify-between gap-2 flex-wrap"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                对方战场存在《人型生物体：男&amp;女》(BP03-080)：我方回合支付费用时，必须优先支付至少{' '}
                <strong className="font-num">{validation.minHiddenRequired}</strong> 张暗费！
              </span>
            </div>
            {validation.selectedHiddenCount < validation.minHiddenRequired && (
              <Button variant="secondary" size="sm" onClick={handleAutoSelectHiddenFirst}>
                一键按规则选暗费
              </Button>
            )}
          </div>
        )}

        {/* 校验状态提示 */}
        {!validation.valid && validation.reason && (
          <div className="px-3 py-1.5 border border-gold-300/50 bg-gold-300/10 text-gold-300 text-caption">
            {validation.reason}
          </div>
        )}

        {/* 可用竖直明费区 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-hud text-fg-secondary">
            <span>可用竖直明费（点击横置支付 · 共 {readyOpenCards.length} 张）</span>
            {mustPayHiddenFirst ? (
              <span className="text-crimson-400 font-medium">受 BP03-080 约束，将优先消耗所选暗费</span>
            ) : hasOptionalDiscount ? (
              <span className="text-fg-muted">按所选顺序截取减费张数，保留暗费优先权时请先选明费</span>
            ) : (
              <span className="text-fg-muted">点击明费或下方暗费选择支付对象</span>
            )}
          </div>
          {readyOpenCards.length === 0 ? (
            <div className="py-4 text-center text-caption text-fg-muted border border-line bg-ink-950/60">
              当前没有竖直可用的明费卡牌
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-48 overflow-y-auto pr-1">
              {readyOpenCards.map((card) => {
                const def = findCardByNumberOrId(card.cardNumber || card.cardId);
                const attrMeta = def ? ATTRIBUTE_BADGE[def.attribute] : ATTRIBUTE_BADGE[ElementAttribute.NONE];
                const isSelected = selectedIds.includes(card.instanceId);
                const disableSelect = !isSelected && selectedIds.length >= requiredCost;

                return (
                  <button
                    key={card.instanceId}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={disableSelect}
                    onClick={() => toggleCard(card.instanceId)}
                    className={`flex items-center gap-2 p-2 border text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'border-teal-400 bg-teal-400/15 text-fg'
                        : 'border-line bg-ink-950 text-fg-secondary hover:border-teal-400/60 hover:bg-ink-850'
                    }`}
                  >
                    <div className="relative w-9 aspect-card rounded-card overflow-hidden border border-line bg-ink-900 shrink-0">
                      {def?.imageUrl ? (
                        <img
                          src={getCardThumbnailUrl(def.imageUrl, def.cardNumber)}
                          onError={(e) => handleThumbnailError(e, def.imageUrl)}
                          alt={def.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-hud font-num text-fg-muted">
                          {card.cardNumber}
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <span className="text-caption font-semibold text-fg truncate">
                        {def?.name || card.cardNumber}
                      </span>
                      <div className="flex items-center gap-1 flex-wrap text-hud">
                        <span className={`px-1 py-px border ${attrMeta.cls}`}>{attrMeta.label}</span>
                        {isSelected ? (
                          <span className="px-1 py-px bg-teal-400 text-ink-950 font-bold">已选</span>
                        ) : (
                          <span className="text-fg-muted font-num">{card.cardNumber}</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 暗费区 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-hud text-fg-secondary">
            <span className="flex items-center gap-1">
              <Moon className="w-3.5 h-3.5 text-steel-300" />
              <span>暗费（背面表示 · 支付后送入墓地 · 共 {hiddenCards.length} 张）</span>
            </span>
          </div>
          {hiddenCards.length === 0 ? (
            <div className="py-4 text-center text-caption text-fg-muted border border-line bg-ink-950/60">
              当前没有暗费卡牌
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-40 overflow-y-auto pr-1">
              {hiddenCards.map((card, idx) => {
                const def = findCardByNumberOrId(card.cardNumber || card.cardId);
                const isSelected = selectedIds.includes(card.instanceId);
                const disableSelect = !isSelected && selectedIds.length >= requiredCost;

                return (
                  <button
                    key={card.instanceId}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={disableSelect}
                    onClick={() => toggleCard(card.instanceId)}
                    className={`flex items-center gap-2 p-2 border text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'border-gold-300 bg-gold-300/15 text-fg'
                        : 'border-steel-500/60 bg-ink-950 text-steel-300 hover:border-gold-300/60 hover:bg-ink-850'
                    }`}
                  >
                    <div className="w-9 aspect-card rounded-card border border-steel-500/60 bg-steel-700/25 flex flex-col items-center justify-center shrink-0">
                      <Moon className="w-3.5 h-3.5 text-steel-300" />
                      <span className="text-hud font-num">#{idx + 1}</span>
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <span className="text-caption font-semibold text-fg truncate">
                        {def?.name || card.cardNumber || `暗费 #${idx + 1}`}
                      </span>
                      <div className="flex items-center gap-1 text-hud">
                        <span className="px-1 py-px border border-steel-500/50 bg-steel-700/20 text-steel-300">
                          暗费
                        </span>
                        {isSelected && (
                          <span className="px-1 py-px bg-gold-300 text-ink-950 font-bold">已选</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
};
