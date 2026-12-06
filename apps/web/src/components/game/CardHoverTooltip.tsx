'use client';

import React, { useEffect, useState } from 'react';
import { CardInstance, CardType } from '@zhanshuang/shared';
import { isCardApproximatelyImplemented } from '@zhanshuang/game-rules';
import { findCardByNumberOrId, formatCardType, getAttributeDisplay } from '@/lib/cards-data';
import { getCardThumbnailUrl, getCardFullImageUrl, handleThumbnailError } from '@/lib/card-image';
import { formatBonus, formatCardModifiers, formatCardProhibitions, getDisplayStats } from '@/lib/card-stats';
import { HudBrackets } from '@/components/ui';
import { CardRulesText } from './CardRulesText';

interface CardHoverTooltipProps {
  card: CardInstance | null;
  suppressed?: boolean;
}

type Point = { x: number; y: number };

/**
 * 仅在有卡牌悬停时监听鼠标位置，并以 requestAnimationFrame 节流。
 * (位置状态收敛在浮窗组件内部，避免整张对局桌面随鼠标移动反复重渲染)
 */
function useCursorPosition(active: boolean): Point | null {
  const [position, setPosition] = useState<Point | null>(null);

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
  if (posY < 52) {
    posY = 52;
  }

  return {
    left: `${posX}px`,
    top: `${posY}px`,
  };
}

export const CardHoverTooltip: React.FC<CardHoverTooltipProps> = ({
  card,
  suppressed = false,
}) => {
  const [delayedCard, setDelayedCard] = useState<CardInstance | null>(null);

  useEffect(() => {
    if (!card || suppressed) {
      setDelayedCard(null);
      return;
    }
    const timer = setTimeout(() => {
      setDelayedCard(card);
    }, 150);
    return () => clearTimeout(timer);
  }, [card, suppressed]);

  const activeCard = suppressed ? null : delayedCard;
  const position = useCursorPosition(Boolean(activeCard));
  if (!activeCard) return null;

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

  const tooltipStyle = computeTooltipStyle(position);

  return (
    <div
      className="fixed z-50 pointer-events-none select-none w-80 max-w-sm border border-teal-400/70 bg-ink-950/95 backdrop-blur-md shadow-overlay p-3.5 text-caption animate-in fade-in duration-fast flex flex-col gap-2.5"
      style={tooltipStyle}
    >
      <HudBrackets size="sm" color="teal" />

      {/* 头部：卡名、卡号、费用、属性 */}
      <div className="flex items-start justify-between gap-2 border-b border-line pb-2">
        <div className="flex-1 min-w-0">
          <div className="text-hud font-num text-teal-400 flex items-center gap-1.5 flex-wrap">
            <span>{activeCard.cardNumber || cardDef?.cardNumber}</span>
            <span className="text-fg-disabled">/</span>
            <span className="text-fg-muted font-sans">
              {formatCardType(cardDef?.cardType || CardType.ROLE)}
            </span>
            {isCardApproximatelyImplemented(activeCard.cardNumber || cardDef?.cardNumber, cardDef?.rulesText) && (
              <span className="px-1 py-px bg-gold-300/15 border border-gold-300/50 text-gold-300 font-sans font-semibold">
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
            <span className={`px-1.5 py-0.5 border text-hud font-medium ${attrMeta.tagColor}`}>
              {attrMeta.badgeText}
            </span>
          )}
          <span className="px-2 py-0.5 bg-gold-300/15 border border-gold-300/50 text-gold-300 font-num tabular-nums font-bold text-hud">
            {cardDef?.cost ?? 0}费
          </span>
        </div>
      </div>

      {/* 中部：微型卡图预览与战斗力数据 */}
      <div className="flex items-center gap-3">
        <div className="w-16 h-22 rounded-card overflow-hidden border border-line-strong bg-ink-900 flex-shrink-0 relative">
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
            <div className="grid grid-cols-2 gap-1.5 bg-ink-900 p-1.5 border border-line">
              <div className="flex flex-col">
                <span className="text-hud text-fg-muted">攻击力 PP</span>
                <span
                  className={`text-caption font-num tabular-nums font-bold ${
                    ppBonus > 0 ? 'text-teal-400' : ppBonus < 0 ? 'text-crimson-400' : 'text-fg'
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
                    dpBonus > 0 ? 'text-gold-300' : dpBonus < 0 ? 'text-crimson-400' : 'text-fg'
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
                  className="px-1.5 py-px bg-ink-850 text-fg-secondary text-hud border border-line"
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
                  className="px-1.5 py-px bg-teal-400/15 text-teal-400 text-hud border border-teal-400/40 font-semibold"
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
                  className="px-1.5 py-px bg-crimson-500/15 text-crimson-400 text-hud border border-crimson-500/40 font-semibold"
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
        <div className="bg-ink-900/90 px-2 py-1.5 border border-teal-400/35 flex flex-wrap gap-1">
          {activeModifiers.map((tag, i) => (
            <span
              key={i}
              className="px-1.5 py-px bg-teal-400/10 text-teal-400 text-hud font-num border border-teal-400/30"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* 下部：效果规则文本 */}
      <div className="bg-ink-900 p-2.5 border border-line text-hud max-h-40 overflow-y-auto">
        <CardRulesText text={cardDef?.rulesText} emptyText="通常卡牌，无特殊效果记述" />
      </div>

      {/* 底部：状态 */}
      <div className="flex items-center justify-between text-hud text-fg-muted pt-0.5 border-t border-line">
        <span className="truncate max-w-44">{cardDef?.flavorText || '战双帕弥什 TCG'}</span>
        {activeCard.isReady !== undefined && (
          <span className={`font-medium shrink-0 ${activeCard.isReady ? 'text-success' : 'text-gold-300'}`}>
            {activeCard.isReady ? '竖直 · READY' : '横置 · REST'}
          </span>
        )}
      </div>
    </div>
  );
};
