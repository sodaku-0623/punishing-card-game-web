'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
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
  Panel,
  Dialog,
  HudRule,
} from '@/components/ui';

export default function CardDetailPage() {
  const searchParams = useSearchParams();
  const variantParam = searchParams.get('variant');
  const cardId = useRouteId();

  const fromParamQuery = useMemo(
    () => normalizeCardsReturnQuery(searchParams.get('from')),
    [searchParams],
  );
  const [fallbackReturnQuery, setFallbackReturnQuery] = useState('');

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
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);

  useEffect(() => {
    if (variantParam && variants.length > 0) {
      const idx = variants.findIndex(
        (v) => v.key === variantParam || v.imageUrl.includes(variantParam),
      );
      if (idx >= 0) {
        setSelectedVariantIndex(idx);
      }
    }
  }, [variantParam, variants]);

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
        <Info className="w-12 h-12 text-crimson-400 mb-4" />
        <h1 className="text-title font-bold text-fg mb-2">卡牌档案未检出</h1>
        <p className="text-body-sm text-fg-secondary max-w-md mb-6">
          无法在空中花园数据库中找到编号或标识为{' '}
          <code className="font-num text-teal-400">{cardId}</code> 的卡牌资料。
        </p>
        <Link href={backHref}>
          <Button variant="secondary" size="md">
            <ArrowLeft className="w-4 h-4" />
            <span>返回卡牌图鉴总览</span>
          </Button>
        </Link>
      </AppShell>
    );
  }

  const activeImage = getCardFullImageUrl(
    variants[selectedVariantIndex]?.imageUrl || card.imageUrl,
    card.cardNumber,
  );
  const packageName = card.packageName || card.flavorText || getCardSeries(card.cardNumber);
  const attrBadge = getAttributeDisplay(card.attribute, card.attributeName);

  const copyCardCode = async () => {
    if (!(await copyText(`${card.cardNumber} ${card.name}`))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const renderRulesText = (text: string) => {
    const lines = text.split('\n');
    return (
      <div className="space-y-2.5 text-body leading-relaxed text-fg-secondary">
        {lines.map((line, idx) => {
          const parts = line.split(/(【[^】]+】|《[^》]+》|\[费用\d+\]|<[^>]+>)/g);
          return (
            <p key={idx}>
              {parts.map((part, pIdx) => {
                if (part.startsWith('【升变')) {
                  return (
                    <span
                      key={pIdx}
                      className="inline-block rounded-xs px-1.5 py-0.5 mx-0.5 bg-vermilion-soft text-vermilion-ink font-semibold border border-vermilion-border text-label-sm leading-none"
                    >
                      {part}
                    </span>
                  );
                }
                if (part.startsWith('【出】') || part.startsWith('【永】')) {
                  return (
                    <span
                      key={pIdx}
                      className="inline-block rounded-xs px-1.5 py-0.5 mx-0.5 bg-cobalt-soft text-cobalt-ink font-semibold border border-cobalt-border text-label-sm leading-none"
                    >
                      {part}
                    </span>
                  );
                }
                if (part.startsWith('【起】') || part.startsWith('【瞬时')) {
                  return (
                    <span
                      key={pIdx}
                      className="inline-block rounded-xs px-1.5 py-0.5 mx-0.5 bg-amber-soft text-amber-ink font-semibold border border-amber-border text-label-sm leading-none"
                    >
                      {part}
                    </span>
                  );
                }
                if (part.startsWith('【自】') || part.startsWith('【充能自】') || part.startsWith('【协战')) {
                  return (
                    <span
                      key={pIdx}
                      className="inline-block rounded-xs px-1.5 py-0.5 mx-0.5 bg-emerald-soft text-emerald-ink font-semibold border border-emerald-border text-label-sm leading-none"
                    >
                      {part}
                    </span>
                  );
                }
                if (part.startsWith('《') && part.endsWith('》')) {
                  return (
                    <span key={pIdx} className="text-fg font-semibold">
                      {part}
                    </span>
                  );
                }
                if (part.startsWith('[费用')) {
                  return (
                    <span
                      key={pIdx}
                      className="inline-block rounded-xs px-1.5 py-0.5 mx-0.5 bg-amber-soft border border-amber-border text-amber-ink font-mono text-label-sm font-semibold leading-none"
                    >
                      {part}
                    </span>
                  );
                }
                if (part.startsWith('<') && part.endsWith('>')) {
                  return (
                    <span key={pIdx} className="text-cobalt-ink underline underline-offset-2">
                      {part}
                    </span>
                  );
                }
                return part;
              })}
            </p>
          );
        })}
      </div>
    );
  };

  return (
    <AppShell className="space-y-6">
      {/* 顶部面包屑与前后切换 */}
      <header className="border-b border-hairline-subtle pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2 text-label-sm text-fg-muted">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1 text-fg-secondary hover:text-cobalt-ink transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>返回卡牌图鉴</span>
          </Link>
          <span>/</span>
          <span className="font-mono text-cobalt-ink font-semibold">{card.cardNumber}</span>
          <span className="text-fg font-medium">{card.name}</span>
        </div>

        <div className="flex items-center gap-2">
          {prevCard && (
            <Link
              href={buildCardDetailUrl(prevCard.cardNumber, {
                returnQuery: effectiveReturnQuery,
              })}
            >
              <Button variant="secondary" size="sm" className="font-mono">
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>{prevCard.cardNumber}</span>
              </Button>
            </Link>
          )}
          {nextCard && (
            <Link
              href={buildCardDetailUrl(nextCard.cardNumber, {
                returnQuery: effectiveReturnQuery,
              })}
            >
              <Button variant="secondary" size="sm" className="font-mono">
                <span>{nextCard.cardNumber}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </Link>
          )}
        </div>
      </header>

      {/* 主检视区 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* 左侧粘性博物馆白瓷展台 */}
        <section className="lg:col-span-5 lg:sticky lg:top-24 flex flex-col items-center">
          <div className="group relative w-full max-w-sm p-4 rounded-dialog border border-hairline-primary bg-vitrine-grid shadow-ceramic">
            <div className="p-2 rounded-panel bg-surface border border-hairline-primary shadow-float">
              <div className="relative aspect-card w-full overflow-hidden rounded-sm bg-sunken">
                <img
                  key={activeImage}
                  src={activeImage}
                  alt={card.name}
                  className="w-full h-full object-cover transition-transform duration-slow ease-enter group-hover:scale-105"
                  onError={(e) => handleFullImageError(e, card.cardNumber)}
                />

                <button
                  type="button"
                  onClick={() => setIsZoomOpen(true)}
                  aria-label="全屏检视卡牌原图"
                  title="全屏检视卡牌原图"
                  className="absolute top-2.5 right-2.5 h-8 w-8 rounded-full bg-surface/92 backdrop-blur-md border border-hairline-primary text-fg shadow-xs inline-flex items-center justify-center opacity-85 group-hover:opacity-100 hover:border-cobalt transition-all cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>

                {variants.length > 1 && (
                  <div className="absolute top-2.5 left-2.5">
                    <Badge variant="amber">
                      <Sparkles className="w-3 h-3" />
                      <span>{variants[selectedVariantIndex]?.badge || '异画版本'}</span>
                    </Badge>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 异画形态切换 */}
          {variants.length > 1 && (
            <div className="mt-4 w-full max-w-sm space-y-2">
              <div className="font-mono text-eyebrow uppercase text-fg-muted flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-ink" />
                <span>卡面形态切换 · VARIANTS</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {variants.map((v, i) => (
                  <button
                    key={v.name}
                    type="button"
                    onClick={() => setSelectedVariantIndex(i)}
                    className={`h-8 px-2 rounded-sm border text-label-sm font-medium truncate transition-colors cursor-pointer ${
                      selectedVariantIndex === i
                        ? 'border-amber-border bg-amber-soft text-amber-ink font-semibold shadow-xs'
                        : 'border-hairline-primary bg-surface text-fg-secondary hover:text-fg hover:border-hairline-strong'
                    }`}
                  >
                    {v.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 快捷操作 */}
          <div className="mt-4 w-full max-w-sm grid grid-cols-2 gap-2.5">
            <Button variant="secondary" size="md" onClick={copyCardCode}>
              {copied ? <Check className="w-4 h-4 text-emerald" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? '已复制卡号' : '复制卡号'}</span>
            </Button>
            <Link href="/decks" className="w-full">
              <Button variant="primary" size="md" className="w-full">
                <Layers className="w-4 h-4" />
                <span>前往构筑</span>
              </Button>
            </Link>
          </div>
        </section>

        {/* 右侧档案数据与规则文本 */}
        <section className="lg:col-span-7 space-y-5">
          <div className="border-b border-hairline-subtle pb-5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="cobalt" className="font-mono">
                {card.cardNumber}
              </Badge>
              <span
                className={`inline-flex items-center h-6 px-2.5 rounded-full text-label-sm font-medium border ${attrBadge.color}`}
              >
                {attrBadge.badgeText}
              </span>
              <Badge variant="neutral">
                {formatCardType(card.cardType, card.isInstant)}
              </Badge>
              {card.isInstant && <Badge variant="amber">瞬时 INSTANT</Badge>}
              {card.signalOrb && (
                <Badge variant="neutral">{card.signalOrb} 信号球</Badge>
              )}
              {isCardApproximatelyImplemented(card.cardNumber, card.rulesText) ? (
                <Badge variant="amber">近似效果</Badge>
              ) : (
                <Badge variant="emerald" dot>精确规则实现</Badge>
              )}
            </div>

            <h1 className="font-display text-display-xl font-bold text-fg tracking-tight">{card.name}</h1>

            <div className="flex flex-wrap items-center justify-between gap-2 text-label-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-fg-muted">特征词条：</span>
                {card.traits.map((trait) => (
                  <Link
                    key={trait}
                    href={`/cards?q=${encodeURIComponent(trait)}`}
                    className="px-2.5 py-0.5 rounded-full border border-hairline-primary bg-surface-2 text-fg-secondary hover:border-cobalt-border hover:text-cobalt-ink transition-colors"
                  >
                    &lt;{trait}&gt;
                  </Link>
                ))}
              </div>
              <span className="text-fg-muted">
                收录系列：<strong className="text-fg font-semibold">{packageName}</strong>
              </span>
            </div>
          </div>

          {/* 3 列纯数值大卡 */}
          <div className="grid grid-cols-3 gap-3.5">
            <div className="rounded-panel border border-hairline-primary bg-surface p-4 shadow-ceramic">
              <div className="font-mono text-eyebrow uppercase text-fg-muted">COST 费用</div>
              <div className="font-mono tabular-nums text-stat md:text-display font-bold text-amber-ink mt-1">
                {card.cost}
              </div>
            </div>

            <div className="rounded-panel border border-hairline-primary bg-surface p-4 shadow-ceramic">
              <div className="font-mono text-eyebrow uppercase text-fg-muted">BASE PP</div>
              <div className="font-mono tabular-nums text-stat md:text-display font-bold text-fg mt-1">
                {card.basePP !== undefined ? card.basePP : '—'}
              </div>
            </div>

            <div className="rounded-panel border border-hairline-primary bg-surface p-4 shadow-ceramic">
              <div className="font-mono text-eyebrow uppercase text-fg-muted">BASE DP</div>
              <div className="font-mono tabular-nums text-stat md:text-display font-bold text-vermilion-ink mt-1">
                {card.baseDP !== undefined ? card.baseDP : '—'}
              </div>
            </div>
          </div>

          <Panel
            accentTop="cobalt"
            title="官方规则效果文本"
            eyebrow="RULES SPECIFICATIONS"
            headerRight={<BookOpen className="w-4 h-4 text-cobalt-ink" />}
          >
            {renderRulesText(card.rulesText)}
          </Panel>

          {card.flavorText && (
            <blockquote className="rounded-r-md border-l-2 border-cobalt bg-surface-2 px-4 py-3 text-body-sm italic text-fg-secondary">
              “{card.flavorText}”
            </blockquote>
          )}

          <div className="rounded-panel border border-hairline-subtle bg-surface-2 p-4 flex items-start gap-3 text-label-sm text-fg-secondary">
            <Info className="w-4 h-4 text-cobalt-ink shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-fg">《综合规则》5.1 同名卡牌投入限制</div>
              <p>
                本卡牌在 50 张标准卡组中最多投入 <strong className="font-mono text-fg">4</strong> 张；
                与其他不同卡号但完全同名（《{card.name}》）的卡牌合计亦不得超过 4 张。
              </p>
            </div>
          </div>

          {relatedCards.length > 0 && (
            <div className="space-y-3 pt-2">
              <HudRule code={`RELATED FORMS // ${String(relatedCards.length).padStart(2, '0')}`} />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {relatedCards.map((rc) => (
                  <Link
                    key={rc.id}
                    href={buildCardDetailUrl(rc.cardNumber, {
                      returnQuery: effectiveReturnQuery,
                    })}
                    className="group relative p-2.5 rounded-panel border border-hairline-primary bg-surface shadow-xs hover:border-cobalt-border hover:shadow-ceramic transition-all flex items-center gap-2.5"
                  >
                    <div className="w-10 aspect-card rounded-xs overflow-hidden bg-sunken shrink-0 border border-hairline-subtle">
                      <img
                        src={getCardThumbnailUrl(rc.imageUrl, rc.cardNumber)}
                        alt={rc.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                        onError={(e) => {
                          handleThumbnailError(e, rc.imageUrl || `/cards/${rc.cardNumber}.png`);
                        }}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="font-mono text-micro text-cobalt-ink font-semibold">
                        {rc.cardNumber}
                      </div>
                      <div className="text-label-sm font-semibold text-fg truncate">
                        {rc.name}
                      </div>
                      <div className="font-mono text-micro text-fg-muted mt-0.5">
                        {rc.cost}费 · {rc.basePP ? `${rc.basePP}PP` : formatCardType(rc.cardType, rc.isInstant)}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 全屏放大检视弹窗 */}
      <Dialog
        open={isZoomOpen}
        onClose={() => setIsZoomOpen(false)}
        title={`${card.cardNumber} · ${card.name}`}
        subtitle={variants.length > 1 ? variants[selectedVariantIndex]?.name : 'FULL ARTWORK VIEW'}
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
