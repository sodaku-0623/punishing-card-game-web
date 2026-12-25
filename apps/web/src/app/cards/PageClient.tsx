'use client';

import React, { useState, useMemo, useEffect, useRef, Suspense } from 'react';
import '@/styles/collection.css';
import { CollectionFilterFields, matchesCollection } from './CollectionFilters';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ALL_CARD_VARIANT_ENTRIES,
  ALL_OFFICIAL_CARDS,
  formatCardType,
  getAttributeDisplay,
} from '@/lib/cards-data';
import { CardType } from '@zhanshuang/shared';
import { isCardApproximatelyImplemented } from '@zhanshuang/game-rules';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import {
  DEFAULT_CARDS_BROWSER_STATE,
  CardsBrowserState,
  CardsSortBy,
  CardsPageSize,
  areCardsBrowserStatesEqual,
  buildCardDetailUrl,
  consumePendingCardsBrowserReturn,
  hasCardsBrowserQuery,
  parseCardsBrowserState,
  saveCardsBrowserReturnSnapshot,
  serializeCardsBrowserState,
} from '@/lib/cards-browser-state';
import {
  Search,
  SlidersHorizontal,
  Layers,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  LayoutGrid,
  List,
  Swords,
  X,
  ArrowUp,
} from 'lucide-react';
import {
  AppShell,
  Button,
  Input,
  Select,
  HudCounter,
} from '@/components/ui';

function PaginationBar({
  currentPage,
  totalPages,
  totalCards,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  currentPage: number;
  totalPages: number;
  totalCards: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  if (totalCards === 0) return null;

  const getPageNumbers = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | string)[] = [1];
    let start = Math.max(2, currentPage - 1);
    let end = Math.min(totalPages - 1, currentPage + 1);
    if (currentPage <= 3) {
      start = 2;
      end = 4;
    } else if (currentPage >= totalPages - 2) {
      start = totalPages - 3;
      end = totalPages - 1;
    }
    if (start > 2) pages.push('...');
    for (let i = start; i <= end; i++) pages.push(i);
    if (end < totalPages - 1) pages.push('...');
    pages.push(totalPages);
    return pages;
  };

  const startItem = pageSize === 0 ? 1 : (currentPage - 1) * pageSize + 1;
  const endItem = pageSize === 0 ? totalCards : Math.min(currentPage * pageSize, totalCards);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-t border-hairline-primary text-label-sm">
      <div className="flex flex-wrap items-center gap-3 text-fg-secondary">
        <span className="font-mono tabular-nums">
          显示 <strong className="text-fg">{startItem}-{endItem}</strong> / 共{' '}
          <strong className="text-fg">{totalCards}</strong> 张
        </span>
        <div className="flex items-center gap-1 pl-3 border-l border-hairline-subtle">
          <span>每页</span>
          {[24, 48, 96, 0].map((size) => (
            <button
              key={size}
              type="button"
              onClick={() => onPageSizeChange(size)}
              className={`h-6 px-2.5 rounded-full border font-mono text-micro transition-colors cursor-pointer ${
                pageSize === size
                  ? 'border-cobalt-border bg-cobalt-soft text-cobalt-ink font-semibold'
                  : 'border-hairline-subtle bg-surface-2 text-fg-muted hover:text-fg'
              }`}
            >
              {size === 0 ? '全部' : size}
            </button>
          ))}
        </div>
      </div>

      {pageSize > 0 && totalPages > 1 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <HudCounter current={currentPage} total={totalPages} prefix="PAGE" className="hidden md:inline-flex mr-2" />
          <Button
            variant="icon"
            size="sm"
            onClick={() => onPageChange(1)}
            disabled={currentPage === 1}
            aria-label="第一页"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </Button>
          <Button
            variant="icon"
            size="sm"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage === 1}
            aria-label="上一页"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </Button>

          <div className="hidden sm:flex items-center gap-1">
            {getPageNumbers().map((p, idx) => {
              if (p === '...') {
                return (
                  <span key={`dots-${idx}`} className="px-1.5 text-fg-muted font-mono">
                    …
                  </span>
                );
              }
              const num = p as number;
              const isCurrent = num === currentPage;
              return (
                <button
                  key={num}
                  aria-current={isCurrent ? 'page' : undefined}
                  type="button"
                  onClick={() => onPageChange(num)}
                  className={`h-7 min-w-7 px-1.5 rounded-sm border font-mono tabular-nums text-label-sm transition-colors cursor-pointer ${
                    isCurrent
                      ? 'border-cobalt bg-cobalt text-fg-on-accent font-semibold shadow-xs'
                      : 'border-hairline-primary bg-surface text-fg-secondary hover:border-hairline-strong hover:text-fg'
                  }`}
                >
                  {num}
                </button>
              );
            })}
          </div>

          <span className="sm:hidden px-2 font-mono">{currentPage} / {totalPages}</span>
          <Button
            variant="icon"
            size="sm"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage === totalPages}
            aria-label="下一页"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </Button>
          <Button
            variant="icon"
            size="sm"
            onClick={() => onPageChange(totalPages)}
            disabled={currentPage === totalPages}
            aria-label="最后一页"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}

/** 在独立 Suspense 边界内订阅查询参数，避免整个图鉴在服务端渲染时退化为加载占位 */
function CardsSearchParamsSync({ onChange }: { onChange: (params: URLSearchParams) => void }) {
  const searchParams = useSearchParams();
  useEffect(() => {
    onChange(new URLSearchParams(searchParams.toString()));
  }, [searchParams, onChange]);
  return null;
}

function CardsBrowserContent({ initialQuery = '' }: { initialQuery?: string }) {
  // 首屏完整输出卡牌列表与查询参数对应的筛选状态，挂载后再按地址栏查询参数同步
  const [state, setState] = useState<CardsBrowserState>(() =>
    parseCardsBrowserState(initialQuery),
  );
  const [urlParams, setUrlParams] = useState<URLSearchParams | null>(null);
  const [queryReady, setQueryReady] = useState(false);

  const lastPushedBySelfRef = useRef<string | null>(null);
  const hasConsumedReturnRef = useRef(false);
  const pendingScrollYRef = useRef<number | null>(null);
  const pendingRestoreStateRef = useRef<CardsBrowserState | null>(null);

  const {
    searchQuery,
    selectedPackage,
    selectedRarity,
    selectedVariant,
    selectedKind,
    selectedAttr,
    selectedCost,
    sortBy,
    viewMode,
    filtersOpen,
    currentPage,
    pageSize,
  } = state;

  const updateFilter = (patch: Partial<CardsBrowserState>) => {
    setState((prev) => ({
      ...prev,
      ...patch,
      currentPage: 1,
    }));
  };

  // 首次挂载时消费详情页返回快照（StrictMode 下通过 ref 保证只消费一次）
  useEffect(() => {
    if (hasConsumedReturnRef.current) return;
    hasConsumedReturnRef.current = true;

    const initialParams = new URLSearchParams(window.location.search);
    // 静态页首屏只有默认筛选，先读取实际地址，再允许把筛选结果写回地址栏。
    setQueryReady(true);
    if (hasCardsBrowserQuery(initialParams)) {
      setState(parseCardsBrowserState(initialParams));
    }
    const snapshot = consumePendingCardsBrowserReturn();
    if (!snapshot) return;

    if (!hasCardsBrowserQuery(initialParams)) {
      pendingRestoreStateRef.current = snapshot.state;
      pendingScrollYRef.current = snapshot.scrollY;
      setState(snapshot.state);
    } else if (areCardsBrowserStatesEqual(parseCardsBrowserState(initialParams), snapshot.state)) {
      pendingScrollYRef.current = snapshot.scrollY;
    }
    // 仅在首次挂载时检查并消费返回快照
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredCards = useMemo(() => {
    const filters = {
      searchQuery, selectedPackage, selectedRarity, selectedVariant, selectedKind, selectedAttr, selectedCost,
    };
    return ALL_CARD_VARIANT_ENTRIES.filter((card) => matchesCollection(card, filters)).sort((a, b) => {
      if (sortBy === 'NUMBER_ASC') {
        const cmp = a.cardNumber.localeCompare(b.cardNumber);
        if (cmp !== 0) return cmp;
        return a.variantStar - b.variantStar || a.variantKey.localeCompare(b.variantKey);
      }
      if (sortBy === 'NUMBER_DESC') {
        const cmp = b.cardNumber.localeCompare(a.cardNumber);
        if (cmp !== 0) return cmp;
        return b.variantStar - a.variantStar || b.variantKey.localeCompare(a.variantKey);
      }
      if (sortBy === 'COST_ASC') return a.cost - b.cost;
      if (sortBy === 'COST_DESC') return b.cost - a.cost;
      if (sortBy === 'PP_DESC') return (b.basePP ?? 0) - (a.basePP ?? 0);
      if (sortBy === 'DP_DESC') return (b.baseDP ?? 0) - (a.baseDP ?? 0);
      return 0;
    });
  }, [
    searchQuery,
    selectedPackage,
    selectedRarity,
    selectedVariant,
    selectedKind,
    selectedAttr,
    selectedCost,
    sortBy,
  ]);

  const activeFilterCount =
    (selectedPackage !== 'ALL' ? 1 : 0) +
    (selectedRarity !== 'ALL' ? 1 : 0) +
    (selectedVariant !== 'ALL' ? 1 : 0) +
    (selectedKind !== 'ALL' ? 1 : 0) +
    (selectedAttr !== 'ALL' ? 1 : 0) +
    (selectedCost !== 'ALL' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const resetFilters = () => {
    setState((prev) => ({
      ...prev,
      searchQuery: DEFAULT_CARDS_BROWSER_STATE.searchQuery,
      selectedPackage: DEFAULT_CARDS_BROWSER_STATE.selectedPackage,
      selectedRarity: DEFAULT_CARDS_BROWSER_STATE.selectedRarity,
      selectedVariant: DEFAULT_CARDS_BROWSER_STATE.selectedVariant,
      selectedKind: DEFAULT_CARDS_BROWSER_STATE.selectedKind,
      selectedAttr: DEFAULT_CARDS_BROWSER_STATE.selectedAttr,
      selectedCost: DEFAULT_CARDS_BROWSER_STATE.selectedCost,
      sortBy: DEFAULT_CARDS_BROWSER_STATE.sortBy,
      currentPage: 1,
    }));
  };

  const totalCards = filteredCards.length;
  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(totalCards / pageSize));
  const effectivePage = Math.min(Math.max(1, currentPage), totalPages);

  useEffect(() => {
    if (currentPage > totalPages && totalPages > 0) {
      setState((prev) =>
        prev.currentPage > totalPages ? { ...prev, currentPage: totalPages } : prev,
      );
    }
  }, [currentPage, totalPages]);

  const currentQuery = useMemo(
    () => serializeCardsBrowserState(state).toString(),
    [state],
  );

  // State → URL：使用 replaceState 原地更新查询参数，不产生 RSC 网络请求也不干扰浏览器后退栈
  useEffect(() => {
    if (!queryReady) return;
    const currentWindowQuery = new URLSearchParams(window.location.search).toString();
    if (currentQuery === currentWindowQuery) return;
    lastPushedBySelfRef.current = currentQuery;
    const nextUrl = currentQuery ? `/cards?${currentQuery}` : '/cards';
    window.history.replaceState(null, '', nextUrl);
  }, [currentQuery, queryReady]);

  // 外部导航 → State
  useEffect(() => {
    if (!urlParams || typeof window === 'undefined') return;
    const spQuery = urlParams.toString();
    const windowQuery = new URLSearchParams(window.location.search).toString();
    if (spQuery !== windowQuery) {
      return;
    }
    if (lastPushedBySelfRef.current !== null && lastPushedBySelfRef.current === spQuery) {
      lastPushedBySelfRef.current = null;
      return;
    }
    lastPushedBySelfRef.current = null;
    const parsed = parseCardsBrowserState(urlParams);
    setState((prev) => (areCardsBrowserStatesEqual(prev, parsed) ? prev : parsed));
  }, [urlParams]);

  // 恢复离开前的滚动位置
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const targetScrollY = pendingScrollYRef.current;
    if (targetScrollY === null) return;
    if (
      pendingRestoreStateRef.current &&
      !areCardsBrowserStatesEqual(state, pendingRestoreStateRef.current)
    ) {
      return;
    }

    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        pendingScrollYRef.current = null;
        pendingRestoreStateRef.current = null;
        if (targetScrollY > 0) {
          window.scrollTo({ top: targetScrollY, behavior: 'auto' });
        }
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [state]);

  const displayedCards = useMemo(() => {
    if (pageSize === 0) return filteredCards;
    const start = (effectivePage - 1) * pageSize;
    return filteredCards.slice(start, start + pageSize);
  }, [filteredCards, effectivePage, pageSize]);

  const handlePageChange = (targetPage: number) => {
    const page = Math.max(1, Math.min(targetPage, totalPages));
    setState((prev) => ({ ...prev, currentPage: page }));
    document.getElementById('archive-tools')?.scrollIntoView({ block: 'start' });
  };

  const handlePageSizeChange = (size: number) => {
    updateFilter({ pageSize: size as CardsPageSize });
    document.getElementById('archive-tools')?.scrollIntoView({ block: 'start' });
  };

  const handleCardDetailClick = () => {
    const snapshotState =
      effectivePage !== state.currentPage
        ? { ...state, currentPage: effectivePage }
        : state;
    saveCardsBrowserReturnSnapshot(
      snapshotState,
      typeof window !== 'undefined' ? window.scrollY : 0,
    );
  };

  const pager = (
    <PaginationBar
      currentPage={effectivePage}
      totalPages={totalPages}
      totalCards={totalCards}
      pageSize={pageSize}
      onPageChange={handlePageChange}
      onPageSizeChange={handlePageSizeChange}
    />
  );
  const activeFilters = [
    ['selectedPackage', selectedPackage],
    ['selectedKind', selectedKind],
    ['selectedAttr', selectedAttr],
    ['selectedCost', selectedCost],
    ['selectedRarity', selectedRarity],
    ['selectedVariant', selectedVariant],
  ].filter(([, value]) => value !== 'ALL');

  return (
    <AppShell wide className="space-y-5">
      <Suspense fallback={null}>
        <CardsSearchParamsSync onChange={setUrlParams} />
      </Suspense>
      <header className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-display-lg md:text-display font-bold tracking-tight">卡牌图鉴</h1>
          <p className="text-body-sm text-fg-muted mt-1">共 {ALL_CARD_VARIANT_ENTRIES.length} 种卡面，包含原画与异画</p>
          <p className="text-body-sm text-fg-secondary mt-2 max-w-2xl">
            《战双帕弥什卡牌对战》卡牌图鉴收录全部 {ALL_OFFICIAL_CARDS.length} 张官方卡牌，可按卡名、卡号、卡包、属性、费用或效果全文检索。
          </p>
        </div>
        <nav className="flex gap-2">
          <Link className="collection-link" href="/decks"><Layers size={16} />我的卡组</Link>
          <Link className="collection-link" href="/rooms"><Swords size={16} />进入对战</Link>
        </nav>
      </header>

      <div id="archive-tools" className="scroll-mt-24 space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="w-full sm:flex-1 sm:min-w-52">
            <Input
              value={searchQuery}
              onChange={(e) => updateFilter({ searchQuery: e.target.value })}
              placeholder="搜索卡名、卡号、特征或效果"
              aria-label="搜索卡牌"
              leftSlot={<Search size={16} />}
              rightSlot={searchQuery && (
                <button type="button" aria-label="清空搜索" onClick={() => updateFilter({ searchQuery: '' })}>
                  <X size={16} />
                </button>
              )}
            />
          </div>
          <Button
            variant={filtersOpen ? 'teal' : 'secondary'}
            aria-expanded={filtersOpen}
            aria-controls="collection-filters"
            onClick={() => setState((prev) => ({ ...prev, filtersOpen: !prev.filtersOpen }))}
          >
            <SlidersHorizontal size={15} />
            {filtersOpen ? '收起筛选' : '展开筛选'}
          </Button>
          <Select
            containerClassName="w-32"
            value={sortBy}
            aria-label="排序方式"
            onChange={(e) => updateFilter({ sortBy: e.target.value as CardsSortBy })}
          >
            <option value="NUMBER_ASC">卡号升序</option>
            <option value="NUMBER_DESC">卡号降序</option>
            <option value="COST_ASC">费用升序</option>
            <option value="COST_DESC">费用降序</option>
            <option value="PP_DESC">PP 最高</option>
            <option value="DP_DESC">DP 最高</option>
          </Select>
          <div className="collection-switch">
            {(['GRID', 'TABLE'] as const).map((mode) => (
              <button
                type="button"
                key={mode}
                onClick={() => setState((prev) => ({ ...prev, viewMode: mode }))}
                aria-label={mode === 'GRID' ? '网格图鉴视图' : '紧凑表格视图'}
                aria-pressed={viewMode === mode}
              >
                {mode === 'GRID' ? <LayoutGrid size={16} /> : <List size={16} />}
              </button>
            ))}
          </div>
        </div>
        {activeFilterCount > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span role="status" className="text-body-sm text-fg-secondary">找到 {totalCards} 张</span>
            {activeFilters.map(([key, value]) => key && (
              <button
                type="button" key={key}
                className="rounded-full bg-cobalt-soft text-cobalt-ink flex items-center gap-1 py-1.5 px-3 text-label-sm"
                onClick={() => updateFilter({ [key]: 'ALL' })}
                aria-label={`移除筛选条件 ${value}`}
              >
                {value}{key === 'selectedCost' ? ' 费' : ''}<X size={12} />
              </button>
            ))}
            <Button size="sm" variant="ghost" onClick={resetFilters}>重置筛选 ({activeFilterCount})</Button>
          </div>
        )}
      </div>

      <div className="flex flex-col lg:flex-row items-start gap-5">
        {filtersOpen && (
          <aside id="collection-filters" aria-label="筛选卡牌" className="archive-rail w-full lg:w-60 shrink-0 p-4 bg-surface border border-hairline-subtle rounded-dialog">
            <CollectionFilterFields filters={state} onChange={updateFilter} />
          </aside>
        )}

        <section aria-label="卡牌列表" className="w-full min-w-0 space-y-5">
          {totalCards === 0 ? (
            <div className="text-center rounded-dialog bg-surface py-16 px-6">
              <Search className="mx-auto text-cobalt-ink mb-3" />
              <h2 className="font-semibold text-title-sm">没有符合条件的卡牌</h2>
              <p className="text-body-sm text-fg-secondary mb-4 mt-1">试试缩短关键词或移除部分筛选条件。</p>
              <Button variant="secondary" onClick={resetFilters}>查看全部卡牌</Button>
            </div>
          ) : (
            <>
              {pager}
              {viewMode === 'GRID' ? (
                <div className="archive-gallery">
                  {displayedCards.map((card) => {
                    const attr = getAttributeDisplay(card.attribute, card.attributeName);
                    return (
                      <Link
                        key={card.id}
                        href={buildCardDetailUrl(card.cardNumber, { variantKey: card.variantKey, returnQuery: currentQuery })}
                        onClick={handleCardDetailClick}
                        className="archive-print group"
                        title={`${card.name} · ${card.variantName} · ${card.cardNumber}`}
                      >
                        <img
                          className="w-full aspect-card rounded-md bg-sunken shadow-card-physical object-contain"
                          src={getCardThumbnailUrl(card.imageUrl, card.cardNumber)}
                          onError={(e) => handleThumbnailError(e, card.imageUrl || `/cards/${card.cardNumber}.png`)}
                          loading="lazy" alt={card.name}
                        />
                        <div className="flex justify-between items-center mt-3 gap-1 text-caption font-mono">
                          <span className="text-fg-muted truncate">{card.cardNumber}</span>
                          <span className="text-amber-ink flex items-center gap-1">
                            {card.variantStar > 0 && <Sparkles size={12} />}
                            {card.variantRarity || card.rarity}{card.variantStar > 0 ? '★'.repeat(card.variantStar) : ''}
                          </span>
                        </div>
                        <h2 className="font-semibold text-body truncate group-hover:text-cobalt-ink mt-1">{card.name}</h2>
                        <div className="mt-1 text-caption flex items-center gap-1.5 text-fg-secondary">
                          <strong className="text-cobalt-ink shrink-0">{card.cost}费</strong>
                          <span className="truncate">{attr.name} · {formatCardType(card.cardType, card.isInstant)}</span>
                          {card.cardType === CardType.ROLE && (
                            <span className="ml-auto font-mono shrink-0" title="基础 PP / DP">{card.basePP ?? 0}/{card.baseDP ?? 0}</span>
                          )}
                        </div>
                        {isCardApproximatelyImplemented(card.cardNumber, card.rulesText) && <span className="text-caption text-amber-ink">近似效果</span>}
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-dialog bg-surface border border-hairline-subtle">
                  <table className="archive-table text-left w-full text-body-sm">
                    <thead className="text-label-sm text-fg-muted bg-surface-2">
                      <tr><th>卡牌</th><th>种类 / 属性</th><th>费用</th><th>PP / DP</th><th>卡牌效果</th></tr>
                    </thead>
                    <tbody className="divide-y divide-hairline-subtle">
                      {displayedCards.map((card) => (
                        <tr key={card.id} className="hover:bg-cobalt-soft/40">
                          <td>
                            <Link
                              className="flex items-center gap-3 hover:text-cobalt-ink"
                              href={buildCardDetailUrl(card.cardNumber, { variantKey: card.variantKey, returnQuery: currentQuery })}
                              onClick={handleCardDetailClick}
                            >
                              <img
                                className="w-12 aspect-card rounded-sm bg-sunken object-cover" alt="" loading="lazy"
                                src={getCardThumbnailUrl(card.imageUrl, card.cardNumber)}
                                onError={(e) => handleThumbnailError(e, card.imageUrl || `/cards/${card.cardNumber}.png`)}
                              />
                              <span>
                                <strong>{card.name}</strong>
                                <span className="block text-caption text-fg-muted mt-1">{card.cardNumber} · {card.variantBadge || card.variantName}</span>
                                {isCardApproximatelyImplemented(card.cardNumber, card.rulesText) && <span className="text-caption text-amber-ink">近似效果</span>}
                              </span>
                            </Link>
                          </td>
                          <td>{formatCardType(card.cardType, card.isInstant)} · {getAttributeDisplay(card.attribute, card.attributeName).name}</td>
                          <td className="text-cobalt-ink font-bold">{card.cost}</td>
                          <td className="font-mono">{card.cardType === CardType.ROLE ? `${card.basePP ?? 0} / ${card.baseDP ?? 0}` : '—'}</td>
                          <td className="text-fg-secondary"><p className="line-clamp-2" title={card.rulesText}>{card.rulesText || '—'}</p></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {totalPages > 1 && pager}
            </>
          )}
        </section>
      </div>
      {/* 服务端静态输出全部卡牌链接，让爬虫不必依赖客户端分页就能发现每一张卡牌 */}
      <nav aria-label="全部卡牌索引" className="rounded-dialog border border-hairline-primary bg-surface p-4 sm:p-5">
        <details>
          <summary className="cursor-pointer text-label-sm font-semibold text-fg">
            全部卡牌索引（共 {ALL_OFFICIAL_CARDS.length} 张）
          </summary>
          <ul className="mt-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-4 gap-y-1 text-label-sm">
            {ALL_OFFICIAL_CARDS.map((card) => (
              <li key={card.cardNumber} className="truncate">
                <Link href={`/cards/${encodeURIComponent(card.cardNumber)}`} className="text-fg-secondary hover:text-cobalt-ink">
                  <span className="font-mono text-caption text-fg-muted">{card.cardNumber}</span> {card.name}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      </nav>
      <button
        type="button" aria-label="回到页面顶部"
        onClick={() => window.scrollTo({ top: 0 })}
        className="orbit-back-top fixed right-5 z-overlay h-10 w-10 rounded-full bg-surface border border-hairline-primary text-fg-secondary hover:text-cobalt-ink inline-flex items-center justify-center shadow-float"
      >
        <ArrowUp size={18} />
      </button>
    </AppShell>
  );
}

export default function CardsBrowserPage({ initialQuery = '' }: { initialQuery?: string }) {
  return <CardsBrowserContent initialQuery={initialQuery} />;
}
