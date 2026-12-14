'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useRouteId } from '@/lib/route-id';
import { useAuth } from '@/lib/auth-context';
import { apiUrl } from '@/lib/api';
import Link from 'next/link';
import {
  ALL_OFFICIAL_CARDS,
  ALL_CARD_VARIANT_ENTRIES,
  CardData,
  CardVariantEntry,
} from '@/lib/cards-data';
import { findOfficialStarterDeck } from '@/lib/starter-decks';
import { CardType } from '@zhanshuang/shared';
import {
  validateDeck,
  extractCoreCardNumber,
  DeckCardInput,
  DeckValidationResult,
} from '@zhanshuang/game-rules';
import {
  ArrowLeft, Save, Search, Check, LayoutGrid, List, X, SlidersHorizontal, ArrowUpDown, Layers, ZoomIn,
} from 'lucide-react';
import { CardDetailPanel } from '@/components/game/CardDetailPanel';
import { CardDetailModal } from '@/components/game/CardDetailModal';
import { Button, Badge, Dialog, Input, ThemeToggle } from '@/components/ui';
import { DEFAULT_CARDS_BROWSER_STATE } from '@/lib/cards-browser-state';
import { CollectionFilterFields, CollectionFilters, matchesCollection } from '@/app/cards/CollectionFilters';
import StudioCard from './StudioCard';
import '@/styles/collection.css';

interface DeckEntry {
  cardId: string;
  cardNumber?: string;
  name?: string;
  count: number;
  imageUrl?: string;
  variantKey?: string;
  variantBadge?: string;
  variantStar?: number;
}

const POOL_BATCH_SIZE = 60;

export default function DeckBuilderEditorPage() {
  const router = useRouter();
  const deckId = useRouteId();
  const { isLoggedIn, authFetch } = useAuth();

  const [deckName, setDeckName] = useState('新建卡组');
  const [deckDesc, setDeckDesc] = useState('');
  const [deckEntries, setDeckEntries] = useState<DeckEntry[]>([]);

  const [filters, setFilters] = useState<CollectionFilters>(DEFAULT_CARDS_BROWSER_STATE);
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [visiblePoolCount, setVisiblePoolCount] = useState(POOL_BATCH_SIZE);
  const [deckSortBy, setDeckSortBy] = useState<'COST_ASC' | 'TYPE_GROUP'>('COST_ASC');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [errorsExpanded, setErrorsExpanded] = useState(false);

  const [viewMode, setViewMode] = useState<'GRID' | 'LIST'>('GRID');
  const [mobileTab, setMobileTab] = useState<'POOL' | 'DECK'>(deckId === 'new' ? 'POOL' : 'DECK');
  const [inspectedCard, setInspectedCard] = useState<CardVariantEntry | CardData | null>(null);
  const [selectedCardForDetail, setSelectedCardForDetail] = useState<
    CardVariantEntry | CardData | null
  >(null);
  const [saveStatus, setSaveStatus] = useState('');
  const [clearOpen, setClearOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const poolRef = React.useRef<HTMLDivElement>(null);

  const isOfficialPreset = Boolean(findOfficialStarterDeck(deckId));

  useEffect(() => {
    if (deckId === 'new') return;

    const official = findOfficialStarterDeck(deckId);
    if (official) {
      setDeckName(official.name);
      setDeckDesc(official.description);
      setDeckEntries(
        official.cards.map((c) => ({
          cardId: c.cardId,
          cardNumber: c.cardNumber,
          name: c.name,
          count: c.count,
          imageUrl: c.imageUrl,
          variantKey: c.variantKey,
          variantBadge: c.variantBadge,
          variantStar: c.variantStar,
        })),
      );
      return;
    }

    try {
      const list = JSON.parse(localStorage.getItem('zhanshuang_user_decks') || '[]');
      const found = list.find((d: { id: string }) => d.id === deckId);
      if (found) {
        setDeckName(found.name);
        setDeckDesc(found.description || '');
        if (found.cards) setDeckEntries(found.cards);
      }
    } catch {
      setSaveStatus('读取卡组失败，请检查浏览器存储权限与卡组数据。');
    }
  }, [deckId]);

  // 筛选条件改变时重置分批加载游标
  useEffect(() => {
    setVisiblePoolCount(POOL_BATCH_SIZE);
    if (poolRef.current) poolRef.current.scrollTop = 0;
  }, [filters]);

  const cardMap = useMemo(() => {
    const map = new Map<string, CardVariantEntry | CardData>();
    for (const c of ALL_OFFICIAL_CARDS) {
      map.set(c.id, c);
      map.set(c.cardNumber, c);
    }
    for (const v of ALL_CARD_VARIANT_ENTRIES) {
      map.set(v.id, v);
      map.set(v.variantKey, v);
      if (v.imageUrl) map.set(v.imageUrl, v);
    }
    return map;
  }, []);

  const cardNumberTotalCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of deckEntries) {
      const card =
        cardMap.get(entry.variantKey || '') ||
        cardMap.get(entry.cardId) ||
        (entry.imageUrl ? cardMap.get(entry.imageUrl) : undefined) ||
        (entry.cardNumber ? cardMap.get(entry.cardNumber) : undefined);
      const rawNum =
        entry.cardNumber || card?.cardNumber || entry.cardId.replace(/^c-/, '').toUpperCase();
      const coreNum = extractCoreCardNumber(rawNum);
      counts.set(coreNum, (counts.get(coreNum) || 0) + entry.count);
    }
    return counts;
  }, [deckEntries, cardMap]);

  const variantSpecificCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of deckEntries) {
      if (entry.variantKey) counts.set(entry.variantKey, (counts.get(entry.variantKey) || 0) + entry.count);
      if (entry.cardId) counts.set(entry.cardId, (counts.get(entry.cardId) || 0) + entry.count);
      if (entry.imageUrl) counts.set(entry.imageUrl, (counts.get(entry.imageUrl) || 0) + entry.count);
    }
    return counts;
  }, [deckEntries]);

  const filteredCards = useMemo(
    () => ALL_CARD_VARIANT_ENTRIES.filter((card) => matchesCollection(card, filters)),
    [filters],
  );
  const displayedPoolCards = useMemo(
    () => filteredCards.slice(0, visiblePoolCount),
    [filteredCards, visiblePoolCount],
  );

  const validationResult: DeckValidationResult = useMemo(() => {
    const inputs: DeckCardInput[] = [];
    for (const entry of deckEntries) {
      const card =
        cardMap.get(entry.variantKey || '') ||
        cardMap.get(entry.cardId) ||
        (entry.imageUrl ? cardMap.get(entry.imageUrl) : undefined) ||
        (entry.cardNumber ? cardMap.get(entry.cardNumber) : undefined);
      const rawNum =
        entry.cardNumber || card?.cardNumber || entry.cardId.replace(/^c-/, '').toUpperCase();
      inputs.push({
        cardId: entry.cardId,
        cardNumber: rawNum,
        name: entry.name || card?.name || rawNum,
        signalOrb: card?.signalOrb,
        count: entry.count,
      });
    }
    return validateDeck(inputs);
  }, [deckEntries, cardMap]);

  const { costCurve, maxCurveCount, typeBreakdown } = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0, 0, 0];
    let roleCount = 0;
    let tacticsCount = 0;
    let itemCount = 0;
    let orbCount = 0;

    for (const entry of deckEntries) {
      const card =
        cardMap.get(entry.variantKey || '') ||
        cardMap.get(entry.cardId) ||
        (entry.imageUrl ? cardMap.get(entry.imageUrl) : undefined) ||
        (entry.cardNumber ? cardMap.get(entry.cardNumber) : undefined);
      if (!card) continue;
      if (card.signalOrb) {
        orbCount += entry.count;
      } else {
        const idx = Math.min(card.cost ?? 0, 7);
        counts[idx] = (counts[idx] || 0) + entry.count;
        if (card.cardType === CardType.ROLE) roleCount += entry.count;
        else if (card.cardType === CardType.TACTICS) tacticsCount += entry.count;
        else itemCount += entry.count;
      }
    }
    return {
      costCurve: counts,
      maxCurveCount: Math.max(1, ...counts),
      typeBreakdown: { roleCount, tacticsCount, itemCount, orbCount },
    };
  }, [deckEntries, cardMap]);

  const sortedDeckEntries = useMemo(() => {
    const resolveCard = (entry: DeckEntry) =>
      cardMap.get(entry.variantKey || '') ||
      cardMap.get(entry.cardId) ||
      (entry.imageUrl ? cardMap.get(entry.imageUrl) : undefined) ||
      (entry.cardNumber ? cardMap.get(entry.cardNumber) : undefined);

    const typeOrder = (card?: CardData | CardVariantEntry) => {
      if (!card) return 9;
      if (card.signalOrb) return 4;
      if (card.cardType === CardType.ROLE) return 1;
      if (card.cardType === CardType.EQUIPMENT || card.cardType === CardType.ASSIST) return 2;
      if (card.cardType === CardType.TACTICS) return 3;
      return 5;
    };

    return deckEntries
      .map((entry, originalIdx) => ({ entry, card: resolveCard(entry), originalIdx }))
      .filter((x): x is { entry: DeckEntry; card: CardData | CardVariantEntry; originalIdx: number } => Boolean(x.card))
      .sort((a, b) => {
        if (deckSortBy === 'TYPE_GROUP') {
          const td = typeOrder(a.card) - typeOrder(b.card);
          if (td !== 0) return td;
        } else {
          const orbDiff = (a.card.signalOrb ? 1 : 0) - (b.card.signalOrb ? 1 : 0);
          if (orbDiff !== 0) return orbDiff;
        }
        const cd = (a.card.cost ?? 0) - (b.card.cost ?? 0);
        if (cd !== 0) return cd;
        return a.card.cardNumber.localeCompare(b.card.cardNumber);
      });
  }, [deckEntries, cardMap, deckSortBy]);

  const activeCardForPanel: CardData | CardVariantEntry | null =
    selectedCardForDetail ||
    inspectedCard ||
    (sortedDeckEntries[0]?.card ?? null) ||
    filteredCards[0] ||
    null;

  function handleAddCard(card: CardVariantEntry) {
    const coreNum = extractCoreCardNumber(card.cardNumber);
    const totalCount = cardNumberTotalCounts.get(coreNum) || 0;
    if (totalCount >= 4) return;
    setSaveStatus('');

    const targetKey = card.variantKey || card.id;
    const existingIdx = deckEntries.findIndex(
      (e) =>
        (e.variantKey || e.cardId) === targetKey ||
        (e.imageUrl && e.imageUrl === card.imageUrl),
    );
    if (existingIdx >= 0) {
      const next = [...deckEntries];
      next[existingIdx] = { ...next[existingIdx]!, count: next[existingIdx]!.count + 1 };
      setDeckEntries(next);
    } else {
      setDeckEntries([
        ...deckEntries,
        {
          cardId: card.id,
          cardNumber: card.cardNumber,
          name: card.name,
          count: 1,
          imageUrl: card.imageUrl,
          variantKey: card.variantKey,
          variantBadge: card.variantBadge,
          variantStar: card.variantStar,
        },
      ]);
    }
  }

  function handleRemoveCard(entryKeyOrId: string) {
    setSaveStatus('');
    const existingIdx = deckEntries.findIndex(
      (e) =>
        (e.variantKey || e.cardId) === entryKeyOrId ||
        e.cardId === entryKeyOrId ||
        e.imageUrl === entryKeyOrId,
    );
    if (existingIdx < 0) return;

    const current = deckEntries[existingIdx]!.count;
    if (current > 1) {
      const next = [...deckEntries];
      next[existingIdx] = { ...next[existingIdx]!, count: current - 1 };
      setDeckEntries(next);
    } else {
      setDeckEntries(deckEntries.filter((_, idx) => idx !== existingIdx));
    }
  }

  function handleDeleteEntry(entryKeyOrId: string) {
    setSaveStatus('');
    setDeckEntries(
      deckEntries.filter(
        (e) =>
          (e.variantKey || e.cardId) !== entryKeyOrId &&
          e.cardId !== entryKeyOrId &&
          e.imageUrl !== entryKeyOrId,
      ),
    );
  }

  async function handleSaveDeck() {
    let list: { id: string }[];
    try {
      list = JSON.parse(localStorage.getItem('zhanshuang_user_decks') || '[]');
      if (!Array.isArray(list)) throw new Error('卡组数据无效');
    } catch {
      setSaveStatus('无法读取已有卡组。为保护数据，本次修改未写入。');
      return;
    }

    const currentId = deckId === 'new' || isOfficialPreset ? `deck-${Date.now()}` : deckId;
    const firstRole = deckEntries.find((e) => {
      const c =
        cardMap.get(e.variantKey || '') ||
        cardMap.get(e.cardId) ||
        (e.imageUrl ? cardMap.get(e.imageUrl) : undefined);
      return c?.cardType === CardType.ROLE;
    });
    const coverImage = firstRole
      ? firstRole.imageUrl || cardMap.get(firstRole.cardId)?.imageUrl
      : undefined;

    const updatedDeck = {
      id: currentId,
      name: isOfficialPreset ? `${deckName} (自定义)` : deckName,
      description: deckDesc,
      cards: deckEntries,
      coverImage,
      createdAt: Date.now(),
    };

    const existingIdx = list.findIndex((d) => d.id === currentId);
    if (existingIdx >= 0) {
      list[existingIdx] = updatedDeck;
    } else {
      list.unshift(updatedDeck);
    }

    try {
      localStorage.setItem('zhanshuang_user_decks', JSON.stringify(list));
    } catch {
      setSaveStatus('保存失败，请检查浏览器存储空间。');
      return;
    }

    setSaving(true);
    setSaveStatus(validationResult.isValid ? '已保存到本机' : '已保存本地草稿，完善后即可出战');
    if (isLoggedIn && validationResult.isValid) {
      try {
        const response = await authFetch(apiUrl('/api/decks'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: currentId,
            name: updatedDeck.name,
            description: deckDesc,
            cards: deckEntries.map((e) => ({
              cardId: e.cardId,
              cardNumber:
                e.cardNumber ||
                cardMap.get(e.cardId)?.cardNumber ||
                e.cardId.replace(/^c-/, '').toUpperCase(),
              count: e.count,
              imageUrl: e.imageUrl,
              variantKey: e.variantKey,
              variantBadge: e.variantBadge,
              variantStar: e.variantStar,
            })),
          }),
        });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error('同步失败');
        setSaveStatus('已保存并同步');
      } catch {
        setSaveStatus('已保存到本机，服务器同步失败');
      }
    }
    setSaving(false);

    if (deckId === 'new' || isOfficialPreset) {
      router.replace(`/decks/${currentId}`);
    }
  }

  // 同编号的原画、异画共享 4 张上限，但增减只针对当前卡面。
  const variantFor = (card: CardData | CardVariantEntry) =>
    'variantKey' in card ? card : ALL_CARD_VARIANT_ENTRIES.find(
      (v) => v.cardNumber === card.cardNumber && v.imageUrl === card.imageUrl,
    ) ?? ALL_CARD_VARIANT_ENTRIES.find((v) => v.cardNumber === card.cardNumber);
  const countsFor = (card: CardData | CardVariantEntry) => {
    const variant = variantFor(card);
    const key = variant?.variantKey ?? card.id;
    const count = variantSpecificCounts.get(key) || variantSpecificCounts.get(card.id) ||
      variantSpecificCounts.get(card.imageUrl || '') || 0;
    const total = cardNumberTotalCounts.get(extractCoreCardNumber(card.cardNumber)) || 0;
    return { variant, key, count, total };
  };
  const removeOne = (card: CardData | CardVariantEntry) => {
    const { key } = countsFor(card);
    handleRemoveCard(variantSpecificCounts.has(key) ? key : variantSpecificCounts.has(card.id) ? card.id : card.imageUrl || key);
  };
  const cardActions = (card: CardData | CardVariantEntry) => {
    const { variant, count, total } = countsFor(card);
    return (
      <div className="flex flex-wrap items-center gap-2 text-body-sm">
        {count > 0 && <Button size="sm" onClick={() => removeOne(card)}>移除 1 张</Button>}
        <span>本版 {count} · 同号 {total}/4</span>
        <Button variant="primary" size="sm" disabled={!variant || total >= 4}
          onClick={() => variant && handleAddCard(variant)}>
          {total >= 4 ? '同号已满' : '加入卡组'}
        </Button>
      </div>
    );
  };
  const selectCard = (card: CardData | CardVariantEntry) => {
    setSelectedCardForDetail(card);
    setInspectorOpen(true);
  };
  const updateFilters = (patch: Partial<CollectionFilters>) =>
    setFilters((prev) => ({ ...prev, ...patch }));
  const filterCount = [filters.selectedAttr, filters.selectedCost, filters.selectedKind,
    filters.selectedPackage, filters.selectedRarity, filters.selectedVariant].filter((value) => value !== 'ALL').length;
  const remaining = 50 - validationResult.totalCards;
  const curveSelection = filters.selectedCost;
  const { redOrbCount, blueOrbCount, yellowOrbCount } = validationResult;

  return (
    <div className="flex flex-col h-dvh text-fg bg-canvas">
      <header className="bg-surface border-b border-hairline-subtle px-3 sm:px-6 py-3 space-y-2">
        <div className="flex items-center gap-2 sm:gap-4">
          <Link href="/decks" className="collection-link shrink-0" aria-label="返回卡组库">
            <ArrowLeft size={16} /><span className="hidden sm:inline">卡组库</span>
          </Link>
          <input
            value={deckName} aria-label="卡组名称" placeholder="输入卡组名称"
            disabled={saving}
            onChange={(event) => { setSaveStatus(''); setDeckName(event.target.value); }}
            className="flex-1 min-w-0 font-semibold text-body md:text-title bg-transparent rounded-sm px-1 py-1"
          />
          <span className="hidden lg:inline-flex">
            <Badge variant={validationResult.isValid ? 'emerald' : 'cobalt'}>
              {validationResult.isValid ? '可以出战' : '草稿'} · {validationResult.totalCards}/50
            </Badge>
          </span>
          <ThemeToggle compact />
          <Button variant="primary" loading={saving} disabled={!deckName.trim()} onClick={handleSaveDeck}>
            <Save size={16} />{isOfficialPreset ? '另存副本' : '保存'}
          </Button>
        </div>
        {(saveStatus || isOfficialPreset) && (
          <p role="status" className="text-caption text-cobalt-ink">
            {saveStatus || '正在查看官方预组，修改将保存为个人副本。'}
          </p>
        )}
        <div className="lg:hidden flex justify-center">
          <div className="collection-switch text-body-sm">
            <button className="px-4" type="button" aria-pressed={mobileTab === 'DECK'} onClick={() => setMobileTab('DECK')}>
              我的卡组 {validationResult.totalCards}/50
            </button>
            <button className="px-4" type="button" aria-pressed={mobileTab === 'POOL'} onClick={() => setMobileTab('POOL')}>挑选卡牌</button>
          </div>
        </div>
      </header>

      <fieldset className="studio-layout min-w-0 min-h-0 flex-1" disabled={saving} aria-label="卡组编辑器">
        <aside className={`bg-surface overflow-y-auto min-h-0 border-r border-hairline-subtle ${mobileTab === 'DECK' ? '' : 'hidden lg:block'}`}>
          <div className="art-orbit space-y-3 p-4">
            <div className="flex justify-between gap-1 items-center">
              <h1 className="font-bold text-title">我的卡组</h1>
              <span className="font-mono font-bold text-title text-cobalt-ink">{validationResult.totalCards} / 50</span>
            </div>
            <div role="progressbar" aria-label="卡组张数" aria-valuemax={50} aria-valuenow={Math.min(50,validationResult.totalCards)} className="h-1.5 bg-surface rounded-full">
              <div className={`h-full rounded-full ${remaining < 0 ? 'bg-vermilion' : 'bg-cobalt'}`}
                style={{ width: `${Math.min(100, validationResult.totalCards * 2)}%` }} />
            </div>
            <div className="flex items-center justify-between gap-2 text-body-sm">
              <span className="rounded-full bg-orbTint-red-soft text-orbTint-red-ink font-semibold py-1 px-2.5">红 {redOrbCount}/4</span>
              <span className="rounded-full bg-orbTint-blue-soft text-orbTint-blue-ink font-semibold py-1 px-2.5">蓝 {blueOrbCount}/4</span>
              <span className="rounded-full bg-orbTint-yellow-soft text-orbTint-yellow-ink font-semibold py-1 px-2.5">黄 {yellowOrbCount}/4</span>
            </div>
            {validationResult.isValid ? (
              <span className="flex items-center gap-1 text-body-sm text-emerald-ink"><Check size={14} /> 符合构筑规则</span>
            ) : (
              <>
                <button type="button" className="flex justify-between w-full text-body-sm text-fg-secondary"
                  aria-expanded={errorsExpanded} onClick={() => setErrorsExpanded((open) => !open)}>
                  <span>{remaining > 0 ? `还需加入 ${remaining} 张` : remaining < 0 ? `请移除 ${-remaining} 张` : '请检查构筑'}</span>
                  <span className="text-cobalt-ink underline underline-offset-2">{errorsExpanded ? '收起' : `${validationResult.errors.length} 项待调整`}</span>
                </button>
                {errorsExpanded && (
                  <ul className="rounded-panel bg-surface p-3 text-caption text-fg-secondary space-y-2">
                    {validationResult.errors.map((err) => <li key={err}>{err}</li>)}
                  </ul>
                )}
              </>
            )}
          </div>
          <div className="px-4 pt-3 space-y-3">
            <input value={deckDesc} aria-label="卡组说明" placeholder="添加卡组说明（可选）"
              onChange={(event) => { setSaveStatus(''); setDeckDesc(event.target.value); }}
              className="w-full text-body-sm text-fg-secondary bg-transparent border-b border-hairline-subtle pb-2" />
            <details open className="text-caption">
              <summary className="cursor-pointer font-semibold text-fg-secondary">费用曲线与构成</summary>
              <div className="flex items-stretch gap-1 mt-2">
                {costCurve.map((count, index) => {
                  const cost = index === 7 ? '7+' : String(index);
                  const selected = curveSelection === cost;
                  return (
                    <button
                      key={cost} type="button" aria-pressed={selected}
                      title={`${cost} 费 · ${count} 张，点击筛选卡池`}
                      onClick={() => { updateFilters({ selectedCost: selected ? 'ALL' : cost }); setMobileTab('POOL'); }}
                      className={`flex-1 flex flex-col items-center font-mono gap-1 rounded-sm hover:bg-sunken ${selected ? 'bg-cobalt-soft text-cobalt-ink' : 'text-fg-muted'}`}
                    >
                      <span>{count}</span>
                      <span className="h-9 flex w-full items-end px-1">
                        <span className={`w-full rounded-xs ${selected ? 'bg-emerald' : count > 0 ? 'bg-cobalt' : 'bg-sunken'}`}
                          style={{ height: `${Math.max(5, count / maxCurveCount * 100)}%` }} />
                      </span>
                      <span>{cost}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-1 justify-between text-fg-secondary mt-2 py-1">
                <span>角色 {typeBreakdown.roleCount}</span><span>道具 {typeBreakdown.itemCount}</span>
                <span>战术 {typeBreakdown.tacticsCount}</span><span>信号球 {typeBreakdown.orbCount}</span>
              </div>
            </details>
          </div>
          <div className="sticky top-0 bg-surface border-y border-hairline-subtle p-3 z-10 flex items-center gap-3 text-label-sm">
            <strong className="mr-auto">已选 {deckEntries.length} 种</strong>
            <button type="button" onClick={() => setDeckSortBy((prev) => prev === 'COST_ASC' ? 'TYPE_GROUP' : 'COST_ASC')}
              className="flex items-center gap-1 text-fg-secondary"><ArrowUpDown size={14} />{deckSortBy === 'COST_ASC' ? '按费用' : '按种类'}</button>
            <button type="button" className="text-vermilion-ink disabled:text-fg-muted" disabled={!deckEntries.length} onClick={() => setClearOpen(true)}>清空</button>
          </div>
          <div className="p-2 space-y-1">
            {!deckEntries.length && (
              <div className="py-8 text-center text-body-sm text-fg-muted space-y-2">
                <Layers size={26} className="mx-auto" />
                <p>挑选卡牌，点击加号加入卡组。</p>
                <Button variant="secondary" className="lg:hidden" onClick={() => setMobileTab('POOL')}>挑选卡牌</Button>
              </div>
            )}
            {sortedDeckEntries.map(({ card, entry, originalIdx }) => {
              const { total, variant } = countsFor(card);
              const entryKey = entry.variantKey || entry.cardId;
              return (
                <StudioCard key={`${entryKey}-${originalIdx}`} card={card} mode="DECK" count={entry.count} total={total}
                  onInspect={() => setInspectedCard(card)} onSelect={() => selectCard(card)}
                  onAdd={() => variant && handleAddCard(variant)} onRemove={() => handleRemoveCard(entryKey)}
                  onDelete={() => handleDeleteEntry(entryKey)} />
              );
            })}
          </div>
        </aside>

        <section className={`min-w-0 min-h-0 flex-col ${mobileTab === 'POOL' ? 'flex' : 'hidden lg:flex'}`}>
          <div className="px-3 md:px-5 py-3 space-y-2 bg-surface-2 border-b border-hairline-subtle">
            <div className="flex items-center gap-2 flex-wrap">
              <Input type="search" containerClassName="flex-1 min-w-32" leftSlot={<Search size={16} />}
                value={filters.searchQuery} onChange={(e) => updateFilters({ searchQuery: e.target.value })}
                aria-label="搜索卡池" placeholder="搜索卡名、卡号或效果" />
              <Button variant={filterCount || advancedFiltersOpen ? 'teal' : 'secondary'}
                aria-expanded={advancedFiltersOpen} onClick={() => setAdvancedFiltersOpen((v) => !v)}>
                <SlidersHorizontal size={15} /> 筛选{filterCount > 0 && ` (${filterCount})`}
              </Button>
              <div className="collection-switch">
                <button type="button" aria-label="卡图网格视图" aria-pressed={viewMode === 'GRID'} onClick={() => setViewMode('GRID')}><LayoutGrid size={16} /></button>
                <button type="button" aria-label="清单视图" aria-pressed={viewMode === 'LIST'} onClick={() => setViewMode('LIST')}><List size={16} /></button>
              </div>
            </div>
            <div className="flex justify-between items-center gap-2 text-caption text-fg-muted">
              <span role="status">共 {filteredCards.length} 种卡面{curveSelection !== 'ALL' && ` · ${curveSelection} 费`}</span>
              {filterCount > 0 || filters.searchQuery ? (
                <button type="button" className="inline-flex items-center text-cobalt-ink" onClick={() => setFilters(DEFAULT_CARDS_BROWSER_STATE)}>
                  <X size={14} />清除筛选
                </button>
              ) : <span>同编号含异画最多 4 张</span>}
            </div>
          </div>
          <div ref={poolRef} className="flex-1 min-h-0 overflow-y-auto p-3 md:p-5">
            {advancedFiltersOpen && (
              <div className="p-4 rounded-panel bg-surface mb-4">
                <CollectionFilterFields filters={filters} onChange={updateFilters} editor />
              </div>
            )}
            {!displayedPoolCards.length && (
              <div className="p-8 text-center text-body-sm text-fg-secondary space-y-3">
                <p>没有符合条件的卡牌</p>
                <Button onClick={() => setFilters(DEFAULT_CARDS_BROWSER_STATE)}>重置筛选</Button>
              </div>
            )}
            <div className={viewMode === 'GRID' ? 'studio-grid' : 'space-y-2'}>
              {displayedPoolCards.map((card) => {
                const { count, total } = countsFor(card);
                return (
                  <StudioCard key={card.id} card={card} count={count} total={total} mode={viewMode}
                    selected={selectedCardForDetail?.id === card.id}
                    onInspect={() => setInspectedCard(card)} onSelect={() => selectCard(card)}
                    onAdd={() => handleAddCard(card)} onRemove={() => removeOne(card)} />
                );
              })}
            </div>
            {visiblePoolCount < filteredCards.length && (
              <div className="mt-6 text-center">
                <Button onClick={() => setVisiblePoolCount((n) => n + POOL_BATCH_SIZE)}>
                  加载更多（{displayedPoolCards.length}/{filteredCards.length}）
                </Button>
              </div>
            )}
          </div>
        </section>
      </fieldset>

      <Dialog open={clearOpen} title="清空当前卡组？" onClose={() => setClearOpen(false)}
        footer={<>
          <Button onClick={() => setClearOpen(false)}>取消</Button>
          <Button variant="danger" onClick={() => { setSaveStatus(''); setDeckEntries([]); setClearOpen(false); }}>确认清空</Button>
        </>}>
        <p className="text-body-sm text-fg-secondary">将移除已选的全部 {validationResult.totalCards} 张卡牌。保存前不会覆盖本地卡组。</p>
      </Dialog>
      <Dialog open={inspectorOpen} title="卡牌详情" onClose={() => setInspectorOpen(false)}
        footer={activeCardForPanel && cardActions(activeCardForPanel)}>
        {activeCardForPanel && (
          <>
            <CardDetailPanel card={activeCardForPanel} selectedImageUrl={activeCardForPanel.imageUrl}
              onSelectVariant={(variant) => {
                const next = cardMap.get(variant.key);
                if (next) setSelectedCardForDetail(next);
              }}
              onOpenModal={() => { setInspectorOpen(false); setInspectedCard(activeCardForPanel); }} />
            <Button className="mt-3" onClick={() => { setInspectorOpen(false); setInspectedCard(activeCardForPanel); }}>
              <ZoomIn size={16} /> 查看大图
            </Button>
          </>
        )}
      </Dialog>
      <CardDetailModal card={inspectedCard} isOpen={Boolean(inspectedCard)} selectedImageUrl={inspectedCard?.imageUrl}
        onClose={() => setInspectedCard(null)}
        onSelectVariant={(variant) => {
          const next = cardMap.get(variant.key);
          if (next) setInspectedCard(next);
        }}
        actionButton={inspectedCard && cardActions(inspectedCard)} />
    </div>
  );
}
