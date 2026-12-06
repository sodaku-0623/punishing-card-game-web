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
      if (e.key !== 'Enter') return;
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
      className="fixed inset-0 z-50 bg-scrim/45 dark:bg-scrim/70 backdrop-blur-md flex items-center justify-center p-3 md:p-6 animate-in fade-in duration-fast"
    >
      <div className="relative w-full max-w-4xl bg-elevated border border-hairline-primary rounded-dialog shadow-float flex flex-col overflow-hidden text-fg max-h-screen animate-in zoom-in-95 duration-fast">
        <div className="h-0.5 w-full bg-cobalt shrink-0" />

        {/* 顶部标题栏 */}
        <div className="px-5 py-4 border-b border-hairline-primary bg-surface flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-panel bg-cobalt-soft border border-cobalt-border flex items-center justify-center text-cobalt-ink shrink-0">
              <RefreshCw className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-title-sm font-bold text-fg tracking-tight">
                  开局手牌调度
                </h2>
                <span className="text-micro font-display uppercase tracking-widest text-fg-muted">
                  MULLIGAN
                </span>
                <span className="text-hud px-2 py-0.5 rounded-full bg-cobalt-soft text-cobalt-ink border border-cobalt-border font-num font-semibold">
                  规则 5.2.1.e
                </span>
              </div>
              <p className="text-caption text-fg-muted mt-0.5">
                可选择任意张手牌放回牌组底，抽取相同张数卡牌后洗切牌组。每局仅此一次调度机会。
              </p>
            </div>
          </div>

          {/* 对手状态提示 */}
          <div className="flex items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5 border border-hairline-primary text-caption">
            <Clock className="w-3.5 h-3.5 text-fg-muted" />
            <span className="text-fg-muted">对手状态</span>
            {isOpponentReady ? (
              <span className="text-emerald-ink font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> 已完成调度
              </span>
            ) : (
              <span className="text-amber-ink font-semibold">
                调度确认中...
              </span>
            )}
          </div>
        </div>

        {/* 卡牌选择展示区 */}
        <div className="p-4 md:p-6 overflow-y-auto flex-1 flex flex-col gap-4 bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-fg-secondary pb-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-fg">点击选择要放回牌组底的手牌：</span>
              <span className="font-num tabular-nums text-fg-muted">
                [ 放回 <strong className="text-amber-ink">{replaceCount}</strong> 张 / 保留{' '}
                <strong className="text-emerald-ink">{keepCount}</strong> 张 ]
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-full border border-hairline-primary bg-sunken text-hud font-num text-fg-secondary">
                <span>低费(0~2): <strong className="text-cobalt-ink">{costStats.low}</strong></span>
                <span>中费(3~4): <strong className="text-amber-ink">{costStats.mid}</strong></span>
                <span>高费(5+): <strong className="text-vermilion-ink">{costStats.high}</strong></span>
              </span>
              <Button variant="secondary" size="sm" onClick={selectAll}>
                全选
              </Button>
              <Button variant="secondary" size="sm" onClick={clearAll}>
                清空
              </Button>
            </div>
          </div>

          {/* 手牌网格 */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 md:gap-4 justify-items-center py-2">
            {handCards.map((card) => {
              const isSelected = selectedIds.has(card.instanceId);
              const cardDef = findCardByNumberOrId(card.cardNumber || card.cardId);
              const fullImg = getCardFullImageUrl(card.imageUrl || cardDef?.imageUrl, card.cardNumber);
              const thumbImg = getCardThumbnailUrl(card.imageUrl || cardDef?.imageUrl, card.cardNumber);

              return (
                <div
                  key={card.instanceId}
                  onClick={() => toggleCard(card.instanceId)}
                  onMouseEnter={() => setHoveredCard(card)}
                  onMouseLeave={() => setHoveredCard(null)}
                  className={`group relative w-full max-w-48 aspect-card rounded-card overflow-hidden cursor-pointer transition-all duration-fast select-none border-2 shadow-card-physical bg-surface ${
                    isSelected
                      ? 'border-amber ring-2 ring-amber/40 -translate-y-1 shadow-float'
                      : 'border-hairline-primary hover:border-cobalt hover:-translate-y-0.5'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={thumbImg}
                    onError={(e) => handleThumbnailError(e, fullImg)}
                    alt={cardDef?.name || card.cardNumber}
                    className={`w-full h-full object-cover transition-all duration-fast ${
                      isSelected ? 'opacity-45' : 'opacity-100'
                    }`}
                    loading="eager"
                  />

                  {/* 状态徽章 */}
                  <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                    <span className="text-hud px-1.5 py-0.5 rounded-xs bg-elevated/95 border border-hairline-primary text-fg font-num shadow-ceramic">
                      {card.cardNumber}
                    </span>
                    {isSelected ? (
                      <span className="px-2 py-0.5 rounded-full bg-amber text-fg-on-amber text-hud font-semibold flex items-center gap-1 shadow-ceramic">
                        <ArrowDownToLine className="w-3 h-3" />
                        放回牌底
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-elevated/95 border border-emerald-border text-emerald-ink text-hud font-semibold flex items-center gap-1 shadow-ceramic">
                        <Check className="w-3 h-3" />
                        保留
                      </span>
                    )}
                  </div>

                  {/* 选定遮罩 */}
                  {isSelected && (
                    <div className="absolute inset-0 bg-amber-soft/75 flex flex-col items-center justify-center pointer-events-none p-3 text-center">
                      <div className="w-11 h-11 rounded-panel bg-amber text-fg-on-amber flex items-center justify-center mb-1.5 shadow-float">
                        <ArrowDownToLine className="w-5 h-5" />
                      </div>
                      <span className="text-caption font-semibold text-amber-ink bg-elevated/95 px-2.5 py-0.5 rounded-full border border-amber-border shadow-ceramic">
                        放回牌组底
                      </span>
                    </div>
                  )}

                  {/* 底部简明信息条 */}
                  <div className="absolute bottom-0 inset-x-0 p-2 bg-elevated/95 border-t border-hairline-primary flex flex-col justify-end text-left pointer-events-none">
                    <div className="text-caption font-semibold text-fg truncate">
                      {cardDef?.name || card.cardNumber}
                    </div>
                    <div className="flex items-center justify-between text-hud text-fg-muted mt-0.5 font-num">
                      <span className="font-sans">{formatCardType(cardDef?.cardType || 'ROLE')}</span>
                      <span className="text-amber-ink font-semibold">费用 {cardDef?.cost ?? 0}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 悬停卡牌效果速览或调度建议 */}
          <div className="p-3 rounded-panel bg-sunken border border-hairline-subtle text-caption text-fg-muted flex items-start gap-2.5 min-h-16">
            <Info className="w-4 h-4 text-cobalt-ink shrink-0 mt-0.5" />
            {hoveredDef ? (
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-fg font-semibold">
                  <span>{hoveredDef.name}</span>
                  <span className="font-num text-hud text-amber-ink">{hoveredDef.cost}费</span>
                  {hoveredDef.basePP !== undefined && (
                    <span className="font-num text-hud text-cobalt-ink">
                      PP {hoveredDef.basePP} / DP {hoveredDef.baseDP ?? 0}
                    </span>
                  )}
                </div>
                <CardRulesText text={hoveredDef.rulesText} className="text-hud" />
              </div>
            ) : (
              <div className="leading-relaxed">
                <strong className="text-fg">战术调度建议：</strong>
                若起手高费卡牌较多或缺少 1~2 费角色卡，建议勾选高费卡牌放回牌组底；悬停手牌可预览完整效果（按 Enter 快速确认）。
              </div>
            )}
          </div>
        </div>

        {/* 底部操作决策栏 */}
        <div className="px-5 py-4 border-t border-hairline-primary bg-surface-2 flex flex-wrap items-center justify-between gap-3">
          <div className="text-caption text-fg-muted">
            {replaceCount === 0 ? (
              <span>当前未选择任何手牌，点击右侧将保留全部初始手牌</span>
            ) : (
              <span>
                将放回 <strong className="text-amber-ink font-num">{replaceCount}</strong> 张，从牌组顶重抽{' '}
                <strong className="text-cobalt-ink font-num">{replaceCount}</strong> 张并洗牌
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <Button variant="secondary" size="md" onClick={handleKeepAll}>
              <Check className="w-4 h-4 text-emerald-ink" />
              <span>保留全部手牌</span>
            </Button>

            <Button
              variant="cobalt"
              size="md"
              onClick={handleConfirmMulligan}
              disabled={replaceCount === 0}
            >
              <RefreshCw className="w-4 h-4" />
              <span>确认调度 ({replaceCount} 张)</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
});

MulliganModal.displayName = 'MulliganModal';
