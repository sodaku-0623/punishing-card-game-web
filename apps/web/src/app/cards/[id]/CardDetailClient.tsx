'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import '@/styles/collection.css';
import { CardRulesText } from '@/components/game/CardRulesText';
import { useRouteId } from '@/lib/route-id';
import { isCardApproximatelyImplemented } from '@zhanshuang/game-rules';
import {
  ALL_OFFICIAL_CARDS,
  findCardByNumberOrId,
  getCardVariants,
  getCardSeries,
  getRelatedCards,
  formatCardType,
  getAttributeDisplay,
} from '@/lib/cards-data';
import {
  getCardThumbnailUrl,
  getCardFullImageUrl,
  handleThumbnailError,
  handleFullImageError,
} from '@/lib/card-image';
import { copyText } from '@/lib/clipboard';
import {
  buildCardDetailUrl,
  clearPendingCardsBrowserReturn,
  isCardsRoutePath,
  normalizeCardsReturnQuery,
  readCardsBrowserReturnSnapshot,
  serializeCardsBrowserState,
} from '@/lib/cards-browser-state';
import {
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Layers,
  BookOpen,
  ZoomIn,
  Copy,
  Check,
  Info,
  ArrowLeft,
} from 'lucide-react';
import {
  AppShell,
  Button,
  Badge,
  Dialog,
} from '@/components/ui';

export default function CardDetailPage({
  initialVariantKey = null, initialFromQuery = '',
}: { initialVariantKey?: string | null; initialFromQuery?: string }) {
  const cardId = useRouteId();
  const [variantParam, setVariantParam] = useState<string | null>(initialVariantKey);
  const [fromParamQuery, setFromParamQuery] = useState(() => normalizeCardsReturnQuery(initialFromQuery));
  const [fallbackReturnQuery, setFallbackReturnQuery] = useState('');

  // 静态导出下查询参数只在客户端可见；挂载或切换卡牌后从地址栏补读 variant / from
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setVariantParam(params.get('variant'));
    setFromParamQuery(normalizeCardsReturnQuery(params.get('from')));
  }, [cardId]);

  useEffect(() => {
    if (fromParamQuery) {
      setFallbackReturnQuery('');
      return;
    }
    const snapshot = readCardsBrowserReturnSnapshot();
    if (snapshot?.pendingDetailReturn) {
      setFallbackReturnQuery(serializeCardsBrowserState(snapshot.state).toString());
    } else {
      setFallbackReturnQuery('');
    }
  }, [fromParamQuery]);

  // 若离开 /cards 体系路由（如点击「前往构筑」或导航到其他模块），清除遗留的图鉴返回快照
  useEffect(() => {
    return () => {
      if (typeof window === 'undefined') return;
      window.setTimeout(() => {
        if (!isCardsRoutePath(window.location.pathname)) {
          clearPendingCardsBrowserReturn();
        }
      }, 0);
    };
  }, []);

  const effectiveReturnQuery = fromParamQuery || fallbackReturnQuery;
  const backHref = effectiveReturnQuery ? `/cards?${effectiveReturnQuery}` : '/cards';

  const card = useMemo(() => findCardByNumberOrId(cardId), [cardId]);
  const variants = useMemo(() => (card ? getCardVariants(card.cardNumber) : []), [card]);
  const requestedIndex = variantParam ? variants.findIndex((v) => v.key === variantParam) : 0;
  const selectedVariantIndex = requestedIndex >= 0 ? requestedIndex : 0;
  const currentVariant = variants[selectedVariantIndex];

  const [isZoomOpen, setIsZoomOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const { prevCard, nextCard } = useMemo(() => {
    if (!card) return { prevCard: null, nextCard: null };
    const currentIndex = ALL_OFFICIAL_CARDS.findIndex(
      (c) => c.cardNumber === card.cardNumber,
    );
    return {
      prevCard: currentIndex > 0 ? ALL_OFFICIAL_CARDS[currentIndex - 1] : null,
      nextCard:
        currentIndex < ALL_OFFICIAL_CARDS.length - 1
          ? ALL_OFFICIAL_CARDS[currentIndex + 1]
          : null,
    };
  }, [card]);

  const relatedCards = useMemo(() => (card ? getRelatedCards(card) : []), [card]);

  if (!card) {
    return (
      <AppShell className="flex flex-col items-center justify-center py-24 text-center">
        <Info className="w-12 h-12 text-vermilion-ink mb-4" />
        <h1 className="text-title font-bold text-fg mb-2">卡牌档案未检出</h1>
        <p className="text-body-sm text-fg-secondary max-w-md mb-6">
          没有找到卡号为{' '}
          <code className="font-num text-cobalt-ink">{cardId}</code> 的卡牌资料。
        </p>
        <Link href={backHref} className="collection-link">
          <ArrowLeft size={16} /> 返回卡牌图鉴
        </Link>
      </AppShell>
    );
  }

  const activeImage = getCardFullImageUrl(
    variants[selectedVariantIndex]?.imageUrl || card.imageUrl,
    card.cardNumber,
  );
  const packageName = currentVariant?.packageName || card.packageName || getCardSeries(card.cardNumber);
  const attrBadge = getAttributeDisplay(card.attribute, card.attributeName);

  const selectVariant = (key: string) => {
    setVariantParam(key);
    const params = new URLSearchParams();
    params.set('variant', key);
    if (effectiveReturnQuery) params.set('from', effectiveReturnQuery);
    window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
  };

  const copyCardCode = async () => {
    if (!(await copyText(`${card.cardNumber} ${card.name}`))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <AppShell className="space-y-5">
      <nav aria-label="卡牌导航" className="flex justify-between items-center gap-2 flex-wrap">
        <Link href={backHref} className="collection-link"><ArrowLeft size={16} />返回卡牌图鉴</Link>
        <div className="flex gap-2 font-mono">
          {prevCard && (
            <Link
              aria-label={`上一张 ${prevCard.cardNumber}`}
              href={buildCardDetailUrl(prevCard.cardNumber, { returnQuery: effectiveReturnQuery })}
              className="collection-link"
            >
              <ChevronLeft size={16} />{prevCard.cardNumber}
            </Link>
          )}
          {nextCard && (
            <Link
              aria-label={`下一张 ${nextCard.cardNumber}`}
              href={buildCardDetailUrl(nextCard.cardNumber, { returnQuery: effectiveReturnQuery })}
              className="collection-link"
            >
              {nextCard.cardNumber}<ChevronRight size={16} />
            </Link>
          )}
        </div>
      </nav>

      <article className="card-focus rounded-dialog overflow-hidden bg-surface shadow-ceramic border border-hairline-subtle">
        <div className="art-orbit flex flex-col items-center justify-center py-7 px-5 gap-4">
          <button
            type="button" aria-label="全屏检视卡牌原图"
            className="card-focus-art cursor-zoom-in"
            onClick={() => setIsZoomOpen(true)}
          >
            <img
              key={activeImage} src={activeImage} alt={card.name}
              className="w-full h-full object-contain rounded-panel shadow-float"
              onError={(e) => handleFullImageError(e, card.cardNumber)}
            />
          </button>
          <button type="button" className="collection-link" onClick={() => setIsZoomOpen(true)}>
            <ZoomIn size={16} /> 查看大图
          </button>
          {variants.length > 1 && (
            <nav aria-label="切换卡面" className="flex flex-wrap gap-2 justify-center">
              {variants.map((variant, index) => (
                <button
                  key={variant.key}
                  type="button"
                  onClick={() => selectVariant(variant.key)}
                  aria-current={index === selectedVariantIndex ? 'true' : undefined}
                  title={variant.name}
                  className={`inline-flex items-center gap-2 p-1.5 pr-3 bg-surface border rounded-panel text-label-sm hover:border-cobalt ${
                    index === selectedVariantIndex ? 'text-cobalt-ink border-cobalt ring-1 ring-cobalt' : 'border-hairline-primary text-fg-secondary'
                  }`}
                >
                  <img
                    src={getCardThumbnailUrl(variant.imageUrl, card.cardNumber)}
                    onError={(e) => handleThumbnailError(e, variant.imageUrl)}
                    className="w-7 aspect-card rounded-xs" alt=""
                  />
                  {variant.star > 0 && <Sparkles size={12} />}
                  {variant.badge || variant.name}
                </button>
              ))}
            </nav>
          )}
        </div>

        <div className="p-5 md:p-8 space-y-5 min-w-0">
          <div className="flex gap-2 items-center flex-wrap text-caption">
            <span className="text-cobalt-ink font-mono font-semibold">{card.cardNumber}</span>
            <span className="text-fg-muted">{packageName}</span>
          </div>
          <h1 className="font-bold text-display-lg md:text-display tracking-tight">{card.name}</h1>
          <div className="flex gap-2 flex-wrap items-center">
            <span className={`rounded-full py-1 px-2.5 text-label-sm border ${attrBadge.tagColor}`}>{attrBadge.fullName}</span>
            <Badge variant="neutral">{formatCardType(card.cardType, card.isInstant)}</Badge>
            {card.isInstant && <Badge variant="amber">瞬时</Badge>}
            {card.signalOrb && <Badge variant="neutral">{{ RED: '红', BLUE: '蓝', YELLOW: '黄' }[card.signalOrb]}色信号球</Badge>}
            {isCardApproximatelyImplemented(card.cardNumber, card.rulesText) ? (
              <Badge variant="amber">近似效果</Badge>
            ) : (
              <Badge variant="emerald" dot>精确实现</Badge>
            )}
          </div>
          <dl className="grid grid-cols-3 divide-x divide-hairline-primary rounded-panel bg-surface-2 py-4 text-center">
            {[
              ['费用', card.cost, 'text-cobalt-ink'],
              ['基础 PP', card.basePP ?? '—', 'text-fg'],
              ['基础 DP', card.baseDP ?? '—', 'text-vermilion-ink'],
            ].map(([label, value, tone]) => (
              <div key={label}>
                <dt className="text-caption text-fg-secondary mb-1">{label}</dt>
                <dd className={`font-mono text-stat font-semibold ${tone}`}>{value}</dd>
              </div>
            ))}
          </dl>

          <section className="space-y-3">
            <h2 className="flex items-center gap-2 font-semibold text-title-sm"><BookOpen size={17} /> 卡牌效果</h2>
            <CardRulesText text={card.rulesText} className="text-body" />
            {card.traits.length > 0 && (
              <div className="flex gap-1.5 flex-wrap">
                {card.traits.map((trait) => (
                  <Link key={trait} href={`/cards?q=${encodeURIComponent(trait)}`}
                    className="text-label-sm rounded-full bg-cobalt-soft text-cobalt-ink px-3 py-1 hover:underline">
                    {trait}
                  </Link>
                ))}
              </div>
            )}
            {card.flavorText && card.flavorText !== packageName && (
              <blockquote className="text-body-sm italic text-fg-muted">{card.flavorText}</blockquote>
            )}
          </section>

          <p className="flex items-start gap-2 border-t border-hairline-subtle pt-4 text-fg-secondary text-body-sm">
            <Info size={16} className="shrink-0 mt-0.5" />
            根据规则 5.1，同一编号的卡牌最多放入 4 张，原画和异画合并计数。
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <Button variant="secondary" onClick={copyCardCode}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? '已复制卡号' : '复制卡号'}
            </Button>
            <Link href="/decks" className="collection-link"><Layers size={16} />前往构筑</Link>
          </div>
        </div>
      </article>

      {relatedCards.length > 0 && (
        <section aria-label="关联卡牌" className="space-y-3 pt-3">
          <h2 className="text-title font-semibold">关联卡牌 <span className="text-caption text-fg-muted font-mono">RELATED FORMS</span></h2>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
            {relatedCards.map((related) => (
              <Link
                key={related.id}
                href={buildCardDetailUrl(related.cardNumber, { returnQuery: effectiveReturnQuery })}
                className="flex items-center gap-3 p-2.5 rounded-panel bg-surface border border-hairline-subtle hover:border-cobalt-border"
              >
                <img
                  src={getCardThumbnailUrl(related.imageUrl, related.cardNumber)}
                  alt="" loading="lazy" className="w-12 aspect-card rounded-sm"
                  onError={(e) => handleThumbnailError(e, related.imageUrl || `/cards/${related.cardNumber}.png`)}
                />
                <div className="min-w-0 text-label-sm">
                  <p className="font-mono text-caption text-cobalt-ink">{related.cardNumber}</p>
                  <p className="font-semibold truncate">{related.name}</p>
                  <p className="text-fg-muted truncate">{related.cost} 费 · {related.basePP !== undefined ? `${related.basePP} PP` : formatCardType(related.cardType, related.isInstant)}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 全屏放大检视弹窗 */}
      <Dialog
        open={isZoomOpen}
        onClose={() => setIsZoomOpen(false)}
        title={`${card.cardNumber} · ${card.name}`}
        subtitle={currentVariant?.name || '卡牌原画'}
        size="lg"
        blurBackdrop
      >
        <div className="flex flex-col items-center">
          <img
            key={activeImage}
            src={activeImage}
            alt={card.name}
            className="w-full max-w-md aspect-card object-contain rounded-panel border border-hairline-primary bg-sunken"
            onError={(e) => handleFullImageError(e, card.cardNumber)}
          />
        </div>
      </Dialog>
    </AppShell>
  );
}
