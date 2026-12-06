'use client';

import React, { useState, useMemo, useEffect, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ALL_CARD_VARIANT_ENTRIES,
  formatCardType,
  getAttributeDisplay,
} from '@/lib/cards-data';
import { CardType, ElementAttribute } from '@zhanshuang/shared';
import { isCardApproximatelyImplemented } from '@zhanshuang/game-rules';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import {
  PACKAGE_OPTIONS,
  RARITY_OPTIONS,
  VARIANT_OPTIONS,
  KIND_OPTIONS,
  ATTR_OPTIONS,
  COST_OPTIONS,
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
  ExternalLink,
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
  Badge,
  Input,
  Select,
  SectionHeader,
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
    <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-4 py-2.5 px-4 rounded-panel border border-hairline-primary bg-surface shadow-xs text-label-sm">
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
        <div className="flex items-center gap-1.5">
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

          <div className="flex items-center gap-1">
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

function CardsBrowserContent() {
  const searchParams = useSearchParams();
  const [state, setState] = useState<CardsBrowserState>(() =>
    parseCardsBrowserState(searchParams),
  );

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

    const snapshot = consumePendingCardsBrowserReturn();
    if (!snapshot) return;

    if (!hasCardsBrowserQuery(searchParams)) {
      pendingRestoreStateRef.current = snapshot.state;
      pendingScrollYRef.current = snapshot.scrollY;
      setState(snapshot.state);
    } else if (areCardsBrowserStatesEqual(parseCardsBrowserState(searchParams), snapshot.state)) {
      pendingScrollYRef.current = snapshot.scrollY;
    }
    // 仅在首次挂载时检查并消费返回快照
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const displayKindOptions = useMemo(
    () =>
      KIND_OPTIONS.filter(
        (k) => (k.id !== '装备' && k.id !== '辅助机') || k.id === selectedKind,
      ),
    [selectedKind],
  );

  const filteredCards = useMemo(() => {
    return ALL_CARD_VARIANT_ENTRIES.filter((card) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const match =
          card.name.toLowerCase().includes(q) ||
          card.cardNumber.toLowerCase().includes(q) ||
          card.variantKey.toLowerCase().includes(q) ||
          card.variantName.toLowerCase().includes(q) ||
          card.rulesText.toLowerCase().includes(q) ||
          card.traits.some((t) => t.toLowerCase().includes(q));
        if (!match) return false;
      }

      if (selectedPackage !== 'ALL') {
        const p = selectedPackage;
        const code = p.split('-')[0] || '';
        const pkg = card.packageName || card.flavorText || '';
        if (pkg) {
          if (!pkg.includes(p) && !pkg.includes(code)) return false;
        } else if (!card.cardNumber.startsWith(code)) {
          return false;
        }
      }

      if (selectedRarity !== 'ALL') {
        const r = card.variantRarity || card.rarity;
        if (r !== selectedRarity) return false;
      }

      if (selectedVariant !== 'ALL') {
        const starCount = (selectedVariant.match(/★+/)?.[0] || '').length;
        const targetR = selectedVariant.replace(/★+/g, '');
        if (card.variantStar !== starCount) return false;
        if (targetR && (card.variantRarity || card.rarity) !== targetR) return false;
      }

      if (selectedKind !== 'ALL') {
        const raw = (card.rawCardType || '').split(',').map((s) => s.trim());
        const rules = card.rulesText || '';
        switch (selectedKind) {
          case '道具牌':
            if (!raw.includes('3') && card.cardType !== CardType.EQUIPMENT && card.cardType !== CardType.ASSIST) return false;
            break;
          case '辅助机牌':
          case '辅助机':
            if (!raw.includes('4') && card.cardType !== CardType.ASSIST) return false;
            break;
          case '装备牌':
          case '装备':
            if (!raw.includes('5') && card.cardType !== CardType.EQUIPMENT) return false;
            break;
          case '角色牌':
            if (!raw.includes('6') && card.cardType !== CardType.ROLE) return false;
            break;
          case '升变角色牌':
            if (!raw.includes('7') && !(card.cardType === CardType.ROLE && rules.includes('升变'))) return false;
            break;
          case '战术牌':
            if (!raw.includes('8') && card.cardType !== CardType.TACTICS) return false;
            break;
          case '普通战术牌':
            if (!raw.includes('9') && !(card.cardType === CardType.TACTICS && !card.isInstant)) return false;
            break;
          case '瞬时战术牌':
            if (!raw.includes('10') && !card.isInstant) return false;
            break;
          case '普通':
            if (!raw.includes('11') && (rules.includes('升变') || rules.includes('【协战') || card.isInstant)) return false;
            break;
          case '协战':
            if (!raw.includes('14') && !rules.includes('【协战')) return false;
            break;
        }
      }

      if (selectedAttr !== 'ALL') {
        const currentAttr = card.attributeName || card.attribute;
        if (currentAttr !== selectedAttr) return false;
      }

      if (selectedCost !== 'ALL') {
        if (card.cost !== Number(selectedCost)) return false;
      }

      return true;
    }).sort((a, b) => {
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
    if (typeof window === 'undefined') return;
    const currentWindowQuery = new URLSearchParams(window.location.search).toString();
    if (currentQuery === currentWindowQuery) return;
    lastPushedBySelfRef.current = currentQuery;
    const nextUrl = currentQuery ? `/cards?${currentQuery}` : '/cards';
    window.history.replaceState(null, '', nextUrl);
  }, [currentQuery]);

  // 外部导航 → State
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const spQuery = searchParams.toString();
    const windowQuery = new URLSearchParams(window.location.search).toString();
    if (spQuery !== windowQuery) {
      return;
    }
    if (lastPushedBySelfRef.current !== null && lastPushedBySelfRef.current === spQuery) {
      lastPushedBySelfRef.current = null;
      return;
    }
    lastPushedBySelfRef.current = null;
    const parsed = parseCardsBrowserState(searchParams);
    setState((prev) => (areCardsBrowserStatesEqual(prev, parsed) ? prev : parsed));
  }, [searchParams]);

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
    window.scrollTo({ top: 240, behavior: 'smooth' });
  };

  const handlePageSizeChange = (size: number) => {
    setState((prev) => ({ ...prev, pageSize: size as CardsPageSize }));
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

  const chipClass = (active: boolean) =>
    `h-6 px-2.5 rounded-full border text-label-sm transition-colors duration-fast whitespace-nowrap cursor-pointer ${
      active
        ? 'border-cobalt-border bg-cobalt-soft text-cobalt-ink font-semibold'
        : 'border-hairline-subtle bg-surface-2 text-fg-secondary hover:border-hairline-strong hover:text-fg'
    }`;

  return (
    <AppShell wide className="space-y-5">
      <SectionHeader
        variant="card"
        code="SECTOR 03 // CARD ARCHIVE"
        title="全维卡牌档案"
        subtitle={`OFFICIAL CARD DATABASE · ${ALL_CARD_VARIANT_ENTRIES.length} VARIANTS`}
        action={
          <>
            <Link href="/decks">
              <Button variant="secondary" size="md">
                <Layers className="w-4 h-4" />
                <span>卡组工坊</span>
              </Button>
            </Link>
            <Link href="/rooms">
              <Button variant="primary" size="md">
                <Swords className="w-4 h-4" />
                <span>进入对战</span>
              </Button>
            </Link>
          </>
        }
      />

      {/* 多维筛选工具栏 */}
      <div className="rounded-panel border border-hairline-primary bg-surface p-4 space-y-3 shadow-ceramic">
        <div className="flex flex-col lg:flex-row gap-2.5 lg:items-center justify-between">
          <div className="flex-1">
            <Input
              value={searchQuery}
              onChange={(e) => updateFilter({ searchQuery: e.target.value })}
              placeholder="搜索卡号 (ST01-001)、角色名 (露西亚/露娜)、规则关键词 (升变/速攻)..."
              aria-label="搜索卡牌"
              leftSlot={<Search className="w-4 h-4" />}
              rightSlot={
                searchQuery ? (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => updateFilter({ searchQuery: '' })}
                    className="text-fg-muted hover:text-fg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : null
              }
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-label-sm">
            <span className="font-mono tabular-nums text-fg-secondary">
              命中 <strong className="text-fg">{filteredCards.length}</strong> /{' '}
              {ALL_CARD_VARIANT_ENTRIES.length}
            </span>

            {activeFilterCount > 0 && (
              <Button variant="danger-subtle" size="sm" onClick={resetFilters}>
                重置筛选 ({activeFilterCount})
              </Button>
            )}

            <Button
              variant={filtersOpen ? 'teal' : 'secondary'}
              size="sm"
              onClick={() => setState((prev) => ({ ...prev, filtersOpen: !prev.filtersOpen }))}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{filtersOpen ? '收起筛选' : '展开筛选'}</span>
            </Button>

            <div className="w-36">
              <Select
                value={sortBy}
                aria-label="排序方式"
                onChange={(e) => updateFilter({ sortBy: e.target.value as CardsSortBy })}
              >
                <option value="NUMBER_ASC" className="bg-surface text-fg">卡号升序</option>
                <option value="NUMBER_DESC" className="bg-surface text-fg">卡号降序</option>
                <option value="COST_ASC" className="bg-surface text-fg">费用从低到高</option>
                <option value="COST_DESC" className="bg-surface text-fg">费用从高到低</option>
                <option value="PP_DESC" className="bg-surface text-fg">基础 PP 最高</option>
                <option value="DP_DESC" className="bg-surface text-fg">基础 DP 最高</option>
              </Select>
            </div>

            <div className="inline-flex rounded-full border border-hairline-subtle bg-sunken p-0.5 shadow-inset-well">
              <button
                type="button"
                onClick={() => setState((prev) => ({ ...prev, viewMode: 'GRID' }))}
                aria-label="网格图鉴视图"
                title="网格图鉴"
                className={`h-8 w-8 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                  viewMode === 'GRID'
                    ? 'bg-surface text-cobalt-ink shadow-ceramic'
                    : 'text-fg-muted hover:text-fg'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setState((prev) => ({ ...prev, viewMode: 'TABLE' }))}
                aria-label="紧凑表格视图"
                title="紧凑表格"
                className={`h-8 w-8 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                  viewMode === 'TABLE'
                    ? 'bg-surface text-cobalt-ink shadow-ceramic'
                    : 'text-fg-muted hover:text-fg'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {filtersOpen && (
          <div className="space-y-3 pt-3 border-t border-hairline-subtle animate-in fade-in duration-fast">
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="font-mono text-eyebrow uppercase text-fg-muted">
                  PACKAGE · 卡包与预组
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PACKAGE_OPTIONS.map((pkg) => (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => updateFilter({ selectedPackage: pkg.id })}
                      className={chipClass(selectedPackage === pkg.id)}
                    >
                      {pkg.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-mono text-eyebrow uppercase text-fg-muted">
                  CARD KIND · 卡牌种类
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {displayKindOptions.map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      onClick={() => updateFilter({ selectedKind: k.id })}
                      className={chipClass(selectedKind === k.id)}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-3 border-t border-hairline-subtle">
              <div className="space-y-1.5">
                <div className="font-mono text-eyebrow uppercase text-fg-muted">
                  RARITY · 稀有度
                </div>
                <div className="flex flex-wrap gap-1">
                  {RARITY_OPTIONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => updateFilter({ selectedRarity: r })}
                      className={`${chipClass(selectedRarity === r)} font-mono`}
                    >
                      {r === 'ALL' ? '全部' : r}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-mono text-eyebrow uppercase text-fg-muted flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-amber-ink" />
                  <span>VARIANT · 异画形态</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {VARIANT_OPTIONS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => updateFilter({ selectedVariant: v })}
                      className={`${chipClass(selectedVariant === v)} font-mono`}
                    >
                      {v === 'ALL' ? '全部' : v}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-mono text-eyebrow uppercase text-fg-muted">
                  ATTRIBUTE · 属性
                </div>
                <div className="flex flex-wrap gap-1">
                  {ATTR_OPTIONS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => updateFilter({ selectedAttr: a.id })}
                      className={chipClass(selectedAttr === a.id)}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-mono text-eyebrow uppercase text-fg-muted">
                  COST · 出场费用
                </div>
                <div className="flex flex-wrap gap-1">
                  {COST_OPTIONS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => updateFilter({ selectedCost: c })}
                      className={`${chipClass(selectedCost === c)} font-mono min-w-6 text-center`}
                    >
                      {c === 'ALL' ? '全部' : c}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <PaginationBar
        currentPage={effectivePage}
        totalPages={totalPages}
        totalCards={totalCards}
        pageSize={pageSize}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
      />

      {filteredCards.length === 0 ? (
        <div className="rounded-panel border border-dashed border-hairline-strong bg-surface/80 bg-vitrine-grid py-16 px-6 flex flex-col items-center text-center">
          <SlidersHorizontal className="w-10 h-10 text-fg-muted mb-3" />
          <h2 className="text-title-sm font-semibold text-fg">未检索到匹配的卡牌档案</h2>
          <p className="text-body-sm text-fg-secondary mt-1 max-w-md mb-5">
            请尝试放宽筛选条件，或在搜索栏中尝试其他关键词（如角色名、卡号、能力词条）。
          </p>
          <Button variant="secondary" size="sm" onClick={resetFilters}>
            清除所有筛选条件
          </Button>
        </div>
      ) : viewMode === 'GRID' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {displayedCards.map((card) => {
            const isFoil = card.variantStar > 0;
            const attrInfo = getAttributeDisplay(card.attribute, card.attributeName);
            const approx = isCardApproximatelyImplemented(card.cardNumber, card.rulesText);
            return (
              <Link
                key={card.id}
                href={buildCardDetailUrl(card.cardNumber, {
                  variantKey: card.variantKey,
                  returnQuery: currentQuery,
                })}
                onClick={handleCardDetailClick}
                className="group relative flex flex-col rounded-panel border border-hairline-primary bg-surface shadow-ceramic overflow-hidden transition-all duration-fast ease-enter hover:-translate-y-1 hover:border-cobalt-border hover:shadow-float"
              >
                {/* 白瓷留白展框（卡面零黑罩） */}
                <div className="p-2 pb-1.5 bg-surface-2">
                  <div className="relative aspect-card w-full bg-sunken overflow-hidden rounded-sm">
                    <img
                      src={getCardThumbnailUrl(card.imageUrl, card.cardNumber)}
                      alt={card.name}
                      className="w-full h-full object-cover transition-transform duration-base ease-enter group-hover:scale-105"
                      loading="lazy"
                      onError={(e) => {
                        handleThumbnailError(
                          e,
                          card.imageUrl || `/cards/${card.cardNumber}.png`,
                        );
                      }}
                    />

                    <span className="absolute top-1.5 left-1.5 h-5 min-w-5 px-1.5 rounded-full bg-surface/92 border border-hairline-primary shadow-xs inline-flex items-center justify-center font-mono tabular-nums text-micro font-bold text-amber-ink">
                      {card.cost}
                    </span>

                    {(isFoil || approx) && (
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                        {approx && (
                          <span
                            className="px-1.5 h-5 rounded-full inline-flex items-center bg-surface/92 border border-amber-border text-amber-ink text-micro font-semibold shadow-xs"
                            title="该卡效果当前为关键字近似实现"
                          >
                            近似
                          </span>
                        )}
                        {isFoil && (
                          <span className="px-1.5 h-5 rounded-full inline-flex items-center gap-0.5 bg-surface/92 border border-amber-border font-mono text-micro text-amber-ink font-semibold shadow-xs">
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>{card.variantBadge || card.variantRarity}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* 下部独立白瓷档案铭牌 */}
                <div className="px-2.5 py-2 border-t border-hairline-subtle bg-surface space-y-1 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1 text-micro">
                      <span className="font-mono text-fg-muted truncate">
                        {card.cardNumber}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className={`px-1 rounded-xs border ${attrInfo.tagColor}`}>
                          {card.attributeName || (card.attribute === ElementAttribute.VOID ? '空' : card.attribute)}
                        </span>
                        {!isFoil && (
                          <span className="font-mono text-fg-subtle">
                            {card.variantRarity || card.rarity || 'N'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-label-sm font-bold text-fg truncate">
                      {card.name}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1.5 border-t border-hairline-subtle text-micro">
                    <span className="text-fg-muted truncate">
                      {formatCardType(card.cardType, card.isInstant)}
                    </span>
                    {card.cardType === CardType.ROLE ? (
                      <span className="font-mono tabular-nums shrink-0">
                        <strong className="text-fg">{card.basePP ?? 0}</strong>
                        <span className="text-fg-subtle">/</span>
                        <strong className="text-vermilion-ink">{card.baseDP ?? 0}</strong>
                      </span>
                    ) : (
                      <span className="text-fg-secondary group-hover:text-cobalt-ink inline-flex items-center shrink-0">
                        详情 <ChevronRight className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="w-full overflow-x-auto rounded-panel border border-hairline-primary bg-surface shadow-ceramic">
          <table className="w-full text-left text-body-sm border-collapse">
            <thead>
              <tr className="border-b border-hairline-primary bg-surface-2 text-fg-muted text-label-sm">
                <th className="py-3 px-3">卡图</th>
                <th className="py-3 px-3">卡号</th>
                <th className="py-3 px-3">形态</th>
                <th className="py-3 px-3">名称</th>
                <th className="py-3 px-3">类型</th>
                <th className="py-3 px-3">属性</th>
                <th className="py-3 px-3 text-center">费用</th>
                <th className="py-3 px-3 text-right">PP / DP</th>
                <th className="py-3 px-3">效果简述</th>
                <th className="py-3 px-3 text-center">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline-subtle">
              {displayedCards.map((card, idx) => {
                const attrInfo = getAttributeDisplay(card.attribute, card.attributeName);
                const detailHref = buildCardDetailUrl(card.cardNumber, {
                  variantKey: card.variantKey,
                  returnQuery: currentQuery,
                });
                return (
                  <tr
                    key={card.id}
                    className={`transition-colors duration-fast hover:bg-cobalt-soft/40 ${
                      idx % 2 === 1 ? 'bg-surface-2/50' : 'bg-surface'
                    }`}
                  >
                    <td className="py-2 px-3">
                      <div className="w-9 aspect-card rounded-card overflow-hidden border border-hairline-primary bg-sunken">
                        <img
                          src={getCardThumbnailUrl(card.imageUrl, card.cardNumber)}
                          alt={card.name}
                          className="w-full h-full object-cover"
                          loading="lazy"
                          onError={(e) => {
                            handleThumbnailError(
                              e,
                              card.imageUrl || `/cards/${card.cardNumber}.png`,
                            );
                          }}
                        />
                      </div>
                    </td>
                    <td className="py-2 px-3 font-mono text-label-sm text-cobalt-ink font-semibold whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{card.cardNumber}</span>
                        {isCardApproximatelyImplemented(card.cardNumber, card.rulesText) && (
                          <span
                            className="px-1.5 py-px rounded-full text-micro font-sans bg-amber-soft border border-amber-border text-amber-ink"
                            title="该卡效果当前为关键字近似实现"
                          >
                            近似
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <Badge variant={card.variantStar > 0 ? 'amber' : 'neutral'} className="font-mono">
                        {card.variantBadge || card.variantName}
                      </Badge>
                    </td>
                    <td className="py-2 px-3 font-semibold text-fg whitespace-nowrap">
                      <Link
                        href={detailHref}
                        onClick={handleCardDetailClick}
                        className="hover:text-cobalt-ink transition-colors"
                      >
                        {card.name}
                      </Link>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap text-label-sm text-fg-secondary">
                      {formatCardType(card.cardType, card.isInstant)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span className={`px-1.5 py-0.5 rounded-xs border text-micro ${attrInfo.tagColor}`}>
                        {card.attributeName || (card.attribute === ElementAttribute.VOID ? '空' : card.attribute)}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-center font-mono tabular-nums text-amber-ink font-semibold">
                      {card.cost}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap text-label-sm">
                      {card.cardType === CardType.ROLE ? (
                        <span>
                          <strong className="text-fg">{card.basePP ?? 0}</strong>
                          <span className="text-fg-subtle mx-1">/</span>
                          <strong className="text-vermilion-ink">{card.baseDP ?? 0}</strong>
                        </span>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </td>
                    <td
                      className="py-2 px-3 text-label-sm text-fg-secondary max-w-xs truncate"
                      title={card.rulesText}
                    >
                      {card.rulesText}
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      <Link href={detailHref} onClick={handleCardDetailClick}>
                        <Button variant="ghost" size="sm">
                          <span>详情</span>
                          <ExternalLink className="w-3 h-3" />
                        </Button>
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <PaginationBar
        currentPage={effectivePage}
        totalPages={totalPages}
        totalCards={totalCards}
        pageSize={pageSize}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
      />

      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        aria-label="回到页面顶部"
        title="回到顶部"
        className="fixed bottom-6 right-6 z-overlay h-10 w-10 rounded-full bg-surface border border-hairline-primary text-fg-secondary hover:text-cobalt-ink hover:border-cobalt-border transition-colors inline-flex items-center justify-center shadow-float cursor-pointer"
      >
        <ArrowUp className="w-4 h-4" />
      </button>
    </AppShell>
  );
}

function CardsBrowserFallback() {
  return (
    <AppShell wide className="space-y-6">
      <div className="rounded-panel border border-hairline-primary bg-surface p-6 text-body-sm text-fg-muted shadow-ceramic">
        正在检索卡牌图鉴数据库...
      </div>
    </AppShell>
  );
}

export default function CardsBrowserPage() {
  return (
    <Suspense fallback={<CardsBrowserFallback />}>
      <CardsBrowserContent />
    </Suspense>
  );
}
