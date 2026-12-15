'use client';

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { CardInstance } from '@zhanshuang/shared';
import {
  RefreshCw,
  Check,
  CheckCircle2,
  ArrowDownToLine,
  Clock,
  Info,
} from 'lucide-react';
import { findCardByNumberOrId, formatCardType } from '@/lib/cards-data';
import { getCardThumbnailUrl, getCardFullImageUrl, handleThumbnailError } from '@/lib/card-image';
import { sfx } from '@/lib/audio';
import { Button } from '@/components/ui';
import '@/styles/game-cards.css';
import { CardRulesText } from './CardRulesText';

interface MulliganModalProps {
  isOpen: boolean;
  handCards: CardInstance[];
  onConfirm: (cardInstanceIdsToBottom: string[]) => void;
  isOpponentReady?: boolean;
}

export const MulliganModal: React.FC<MulliganModalProps> = React.memo(({
  isOpen,
  handCards,
  onConfirm,
  isOpponentReady = false,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hoveredCard, setHoveredCard] = useState<CardInstance | null>(null);

  const toggleCard = useCallback((cardId: string) => {
    sfx.playClick();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) {
        next.delete(cardId);
      } else {
        next.add(cardId);
      }
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    sfx.playClick();
    setSelectedIds(new Set(handCards.map((c) => c.instanceId)));
  }, [handCards]);

  const clearAll = useCallback(() => {
    sfx.playClick();
    setSelectedIds(new Set());
  }, []);

  const handleConfirmMulligan = useCallback(() => {
    sfx.playPhaseChange();
    onConfirm(Array.from(selectedIds));
  }, [selectedIds, onConfirm]);

  const handleKeepAll = useCallback(() => {
    sfx.playPhaseChange();
    onConfirm([]);
  }, [onConfirm]);

  const costStats = useMemo(() => {
    let low = 0;
    let mid = 0;
    let high = 0;
    for (const c of handCards) {
      const cost = findCardByNumberOrId(c.cardNumber || c.cardId)?.cost ?? 0;
      if (cost <= 2) low += 1;
      else if (cost <= 4) mid += 1;
      else high += 1;
    }
    return { low, mid, high };
  }, [handCards]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      if (selectedIds.size > 0) {
        handleConfirmMulligan();
      } else {
        handleKeepAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, selectedIds.size, handleConfirmMulligan, handleKeepAll]);

  if (!isOpen) return null;

  const replaceCount = selectedIds.size;
  const keepCount = handCards.length - replaceCount;
  const hoveredDef = hoveredCard
    ? findCardByNumberOrId(hoveredCard.cardNumber || hoveredCard.cardId)
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="开局手牌调度"
      className="fixed inset-0 z-50 bg-scrim/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-fast"
    >
      <div className="orbit-mulligan max-w-5xl w-full bg-elevated border border-hairline-primary rounded-dialog shadow-float text-fg overflow-hidden">
        <header className="orbit-decision-banner flex flex-wrap gap-2 justify-between items-center">
          <div className="flex items-center gap-3">
            <span className="p-2 rounded-full bg-cobalt-soft text-cobalt-ink">
              <RefreshCw className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-title-md font-semibold">开局手牌调度</h2>
              <p className="text-caption text-fg-secondary">选中想换掉的牌，放回牌组底并补抽相同张数。每局仅一次。</p>
            </div>
          </div>
          <div role="status" className="flex items-center gap-1.5 text-caption">
            {isOpponentReady ? (
              <><CheckCircle2 className="w-4 h-4 text-emerald-ink" />对手已完成调度</>
            ) : (
              <><Clock className="w-4 h-4 text-cobalt-ink" />对手正在选牌</>
            )}
          </div>
        </header>

        <div className="orbit-mulligan-body min-h-0 overflow-y-auto space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-caption">
            <strong className="text-fg">起手费用</strong>
            <div className="flex gap-1.5 text-fg-secondary">
              <span>0–2 费 <b className="text-emerald-ink">{costStats.low}</b></span>
              <span>3–4 费 <b className="text-cobalt-ink">{costStats.mid}</b></span>
              <span>5 费以上 <b>{costStats.high}</b></span>
            </div>
            <div className="flex gap-1 ml-auto">
              <Button variant="ghost" size="sm" onClick={selectAll} disabled={keepCount === 0}>
                全选
              </Button>
              <Button variant="ghost" size="sm" onClick={clearAll} disabled={replaceCount === 0}>
                清空
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 md:gap-4">
            {handCards.map((card) => {
              const selected = selectedIds.has(card.instanceId);
              const def = findCardByNumberOrId(card.cardNumber || card.cardId);
              const imagePath = card.imageUrl || def?.imageUrl;
              return (
                <button
                  type="button"
                  key={card.instanceId}
                  aria-pressed={selected}
                  aria-label={`${def?.name || card.cardNumber}，${def?.cost ?? 0}费，${selected ? '已选换牌' : '保留'}`}
                  onClick={() => toggleCard(card.instanceId)}
                  onMouseEnter={() => setHoveredCard(card)}
                  onFocus={() => setHoveredCard(card)}
                  className={`orbit-mulligan-option rounded-panel transition-colors border p-2 min-w-0 flex flex-col gap-2 items-stretch ${
                    selected
                      ? 'bg-cobalt-soft border-cobalt ring-1 ring-cobalt'
                      : 'bg-surface-2 border-hairline-primary hover:border-cobalt-border'
                  }`}
                >
                  <span className="flex justify-between items-center gap-1 text-hud">
                    <span className="text-fg-secondary font-num truncate">{card.cardNumber}</span>
                    <span className={`flex items-center gap-1 font-medium shrink-0 ${selected ? 'text-cobalt-ink' : 'text-emerald-ink'}`}>
                      {selected ? <ArrowDownToLine className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                      {selected ? '换掉' : '保留'}
                    </span>
                  </span>
                  <img
                    src={getCardThumbnailUrl(imagePath, card.cardNumber)}
                    onError={(e) => handleThumbnailError(e, getCardFullImageUrl(imagePath, card.cardNumber))}
                    alt={def?.name || card.cardNumber}
                    className="rounded-card mx-auto aspect-card shadow-card-physical object-contain max-w-full"
                    draggable={false}
                  />
                  <span className="text-caption font-semibold truncate">{def?.name || card.cardNumber}</span>
                  <span className="flex items-center justify-center gap-2 text-hud text-fg-secondary">
                    {formatCardType(def?.cardType || 'ROLE', def?.isInstant)}
                    <strong className="text-cobalt-ink">{def?.cost ?? 0} 费</strong>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="orbit-mulligan-summary flex gap-2 p-3 rounded-panel bg-sunken text-caption text-fg-secondary overflow-y-auto">
            <Info className="w-4 h-4 text-cobalt-ink shrink-0" />
            {hoveredDef ? (
              <div className="space-y-1">
                <strong className="text-fg">{hoveredDef.name}</strong>
                {hoveredDef.basePP !== undefined && (
                  <span className="ml-2 font-num text-cobalt-ink">
                    PP {hoveredDef.basePP} / DP {hoveredDef.baseDP ?? 0}
                  </span>
                )}
                <CardRulesText text={hoveredDef.rulesText} emptyText="无特殊效果" />
              </div>
            ) : (
              <span>建议保留能在前几回合出场的低费角色。悬停或点选卡牌可查看效果。</span>
            )}
          </div>
        </div>

        <footer className="flex flex-wrap items-center gap-2 justify-between bg-surface-2 border-t border-hairline-subtle">
          <span role="status" className="text-caption text-fg-secondary">
            保留 <strong className="text-emerald-ink">{keepCount}</strong> 张 · 重抽 <strong className="text-cobalt-ink">{replaceCount}</strong> 张
          </span>
          <div className="flex items-center gap-2 ml-auto">
            {replaceCount > 0 && (
              <Button variant="secondary" size="sm" onClick={handleKeepAll}>保留全部手牌</Button>
            )}
            <Button
              variant="cobalt"
              size="sm"
              onClick={replaceCount ? handleConfirmMulligan : handleKeepAll}
            >
              {replaceCount > 0 ? <RefreshCw className="w-4 h-4" /> : <Check className="w-4 h-4" />}
              <span>{replaceCount > 0 ? `确认调度 (${replaceCount} 张)` : '保留全部手牌'}</span>
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
});

MulliganModal.displayName = 'MulliganModal';
