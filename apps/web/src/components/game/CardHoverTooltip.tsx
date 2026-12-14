'use client';

import React, { useEffect, useState } from 'react';
import { CardInstance, CardType } from '@zhanshuang/shared';
import { isCardApproximatelyImplemented } from '@zhanshuang/game-rules';
import { findCardByNumberOrId, formatCardType, getAttributeDisplay } from '@/lib/cards-data';
import { getCardThumbnailUrl, getCardFullImageUrl, handleThumbnailError } from '@/lib/card-image';
import { formatBonus, formatCardModifiers, formatCardProhibitions, getDisplayStats } from '@/lib/card-stats';
import { CardRulesText } from './CardRulesText';

interface CardHoverTooltipProps {
  card: CardInstance | null;
  suppressed?: boolean;
  initialPosition?: Point | null;
  delayMs?: number;
}

type Point = { x: number; y: number };

/**
 * 仅在有卡牌悬停时监听鼠标位置，并以 requestAnimationFrame 节流。
 * (位置状态收敛在浮窗组件内部，避免整张对局桌面随鼠标移动反复重渲染)
 */
function useCursorPosition(active: boolean, initialPosition?: Point | null): Point | null {
  const [position, setPosition] = useState<Point | null>(initialPosition ?? null);

  useEffect(() => {
    if (!active) {
      setPosition(null);
      return;
    }
    if (initialPosition) {
      setPosition(initialPosition);
    }
  }, [active, initialPosition]);

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let latest: Point | null = null;
    const handleMouseMove = (e: MouseEvent) => {
      latest = { x: e.clientX, y: e.clientY };
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          setPosition(latest);
        });
      }
    };
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [active]);

  return position;
}

function computeTooltipStyle(position: Point | null): React.CSSProperties {
  if (!position) {
    return {
      right: '16px',
      top: '56px',
    };
  }

  const { x, y } = position;
  const tooltipWidth = 320;
  const tooltipHeight = 440;
  const winWidth = typeof window !== 'undefined' ? window.innerWidth : 1920;
  const winHeight = typeof window !== 'undefined' ? window.innerHeight : 1080;
  const margin = 16;

  // 默认贴在指针右侧，右侧不足时切换到指针左侧，避免直接压在手牌与按钮上
  let posX = x + 22;
  if (posX + tooltipWidth > winWidth - margin) {
    posX = Math.max(margin, x - tooltipWidth - 22);
  }

  // 下半区悬停时优先向上展开，避免遮挡手牌扇区与底部控制台
  let posY = y > winHeight * 0.52 ? y - tooltipHeight - 14 : y - 40;
  if (posY + tooltipHeight > winHeight - margin) {
    posY = Math.max(margin, winHeight - tooltipHeight - margin);
  }
  posY = Math.max(margin, posY);

  return {
    left: `${posX}px`,
    top: `${posY}px`,
    maxHeight: `${Math.max(0, winHeight - posY - margin)}px`,
    maxWidth: `${Math.max(0, winWidth - margin * 2)}px`,
    overflow: 'hidden',
  };
}

export const CardHoverTooltip: React.FC<CardHoverTooltipProps> = ({
  card,
  suppressed = false,
  initialPosition = null,
  delayMs = 150,
}) => {
  const [delayedCard, setDelayedCard] = useState<CardInstance | null>(null);

  useEffect(() => {
    if (!card || suppressed) {
      setDelayedCard(null);
      return;
    }
    if (delayMs <= 0) {
      setDelayedCard(card);
      return;
    }
    const timer = setTimeout(() => {
      setDelayedCard(card);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [card, suppressed, delayMs]);

  const activeCard = suppressed || !card
    ? null
    : delayMs <= 0 || delayedCard?.instanceId === card.instanceId ? card : null;
  const position = useCursorPosition(Boolean(card) && !suppressed, initialPosition);
  if (!activeCard) return null;

  const tooltipStyle = computeTooltipStyle(position);

  if (activeCard.cardNumber === 'HIDDEN_COST') {
    return (
      <div
        className="fixed z-50 pointer-events-none select-none w-72 rounded-panel border border-airborne/60 bg-elevated shadow-float p-3.5 text-caption space-y-1.5"
        style={tooltipStyle}
      >
        <div className="flex items-center justify-between gap-2 border-b border-hairline-subtle pb-1.5">
          <span className="font-sans font-bold text-fg">暗费卡牌（背面竖直）</span>
          <span className="px-1.5 py-px rounded-xs bg-sunken border border-airborne/50 text-airborne text-hud font-semibold">
            暗费 · HIDDEN
          </span>
        </div>
        <p className="text-hud text-fg-secondary leading-relaxed">
          对方费用区未公开的暗费卡牌（规则 3.6.3.b.2）。可支付 1 点通用费用。
        </p>
      </div>
    );
  }

  const cardDef = findCardByNumberOrId(activeCard.cardNumber || activeCard.cardId);
  const fullImgSrc = getCardFullImageUrl(activeCard.imageUrl, activeCard.cardNumber);
  const cardImgSrc = getCardThumbnailUrl(activeCard.imageUrl, activeCard.cardNumber);

  const { pp: totalPP, dp: totalDP, ppBonus, dpBonus } = getDisplayStats(activeCard, cardDef);
  const displayTraits = activeCard.effectiveTraits ?? cardDef?.traits ?? [];
  const activeModifiers = formatCardModifiers(activeCard);
  const activeProhibitions = formatCardProhibitions(activeCard);
  const attrMeta = cardDef?.attribute
    ? getAttributeDisplay(cardDef.attribute, cardDef.attributeName)
    : null;
  const costBadgeLabel =
    activeCard.zone === 'COST'
      ? !activeCard.isFaceUp
        ? '暗费 · 仅己方可见'
        : activeCard.isReady
        ? '可用明费 · READY'
        : '已横置明费 · REST'
      : activeCard.isReady
      ? '竖直 · READY'
      : '横置 · REST';

  return (
    <div
      role="tooltip"
      className="fixed z-50 pointer-events-none select-none w-80 max-w-sm rounded-panel border border-cobalt-border bg-elevated shadow-float p-3.5 text-caption flex flex-col gap-2.5"
      style={tooltipStyle}
    >
      {/* 头部：卡名、卡号、费用、属性 */}
      <div className="flex items-start justify-between gap-2 border-b border-hairline-primary pb-2">
        <div className="flex-1 min-w-0">
          <div className="text-hud font-num text-cobalt-ink flex items-center gap-1.5 flex-wrap">
            <span>{activeCard.cardNumber || cardDef?.cardNumber}</span>
            <span className="text-fg-disabled">/</span>
            <span className="text-fg-muted font-sans">
              {formatCardType(cardDef?.cardType || CardType.ROLE)}
            </span>
            {isCardApproximatelyImplemented(activeCard.cardNumber || cardDef?.cardNumber, cardDef?.rulesText) && (
              <span className="px-1.5 py-px rounded-xs bg-amber-soft border border-amber-border text-amber-ink font-sans font-semibold">
                近似效果
              </span>
            )}
          </div>
          <h4 className="text-body-sm font-semibold text-fg truncate mt-0.5">
            {cardDef?.name || activeCard.cardNumber}
          </h4>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {attrMeta && (
            <span className={`px-1.5 py-0.5 rounded-xs border text-hud font-medium ${attrMeta.tagColor}`}>
              {attrMeta.badgeText}
            </span>
          )}
          <span className="px-2 py-0.5 rounded-xs bg-amber-soft border border-amber-border text-amber-ink font-num tabular-nums font-bold text-hud">
            {cardDef?.cost ?? 0}费
          </span>
        </div>
      </div>

      {/* 中部：微型卡图预览与战斗力数据 */}
      <div className="flex items-center gap-3">
        <div className="w-20 h-28 rounded-card overflow-hidden border border-hairline-primary bg-sunken flex-shrink-0 relative shadow-card-physical">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={cardImgSrc}
            src={cardImgSrc}
            alt={cardDef?.name || activeCard.cardNumber}
            className="w-full h-full object-cover"
            onError={(e) => handleThumbnailError(e, fullImgSrc)}
          />
        </div>

        <div className="flex-1 flex flex-col justify-center gap-1.5">
          {cardDef?.cardType === CardType.ROLE && (
            <div className="grid grid-cols-2 gap-1.5 rounded-sm bg-sunken p-1.5 border border-hairline-subtle">
              <div className="flex flex-col">
                <span className="text-hud text-fg-muted">攻击力 PP</span>
                <span
                  className={`text-body-sm font-num tabular-nums font-bold ${
                    ppBonus > 0 ? 'text-emerald-ink' : ppBonus < 0 ? 'text-vermilion-ink' : 'text-fg'
                  }`}
                >
                  {totalPP}
                  {formatBonus(ppBonus)}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-hud text-fg-muted">破坏力 DP</span>
                <span
                  className={`text-caption font-num tabular-nums font-bold ${
                    dpBonus > 0 ? 'text-amber-ink' : dpBonus < 0 ? 'text-vermilion-ink' : 'text-fg'
                  }`}
                >
                  {totalDP}
                  {formatBonus(dpBonus)}
                </span>
              </div>
            </div>
          )}

          {displayTraits.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {displayTraits.map((trait, i) => (
                <span
                  key={i}
                  className="px-1.5 py-px rounded-xs bg-surface-2 text-fg-secondary text-hud border border-hairline-primary"
                >
                  &lt;{trait}&gt;
                </span>
              ))}
            </div>
          )}

          {activeCard.effectiveKeywords && activeCard.effectiveKeywords.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {activeCard.effectiveKeywords.map((kw, i) => (
                <span
                  key={i}
                  className="px-1.5 py-px rounded-xs bg-cobalt-soft text-cobalt-ink text-hud border border-cobalt-border font-semibold"
                >
                  【{kw}】
                </span>
              ))}
            </div>
          )}

          {activeProhibitions.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {activeProhibitions.map((label, i) => (
                <span
                  key={i}
                  className="px-1.5 py-px rounded-xs bg-vermilion-soft text-vermilion-ink text-hud border border-vermilion-border font-semibold"
                >
                  {label}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 生效中的持续效果修改器 (8.9) */}
      {activeModifiers.length > 0 && (
        <div className="rounded-sm bg-cobalt-soft px-2 py-1.5 border border-cobalt-border flex flex-wrap gap-1">
          {activeModifiers.map((tag, i) => (
            <span
              key={i}
              className="px-1.5 py-px rounded-xs bg-surface text-cobalt-ink text-hud font-num border border-cobalt-border"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* 下部：效果规则文本 */}
      <div className="text-caption leading-relaxed min-h-0 overflow-hidden">
        <CardRulesText text={cardDef?.rulesText} emptyText="通常卡牌，无特殊效果记述" />
      </div>

      {/* 底部：状态 */}
      <div className="flex items-center justify-between text-hud text-fg-muted pt-2 border-t border-hairline-subtle">
        <span className="truncate max-w-44">{cardDef?.flavorText || '战双帕弥什 TCG'}</span>
        {activeCard.isReady !== undefined && (
          <span
            className={`font-medium shrink-0 ${
              activeCard.zone === 'COST' && !activeCard.isFaceUp
                ? 'text-airborne'
                : activeCard.isReady
                ? 'text-emerald-ink'
                : 'text-amber-ink'
            }`}
          >
            {costBadgeLabel}
          </span>
        )}
      </div>
    </div>
  );
};
