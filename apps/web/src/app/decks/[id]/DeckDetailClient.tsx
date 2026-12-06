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
  formatCardType,
  getAttributeDisplay,
} from '@/lib/cards-data';
import { findOfficialStarterDeck } from '@/lib/starter-decks';
import { CardType, ElementAttribute } from '@zhanshuang/shared';
import {
  validateDeck,
  extractCoreCardNumber,
  DeckCardInput,
  DeckValidationResult,
} from '@zhanshuang/game-rules';
import {
  ArrowLeft,
  Save,
  Plus,
  Minus,
  Trash2,
  Search,
  Sparkles,
  Check,
  ZoomIn,
  LayoutGrid,
  List,
  X,
  SlidersHorizontal,
  ChevronUp,
  ChevronDown,
  ArrowUpDown,
} from 'lucide-react';
import { CardDetailPanel } from '@/components/game/CardDetailPanel';
import { CardDetailModal } from '@/components/game/CardDetailModal';
import { useLongPress } from '@/hooks/useLongPress';
import { getCardThumbnailUrl, getCardFullImageUrl, handleThumbnailError } from '@/lib/card-image';
import { Button, Badge, Select, ThemeToggle } from '@/components/ui';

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

function CardFallback({ card }: { card: CardData }) {
  const attr = getAttributeDisplay(card.attribute, card.attributeName);
  return (
    <div className="w-full h-full p-2.5 flex flex-col justify-between border border-hairline-primary bg-surface select-none">
      <div className="flex justify-between items-center pb-1.5 border-b border-hairline-subtle">
        <div className="flex items-center gap-1.5">
          <span className="h-5 min-w-5 px-1 rounded-xs bg-amber-soft border border-amber-border text-amber-ink font-mono text-label-sm font-bold inline-flex items-center justify-center">
            {card.cost}
          </span>
          <span className="font-mono text-micro text-fg-secondary">{card.cardNumber}</span>
        </div>
        <span className={`px-1 rounded-xs border text-micro ${attr.tagColor}`}>
          {card.attributeName || (card.attribute === ElementAttribute.VOID ? '空' : card.attribute)}
        </span>
      </div>

      <div className="flex-1 my-2 rounded-sm bg-surface-2 border border-hairline-subtle flex flex-col items-center justify-center p-2 text-center">
        <span className="text-body-sm font-semibold text-fg leading-tight">{card.name}</span>
        <span className="text-micro text-fg-muted mt-1">
          {formatCardType(card.cardType, card.isInstant)}
        </span>
      </div>

      <div className="text-micro text-fg-secondary line-clamp-3 bg-sunken/70 p-1.5 rounded-xs border border-hairline-subtle leading-snug">
        {card.rulesText || '无特殊效果'}
      </div>

      {card.basePP !== undefined && (
        <div className="flex justify-between items-center font-mono text-label-sm pt-1.5 border-t border-hairline-subtle font-semibold">
          <span className="text-fg">{card.basePP} PP</span>
          <span className="text-vermilion-ink">{card.baseDP ?? 0} DP</span>
        </div>
      )}
    </div>
  );
}

function DeckCardGridItem({
  card,
  inDeckCountForThisVariant,
  totalCountForCardNumber,
  isMax,
  isSelected,
  onSelect,
  onLongPress,
  onAdd,
  onRemove,
}: {
  card: CardVariantEntry;
  inDeckCountForThisVariant: number;
  totalCountForCardNumber: number;
  isMax: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onLongPress: () => void;
  onAdd: () => void;
  onRemove: () => void;
}) {
  const handlers = useLongPress({
    onLongPress,
    onClick: onSelect,
  });

  const isFoil = card.variantStar > 0;
  const inDeck = inDeckCountForThisVariant > 0;

  return (
    <div
      {...handlers}
      className={`group relative aspect-card w-full rounded-card overflow-hidden border transition-all duration-fast ease-enter cursor-pointer select-none bg-surface shadow-xs ${
        isSelected
          ? 'border-cobalt ring-2 ring-cobalt/40 shadow-float'
          : isMax
            ? 'border-amber-border'
            : inDeck
              ? 'border-cobalt-border ring-1 ring-cobalt/30'
              : 'border-hairline-primary hover:border-hairline-strong hover:-translate-y-0.5 hover:shadow-ceramic'
      }`}
      title={`${card.name} (${card.cardNumber} · ${card.variantBadge || card.variantName}) - 点击查看详情，长按查看大图`}
    >
      {card.imageUrl ? (
        <img
          src={getCardThumbnailUrl(card.imageUrl, card.cardNumber)}
          alt={card.name}
          className={`w-full h-full object-cover block transition-transform duration-base ease-enter group-hover:scale-105 ${
            isMax ? 'opacity-80' : ''
          }`}
          loading="lazy"
          onError={(e) => {
            handleThumbnailError(e, card.imageUrl || `/cards/${card.cardNumber}.png`);
          }}
        />
      ) : (
        <CardFallback card={card} />
      )}

      {/* 已投入底部 2px 钴蓝指示条 */}
      {inDeck && (
        <span aria-hidden="true" className="absolute bottom-0 inset-x-0 h-0.5 bg-cobalt z-20" />
      )}

      {/* 左上角形态徽章 */}
      <div
        className={`absolute top-1.5 left-1.5 z-20 px-1.5 h-5 rounded-full border backdrop-blur-md font-mono text-micro inline-flex items-center gap-1 shadow-xs ${
          isFoil
            ? 'bg-surface/92 border-amber-border text-amber-ink font-semibold'
            : 'bg-surface/90 border-hairline-primary text-fg-secondary'
        }`}
      >
        {isFoil && <Sparkles className="w-2.5 h-2.5" />}
        <span>{card.variantBadge || card.variantRarity || card.rarity || '原画'}</span>
      </div>

      {/* 右上角投入张数角标 */}
      {totalCountForCardNumber > 0 && (
        <div
          className={`absolute top-1.5 right-1.5 px-1.5 h-5 rounded-full backdrop-blur-md border font-mono tabular-nums text-micro font-semibold inline-flex items-center gap-1 z-20 shadow-xs ${
            isMax
              ? 'bg-surface/95 border-amber-border text-amber-ink'
              : 'bg-surface/95 border-cobalt-border text-cobalt-ink'
          }`}
        >
          {inDeck && (
            <>
              <span className="text-fg">x{inDeckCountForThisVariant}</span>
              <span className="text-fg-subtle">·</span>
            </>
          )}
          <span>{totalCountForCardNumber}/4</span>
        </div>
      )}

      {/* 达 4 张上限标识 */}
      {isMax && (
        <div className="absolute inset-0 bg-scrim/25 flex items-center justify-center pointer-events-none z-10">
          <span className="px-2.5 py-0.5 rounded-full bg-surface/95 border border-amber-border text-amber-ink font-mono text-micro font-bold tracking-wider shadow-xs">
            MAX 4/4
          </span>
        </div>
      )}

      {/* 底部快捷加减浮条 */}
      <div
        className={`absolute inset-x-0 bottom-0 p-2 bg-glass/92 backdrop-blur-sm border-t border-hairline-subtle transition-opacity duration-fast flex items-center justify-between gap-1.5 z-30 ${
          inDeck ? 'opacity-95' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
        }`}
      >
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {inDeck && (
            <button
              type="button"
              onClick={onRemove}
              aria-label="移除一张"
              className="h-7 w-7 rounded-sm bg-surface border border-hairline-primary hover:border-vermilion hover:text-vermilion-ink text-fg inline-flex items-center justify-center transition-colors cursor-pointer shadow-xs"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onAdd}
            disabled={isMax}
            className={`h-7 px-2.5 rounded-sm font-medium text-label-sm inline-flex items-center gap-1 transition-colors cursor-pointer shadow-xs ${
              isMax
                ? 'bg-sunken text-fg-disabled cursor-not-allowed'
                : 'bg-cobalt text-fg-on-accent hover:bg-cobalt-hover'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>投入</span>
          </button>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onLongPress();
          }}
          aria-label="查看大图"
          className="h-7 w-7 rounded-sm bg-surface border border-hairline-primary hover:border-cobalt hover:text-cobalt-ink text-fg-secondary inline-flex items-center justify-center transition-colors cursor-pointer shadow-xs"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

function DeckCardListItem({
  card,
  inDeckCountForThisVariant,
  totalCountForCardNumber,
  isMax,
  isSelected,
  onSelect,
  onLongPress,
  onAdd,
  onRemove,
}: {
  card: CardVariantEntry;
  inDeckCountForThisVariant: number;
  totalCountForCardNumber: number;
  isMax: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onLongPress: () => void;
  onAdd: () => void;
  onRemove: () => void;
}) {
  const handlers = useLongPress({
    onLongPress,
    onClick: onSelect,
  });

  const isFoil = card.variantStar > 0;

  return (
    <div
      {...handlers}
      className={`p-3 rounded-panel border transition-colors duration-fast flex items-center gap-4 cursor-pointer select-none shadow-xs ${
        isSelected
          ? 'border-cobalt bg-cobalt-soft/40 ring-1 ring-cobalt'
          : inDeckCountForThisVariant > 0
            ? 'border-cobalt-border bg-surface'
            : 'border-hairline-primary bg-surface hover:border-hairline-strong hover:bg-surface-2'
      }`}
    >
      <div className="w-20 aspect-card rounded-sm overflow-hidden border border-hairline-primary shrink-0 bg-sunken relative">
        {card.imageUrl ? (
          <img
            src={getCardThumbnailUrl(card.imageUrl, card.cardNumber)}
            alt={card.name}
            className="w-full h-full object-cover block"
            loading="lazy"
            onError={(e) => {
              handleThumbnailError(e, card.imageUrl || `/cards/${card.cardNumber}.png`);
            }}
          />
        ) : (
          <CardFallback card={card} />
        )}
        <button
          type="button"
          aria-label="放大查看"
          onClick={(e) => {
            e.stopPropagation();
            onLongPress();
          }}
          className="absolute inset-0 bg-scrim/40 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center text-fg-on-accent cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex items-center gap-1.5 flex-wrap text-label-sm">
          <Badge variant="cobalt" className="font-mono">{card.cardNumber}</Badge>
          <Badge variant={isFoil ? 'amber' : 'neutral'} className="font-mono">
            {card.variantBadge || card.variantRarity || card.rarity || '原画'}
          </Badge>
          <span className="text-fg-muted">
            {formatCardType(card.cardType, card.isInstant)} · {card.attributeName || card.attribute}
          </span>
          <span className="font-mono text-amber-ink font-semibold">{card.cost}费</span>
          {card.basePP !== undefined && (
            <span className="font-mono text-fg font-semibold">{card.basePP} PP</span>
          )}
          {card.baseDP !== undefined && (
            <span className="font-mono text-vermilion-ink font-semibold">{card.baseDP} DP</span>
          )}
        </div>

        <h3 className="text-body-md font-semibold text-fg truncate">
          {card.name}
          {card.variantName && card.variantName !== '基础标准' && (
            <span className="ml-2 text-label-sm text-amber-ink font-normal">
              ({card.variantName})
            </span>
          )}
        </h3>

        <p className="text-label-sm text-fg-secondary line-clamp-2 rounded-sm bg-surface-2 px-2.5 py-1.5 border border-hairline-subtle">
          {card.rulesText || '无特殊规则效果。'}
        </p>
      </div>

      <div
        className="flex flex-col items-end gap-2 shrink-0 pl-3 border-l border-hairline-subtle"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-label-sm font-mono tabular-nums text-right">
          <div className="text-fg-muted">
            本版 <strong className="text-fg">{inDeckCountForThisVariant}</strong>
          </div>
          <div className={isMax ? 'text-amber-ink' : 'text-cobalt-ink'}>
            同号 {totalCountForCardNumber}/4
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {inDeckCountForThisVariant > 0 && (
            <Button variant="icon" size="sm" aria-label="减少一张" onClick={onRemove}>
              <Minus className="w-3.5 h-3.5" />
            </Button>
          )}
          <Button variant="primary" size="sm" disabled={isMax} onClick={onAdd}>
            +1
          </Button>
        </div>
      </div>
    </div>
  );
}

function DeckEntryListItem({
  card,
  entry,
  count,
  isCardNumberMax,
  isSelected,
  onSelect,
  onLongPress,
  onAdd,
  onRemove,
}: {
  card: CardData | CardVariantEntry;
  entry: DeckEntry;
  count: number;
  isCardNumberMax: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onLongPress: () => void;
  onAdd: () => void;
  onRemove: () => void;
}) {
  const handlers = useLongPress({
    onLongPress,
    onClick: onSelect,
  });

  const currentImg = getCardFullImageUrl(entry.imageUrl || card.imageUrl, card.cardNumber);
  const badge = entry.variantBadge || (card as any).variantBadge || `${card.rarity || ''} 原画`;
  const isFoil = (entry.variantStar ?? (card as any).variantStar ?? 0) > 0;

  return (
    <div
      {...handlers}
      className={`relative overflow-hidden rounded-sm flex items-center justify-between px-2.5 py-1.5 border transition-colors duration-fast cursor-pointer ${
        isSelected
          ? 'border-cobalt bg-cobalt-soft/60 ring-1 ring-cobalt/40'
          : 'border-hairline-subtle bg-surface hover:bg-surface-2 hover:border-hairline-primary'
      }`}
    >
      <div className="flex items-center gap-2 overflow-hidden flex-1 mr-2">
        <span className="h-6 w-6 shrink-0 rounded-xs bg-amber-soft border border-amber-border font-mono tabular-nums text-label-sm font-bold text-amber-ink inline-flex items-center justify-center">
          {card.signalOrb ? '球' : card.cost}
        </span>

        {currentImg && (
          <div className="w-6 aspect-card rounded-xs overflow-hidden bg-sunken border border-hairline-subtle shrink-0">
            <img
              src={getCardThumbnailUrl(currentImg, entry.cardNumber)}
              alt=""
              className="w-full h-full object-cover"
              onError={(e) => handleThumbnailError(e, currentImg)}
            />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-label-sm font-semibold text-fg truncate">
              {entry.name || card.name}
            </span>
            {isFoil && <Sparkles className="w-3 h-3 text-amber-ink shrink-0" />}
          </div>
          <div className="flex items-center gap-1.5 text-micro text-fg-muted font-mono">
            <span>{entry.cardNumber || card.cardNumber}</span>
            <span className={isFoil ? 'text-amber-ink' : 'text-fg-subtle'}>{badge}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center rounded-sm bg-surface-2 border border-hairline-primary">
          <button
            type="button"
            onClick={onRemove}
            aria-label="减少一张"
            className="h-6 w-6 inline-flex items-center justify-center text-fg-muted hover:text-fg cursor-pointer"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="px-2 font-mono tabular-nums text-label-sm font-bold text-cobalt-ink">
            {count}
          </span>
          <button
            type="button"
            onClick={onAdd}
            disabled={isCardNumberMax}
            aria-label="增加一张"
            className="h-6 w-6 inline-flex items-center justify-center text-fg-muted hover:text-fg disabled:text-fg-disabled disabled:cursor-not-allowed cursor-pointer"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

const PACKAGE_OPTIONS = [
  { id: 'ALL', label: '全部卡包' },
  { id: 'BP01-命运交锋', label: 'BP01-命运交锋' },
  { id: 'BP02-星海时溯', label: 'BP02-星海时溯' },
  { id: 'BP03-誓焰破晓', label: 'BP03-誓焰破晓' },
  { id: 'BP04-终焉月冕', label: 'BP04-终焉月冕' },
  { id: 'PR-推广卡', label: 'PR-推广卡' },
  { id: 'ST01-灰鸦小队预组', label: 'ST01-灰鸦小队预组' },
  { id: 'ST02-升格者小队预组', label: 'ST02-升格者小队预组' },
  { id: 'ST03-三头犬小队预组', label: 'ST03-三头犬小队预组' },
  { id: 'ST04-突击鹰小队预组', label: 'ST04-突击鹰小队预组' },
  { id: 'ST05-比安卡·晖暮预组', label: 'ST05-比安卡·晖暮预组' },
  { id: 'ST06-亚里沙·回音预组', label: 'ST06-亚里沙·回音预组' },
];

const RARITY_OPTIONS = ['ALL', 'C', 'R', 'SR', 'PR', 'ST', 'U'];
const VARIANT_OPTIONS = ['ALL', 'C★', 'R★', 'R★★', 'SR★', 'SR★★', 'SR★★★'];
const KIND_OPTIONS = [
  { id: 'ALL', label: '全部种类' },
  { id: '角色牌', label: '角色牌' },
  { id: '升变角色牌', label: '升变角色' },
  { id: '战术牌', label: '战术牌' },
  { id: '普通战术牌', label: '普通战术' },
  { id: '瞬时战术牌', label: '瞬时战术' },
  { id: '装备牌', label: '装备牌' },
  { id: '辅助机牌', label: '辅助机牌' },
  { id: '道具牌', label: '道具牌' },
  { id: '普通', label: '普通角色' },
  { id: '协战', label: '协战角色' },
];
const ATTR_OPTIONS = [
  { id: 'ALL', label: '全部' },
  { id: '物理', label: '物理' },
  { id: '暗', label: '暗' },
  { id: '火', label: '火' },
  { id: '冰', label: '冰' },
  { id: '雷', label: '雷' },
  { id: '空', label: '空' },
  { id: '无', label: '无' },
];
const COST_OPTIONS = ['ALL', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

export default function DeckBuilderEditorPage() {
  const router = useRouter();
  const deckId = useRouteId();
  const { isLoggedIn, authFetch } = useAuth();

  const [deckName, setDeckName] = useState('新编制战术卡组');
  const [deckDesc, setDeckDesc] = useState('灰鸦/升格者战术联调构筑');
  const [deckEntries, setDeckEntries] = useState<DeckEntry[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPackage, setSelectedPackage] = useState<string>('ALL');
  const [selectedRarity, setSelectedRarity] = useState<string>('ALL');
  const [selectedVariant, setSelectedVariant] = useState<string>('ALL');
  const [selectedKind, setSelectedKind] = useState<string>('ALL');
  const [selectedAttr, setSelectedAttr] = useState<string>('ALL');
  const [selectedCost, setSelectedCost] = useState<string>('ALL');

  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [visiblePoolCount, setVisiblePoolCount] = useState(POOL_BATCH_SIZE);
  const [deckSortBy, setDeckSortBy] = useState<'COST_ASC' | 'TYPE_GROUP'>('COST_ASC');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [errorsExpanded, setErrorsExpanded] = useState(false);

  const [viewMode, setViewMode] = useState<'GRID' | 'LIST'>('GRID');
  const [mobileTab, setMobileTab] = useState<'POOL' | 'DECK'>('POOL');
  const [inspectedCard, setInspectedCard] = useState<CardVariantEntry | CardData | null>(null);
  const [selectedCardForDetail, setSelectedCardForDetail] = useState<
    CardVariantEntry | CardData | null
  >(null);
  const [saveToast, setSaveToast] = useState(false);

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

    const saved = localStorage.getItem('zhanshuang_user_decks');
    if (saved) {
      try {
        const list = JSON.parse(saved);
        const found = list.find((d: any) => d.id === deckId);
        if (found) {
          setDeckName(found.name);
          setDeckDesc(found.description || '');
          if (found.cards) setDeckEntries(found.cards);
        }
      } catch (e) {
        console.error(e);
      }
    }
  }, [deckId]);

  // 筛选条件改变时重置分批加载游标
  useEffect(() => {
    setVisiblePoolCount(POOL_BATCH_SIZE);
  }, [searchQuery, selectedPackage, selectedRarity, selectedVariant, selectedKind, selectedAttr, selectedCost]);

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

  const filteredCards = useMemo(() => {
    return ALL_CARD_VARIANT_ENTRIES.filter((card) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const match =
          card.cardNumber.toLowerCase().includes(q) ||
          card.variantKey.toLowerCase().includes(q) ||
          card.name.toLowerCase().includes(q) ||
          card.traits.some((t) => t.toLowerCase().includes(q)) ||
          card.rulesText.toLowerCase().includes(q);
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

      if (selectedRarity !== 'ALL' && (card.variantRarity || card.rarity) !== selectedRarity) {
        return false;
      }

      if (selectedVariant !== 'ALL') {
        const starCount = (selectedVariant.match(/★+/)?.[0] || '').length;
        const targetR = selectedVariant.replace(/★+/g, '').trim();
        if (starCount > 0 && card.variantStar !== starCount) return false;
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

      if (selectedAttr !== 'ALL' && (card.attributeName || card.attribute) !== selectedAttr) {
        return false;
      }

      if (selectedCost !== 'ALL' && card.cost !== Number(selectedCost)) {
        return false;
      }

      return true;
    });
  }, [
    searchQuery,
    selectedPackage,
    selectedRarity,
    selectedVariant,
    selectedKind,
    selectedAttr,
    selectedCost,
  ]);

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
    setDeckEntries(
      deckEntries.filter(
        (e) =>
          (e.variantKey || e.cardId) !== entryKeyOrId &&
          e.cardId !== entryKeyOrId &&
          e.imageUrl !== entryKeyOrId,
      ),
    );
  }

  function handleSaveDeck() {
    const saved = localStorage.getItem('zhanshuang_user_decks');
    let list: any[] = [];
    if (saved) {
      try {
        list = JSON.parse(saved);
      } catch {
        list = [];
      }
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

    localStorage.setItem('zhanshuang_user_decks', JSON.stringify(list));
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 2500);

    if (isLoggedIn) {
      try {
        authFetch(apiUrl('/api/decks'), {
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
        }).catch(() => {});
      } catch {}
    }

    if (deckId === 'new' || isOfficialPreset) {
      router.replace(`/decks/${currentId}`);
    }
  }

  const advancedFilterCount =
    (selectedRarity !== 'ALL' ? 1 : 0) +
    (selectedVariant !== 'ALL' ? 1 : 0) +
    (selectedCost !== 'ALL' ? 1 : 0);

  const hasFilters =
    Boolean(searchQuery) ||
    selectedPackage !== 'ALL' ||
    selectedKind !== 'ALL' ||
    selectedAttr !== 'ALL' ||
    advancedFilterCount > 0;

  const miniChip = (active: boolean) =>
    `h-6 px-2.5 rounded-full text-micro transition-colors cursor-pointer whitespace-nowrap ${
      active
        ? 'bg-cobalt text-fg-on-accent font-semibold'
        : 'text-fg-secondary hover:text-fg'
    }`;

  return (
    <div className="min-h-screen h-dvh bg-orbital-grid text-fg flex flex-col overflow-hidden">
      {/* 顶部 56px 构筑工作台栏 */}
      <header className="h-14 px-4 md:px-6 border-b border-hairline-primary bg-glass/90 backdrop-blur-md flex items-center justify-between gap-3 shrink-0 z-sticky shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/decks" className="shrink-0">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">返回卡组库</span>
            </Button>
          </Link>

          <div className="min-w-0">
            <input
              type="text"
              value={deckName}
              aria-label="卡组名称"
              onChange={(e) => setDeckName(e.target.value)}
              className="font-display text-body-md font-bold bg-transparent border-b border-transparent hover:border-hairline-primary focus:border-cobalt focus:outline-none text-fg px-1 max-w-44 sm:max-w-72 truncate"
            />
            <div className="flex items-center gap-2 px-1 text-micro">
              <span
                className={`font-mono tabular-nums font-medium ${
                  validationResult.isValid ? 'text-emerald-ink' : 'text-vermilion-ink'
                }`}
              >
                {validationResult.isValid
                  ? '● 5.1 规则合规 (50/50)'
                  : `● 未达构筑标准 (${validationResult.totalCards}/50)`}
              </span>
              {isOfficialPreset && <Badge variant="amber">官方预组（保存将存为新副本）</Badge>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <ThemeToggle compact />

          {/* 窄屏视图切换 */}
          <div className="flex lg:hidden rounded-full border border-hairline-subtle bg-sunken p-0.5">
            <button
              type="button"
              onClick={() => setMobileTab('POOL')}
              className={`h-7 px-2.5 rounded-full text-label-sm cursor-pointer ${
                mobileTab === 'POOL' ? 'bg-surface text-cobalt-ink font-semibold shadow-xs' : 'text-fg-muted'
              }`}
            >
              卡池
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('DECK')}
              className={`h-7 px-2.5 rounded-full text-label-sm font-mono cursor-pointer ${
                mobileTab === 'DECK' ? 'bg-surface text-cobalt-ink font-semibold shadow-xs' : 'text-fg-muted'
              }`}
            >
              卡单 ({validationResult.totalCards})
            </button>
          </div>

          {saveToast && (
            <span className="hidden sm:inline-flex items-center gap-1 text-label-sm text-emerald-ink animate-in fade-in duration-fast">
              <Check className="w-3.5 h-3.5" />
              <span>已保存</span>
            </span>
          )}

          <Button variant="primary" size="md" onClick={handleSaveDeck}>
            <Save className="w-4 h-4" />
            <span>{isOfficialPreset ? '另存为副本' : '保存卡组'}</span>
          </Button>
        </div>
      </header>

      {/* 主体左右工作区 */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* ================= 左侧卡池浏览区 ================= */}
        <div
          className={`flex-1 flex-col border-r border-hairline-primary bg-canvas overflow-hidden min-w-0 ${
            mobileTab === 'POOL' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* 精简筛选工具条 */}
          <div className="p-3 border-b border-hairline-primary bg-surface space-y-2 shrink-0">
            <div className="flex gap-2 items-center flex-wrap">
              <div className="relative flex-1 min-w-48">
                <Search className="w-4 h-4 text-fg-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  aria-label="搜索卡池"
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索卡号、角色名、特征词条..."
                  className="w-full h-9 pl-9 pr-8 rounded-sm bg-surface dark:bg-sunken border border-hairline-primary shadow-inset-well text-fg text-body-sm focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/20"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="w-44 shrink-0">
                <Select
                  value={selectedPackage}
                  aria-label="筛选卡包"
                  onChange={(e) => setSelectedPackage(e.target.value)}
                >
                  {PACKAGE_OPTIONS.map((pkg) => (
                    <option key={pkg.id} value={pkg.id} className="bg-surface text-fg">
                      {pkg.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="w-36 shrink-0">
                <Select
                  value={selectedKind}
                  aria-label="筛选种类"
                  onChange={(e) => setSelectedKind(e.target.value)}
                >
                  {KIND_OPTIONS.map((k) => (
                    <option key={k.id} value={k.id} className="bg-surface text-fg">
                      {k.label}
                    </option>
                  ))}
                </Select>
              </div>

              <Button
                variant={advancedFiltersOpen || advancedFilterCount > 0 ? 'teal' : 'secondary'}
                size="md"
                onClick={() => setAdvancedFiltersOpen((v) => !v)}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>筛选</span>
                {advancedFilterCount > 0 && (
                  <span className="font-mono text-micro font-bold">({advancedFilterCount})</span>
                )}
              </Button>

              <div className="inline-flex rounded-full border border-hairline-subtle bg-sunken p-0.5 shadow-inset-well">
                <button
                  type="button"
                  onClick={() => setViewMode('GRID')}
                  aria-label="卡图网格视图"
                  className={`h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-label-sm transition-colors cursor-pointer ${
                    viewMode === 'GRID' ? 'bg-surface text-cobalt-ink font-semibold shadow-xs' : 'text-fg-muted hover:text-fg'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>卡图</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('LIST')}
                  aria-label="清单视图"
                  className={`h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-label-sm transition-colors cursor-pointer ${
                    viewMode === 'LIST' ? 'bg-surface text-cobalt-ink font-semibold shadow-xs' : 'text-fg-muted hover:text-fg'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>清单</span>
                </button>
              </div>

              <span className="font-mono tabular-nums text-label-sm text-fg-muted ml-auto">
                <strong className="text-fg">{filteredCards.length}</strong> 张
              </span>
            </div>

            {/* 常驻快捷属性条 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center rounded-full bg-sunken border border-hairline-subtle p-0.5 gap-0.5">
                <span className="px-2.5 text-micro font-medium text-fg-muted">属性</span>
                {ATTR_OPTIONS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setSelectedAttr(a.id)}
                    className={miniChip(selectedAttr === a.id)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>

              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedPackage('ALL');
                    setSelectedRarity('ALL');
                    setSelectedVariant('ALL');
                    setSelectedKind('ALL');
                    setSelectedAttr('ALL');
                    setSelectedCost('ALL');
                  }}
                  className="h-6 px-2.5 rounded-full border border-vermilion-border bg-vermilion-soft text-micro text-vermilion-ink hover:bg-vermilion hover:text-fg-on-accent transition-colors cursor-pointer"
                >
                  重置全部筛选
                </button>
              )}
            </div>

            {/* 按需展开高级筛选 */}
            {advancedFiltersOpen && (
              <div className="flex flex-wrap gap-2 items-center pt-2 border-t border-hairline-subtle animate-in fade-in duration-fast">
                <div className="inline-flex items-center rounded-full bg-sunken border border-hairline-subtle p-0.5 gap-0.5">
                  <span className="px-2 text-micro text-fg-muted">稀有度</span>
                  {RARITY_OPTIONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setSelectedRarity(r)}
                      className={`${miniChip(selectedRarity === r)} font-mono`}
                    >
                      {r === 'ALL' ? '全' : r}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center rounded-full bg-sunken border border-hairline-subtle p-0.5 gap-0.5">
                  <span className="px-2 text-micro text-amber-ink font-medium">异画</span>
                  {VARIANT_OPTIONS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setSelectedVariant(v)}
                      className={`${miniChip(selectedVariant === v)} font-mono`}
                    >
                      {v === 'ALL' ? '全' : v}
                    </button>
                  ))}
                </div>

                <div className="inline-flex flex-wrap items-center rounded-full bg-sunken border border-hairline-subtle p-0.5 gap-0.5">
                  <span className="px-2 text-micro text-fg-muted">费</span>
                  {COST_OPTIONS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setSelectedCost(c)}
                      className={`${miniChip(selectedCost === c)} font-mono`}
                    >
                      {c === 'ALL' ? '全' : c}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 卡池内容滚动区 */}
          <div className="flex-1 overflow-y-auto p-4 bg-vitrine-grid">
            {viewMode === 'GRID' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-5 gap-3.5">
                {displayedPoolCards.map((card) => {
                  const coreNum = extractCoreCardNumber(card.cardNumber);
                  const totalCount = cardNumberTotalCounts.get(coreNum) || 0;
                  const inDeckCount =
                    variantSpecificCounts.get(card.variantKey) ||
                    variantSpecificCounts.get(card.id) ||
                    (card.imageUrl ? variantSpecificCounts.get(card.imageUrl) : 0) ||
                    0;
                  const isMax = totalCount >= 4;
                  const isSelected =
                    activeCardForPanel?.id === card.id ||
                    (activeCardForPanel?.cardNumber === card.cardNumber &&
                      (activeCardForPanel as any)?.variantKey === card.variantKey);

                  return (
                    <DeckCardGridItem
                      key={`${card.id}_${card.variantKey}`}
                      card={card}
                      inDeckCountForThisVariant={inDeckCount}
                      totalCountForCardNumber={totalCount}
                      isMax={isMax}
                      isSelected={isSelected}
                      onSelect={() => setSelectedCardForDetail(card)}
                      onLongPress={() => setInspectedCard(card)}
                      onAdd={() => handleAddCard(card)}
                      onRemove={() => handleRemoveCard(card.variantKey || card.id)}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3">
                {displayedPoolCards.map((card) => {
                  const coreNum = extractCoreCardNumber(card.cardNumber);
                  const totalCount = cardNumberTotalCounts.get(coreNum) || 0;
                  const inDeckCount =
                    variantSpecificCounts.get(card.variantKey) ||
                    variantSpecificCounts.get(card.id) ||
                    (card.imageUrl ? variantSpecificCounts.get(card.imageUrl) : 0) ||
                    0;
                  const isMax = totalCount >= 4;
                  const isSelected =
                    activeCardForPanel?.id === card.id ||
                    (activeCardForPanel?.cardNumber === card.cardNumber &&
                      (activeCardForPanel as any)?.variantKey === card.variantKey);

                  return (
                    <DeckCardListItem
                      key={`${card.id}_${card.variantKey}`}
                      card={card}
                      inDeckCountForThisVariant={inDeckCount}
                      totalCountForCardNumber={totalCount}
                      isMax={isMax}
                      isSelected={isSelected}
                      onSelect={() => setSelectedCardForDetail(card)}
                      onLongPress={() => setInspectedCard(card)}
                      onAdd={() => handleAddCard(card)}
                      onRemove={() => handleRemoveCard(card.variantKey || card.id)}
                    />
                  );
                })}
              </div>
            )}

            {visiblePoolCount < filteredCards.length && (
              <div className="mt-5 flex justify-center">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => setVisiblePoolCount((n) => n + POOL_BATCH_SIZE)}
                >
                  <span>
                    加载更多卡牌（当前显示 {displayedPoolCards.length} / {filteredCards.length}）
                  </span>
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* ================= 右侧当前卡组编排与统计面板 ================= */}
        <aside
          className={`w-full lg:w-96 xl:w-108 flex-col bg-surface shrink-0 overflow-hidden min-h-0 ${
            mobileTab === 'DECK' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* 5.1 紧凑仪表盘 */}
          <div className="p-3.5 border-b border-hairline-subtle bg-surface-2 space-y-2.5 shrink-0">
            <div className="flex justify-between items-center gap-2">
              <span className="font-mono text-eyebrow uppercase text-fg-muted">
                RULE 5.1 // ARCHITECT
              </span>
              <div className="flex items-center gap-2">
                {!validationResult.isValid && validationResult.errors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setErrorsExpanded((v) => !v)}
                    className="text-micro text-vermilion-ink hover:underline cursor-pointer"
                  >
                    {errorsExpanded ? '收起问题' : `${validationResult.errors.length} 项待调整`}
                  </button>
                )}
                <Badge variant={validationResult.isValid ? 'emerald' : 'vermilion'} dot>
                  {validationResult.isValid ? '合规 LEGAL' : `${validationResult.totalCards}/50`}
                </Badge>
              </div>
            </div>

            {errorsExpanded && !validationResult.isValid && validationResult.errors.length > 0 && (
              <div className="p-2.5 rounded-sm bg-vermilion-soft border border-vermilion-border text-vermilion-ink text-label-sm space-y-0.5 max-h-20 overflow-y-auto">
                {validationResult.errors.map((err, i) => (
                  <div key={i}>· {err}</div>
                ))}
              </div>
            )}

            {/* 张数与红蓝黄信号球独立四格 */}
            <div className="grid grid-cols-4 gap-1.5 text-label-sm">
              <div className="px-2 py-1.5 rounded-sm bg-surface border border-hairline-subtle flex flex-col justify-center">
                <span className="text-micro text-fg-muted">总张数</span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    validationResult.totalCards === 50 ? 'text-emerald-ink' : 'text-vermilion-ink'
                  }`}
                >
                  {validationResult.totalCards}/50
                </span>
              </div>
              <div className="px-2 py-1.5 rounded-sm bg-orbTint-red-soft border border-orbTint-red-border flex flex-col justify-center">
                <span className="text-micro text-orbTint-red-ink">红球 R</span>
                <span className="font-mono tabular-nums font-bold text-fg">
                  {validationResult.redOrbCount}/4
                </span>
              </div>
              <div className="px-2 py-1.5 rounded-sm bg-orbTint-blue-soft border border-orbTint-blue-border flex flex-col justify-center">
                <span className="text-micro text-orbTint-blue-ink">蓝球 B</span>
                <span className="font-mono tabular-nums font-bold text-fg">
                  {validationResult.blueOrbCount}/4
                </span>
              </div>
              <div className="px-2 py-1.5 rounded-sm bg-orbTint-yellow-soft border border-orbTint-yellow-border flex flex-col justify-center">
                <span className="text-micro text-orbTint-yellow-ink">黄球 Y</span>
                <span className="font-mono tabular-nums font-bold text-fg">
                  {validationResult.yellowOrbCount}/4
                </span>
              </div>
            </div>

            {/* 费用曲线 + 卡类分布 */}
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-7 rounded-sm bg-surface border border-hairline-subtle px-2.5 pt-1.5 pb-1.5">
                <div className="font-mono text-micro uppercase text-fg-muted mb-1 flex justify-between">
                  <span>COST CURVE</span>
                  {selectedCost !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setSelectedCost('ALL')}
                      className="text-cobalt-ink hover:underline cursor-pointer"
                    >
                      清费({selectedCost})
                    </button>
                  )}
                </div>
                <div className="h-12 flex items-end gap-1">
                  {costCurve.map((count, cost) => {
                    const heightPercent = Math.round((count / maxCurveCount) * 100);
                    const isCostSelected = selectedCost === String(cost);
                    return (
                      <button
                        key={cost}
                        type="button"
                        onClick={() =>
                          setSelectedCost(isCostSelected ? 'ALL' : String(cost))
                        }
                        className="flex-1 flex flex-col items-center h-full justify-end group/bar cursor-pointer"
                        title={`点击筛选 ${cost} 费卡牌 (${count} 张)`}
                      >
                        <span className="font-mono text-micro text-fg-secondary leading-none mb-0.5">
                          {count > 0 ? count : ''}
                        </span>
                        <div
                          style={{ height: `${Math.max(heightPercent, count > 0 ? 12 : 4)}%` }}
                          className={`w-full min-h-0.5 rounded-xs transition-all duration-base ease-enter ${
                            isCostSelected
                              ? 'bg-vermilion'
                              : count > 0
                                ? 'bg-cobalt/80 group-hover/bar:bg-cobalt'
                                : 'bg-sunken'
                          }`}
                        />
                        <span className="font-mono text-micro text-fg-muted mt-0.5 leading-none">
                          {cost === 7 ? '7+' : cost}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="col-span-5 rounded-sm bg-surface border border-hairline-subtle px-2.5 py-1.5 flex flex-col justify-between text-micro">
                <span className="font-mono uppercase text-fg-muted">COMPOSITION</span>
                <div className="space-y-1 font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-cobalt-ink">角色</span>
                    <span className="text-fg font-semibold">{typeBreakdown.roleCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-amber-ink">道具</span>
                    <span className="text-fg font-semibold">{typeBreakdown.itemCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-vermilion-ink">战术</span>
                    <span className="text-fg font-semibold">{typeBreakdown.tacticsCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fg-secondary">信号球</span>
                    <span className="text-fg font-semibold">{typeBreakdown.orbCount}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 中间主卡单列表 */}
          <div className="flex-1 overflow-y-auto p-3 space-y-1.5 min-h-0">
            <div className="flex justify-between items-center text-label-sm text-fg-muted pb-1.5 border-b border-hairline-subtle">
              <span className="font-mono">已投入 ({deckEntries.length} 种)</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setDeckSortBy((s) => (s === 'COST_ASC' ? 'TYPE_GROUP' : 'COST_ASC'))
                  }
                  className="inline-flex items-center gap-1 text-micro text-fg-secondary hover:text-fg cursor-pointer"
                >
                  <ArrowUpDown className="w-3 h-3" />
                  <span>{deckSortBy === 'COST_ASC' ? '按费用' : '按卡类'}</span>
                </button>
                <span className="text-hairline-primary">|</span>
                <button
                  type="button"
                  onClick={() => setDeckEntries([])}
                  className="text-micro text-fg-muted hover:text-vermilion-ink transition-colors cursor-pointer"
                >
                  清空
                </button>
              </div>
            </div>

            {sortedDeckEntries.map(({ entry, card, originalIdx }) => {
              const coreNum = extractCoreCardNumber(entry.cardNumber || card.cardNumber);
              const totalCount = cardNumberTotalCounts.get(coreNum) || 0;
              const isCardNumberMax = totalCount >= 4;
              const entryKey = entry.variantKey || entry.cardId || `${originalIdx}`;
              const isSelected = activeCardForPanel?.id === card.id;

              return (
                <div key={`${entryKey}_${originalIdx}`} className="group/row flex items-center gap-1">
                  <div className="flex-1 min-w-0">
                    <DeckEntryListItem
                      card={card}
                      entry={entry}
                      count={entry.count}
                      isCardNumberMax={isCardNumberMax}
                      isSelected={isSelected}
                      onSelect={() => setSelectedCardForDetail(card as any)}
                      onLongPress={() => setInspectedCard(card as any)}
                      onAdd={() => {
                        const variantEntry = (card as any).variantKey
                          ? (card as CardVariantEntry)
                          : ALL_CARD_VARIANT_ENTRIES.find(
                              (v) => v.imageUrl === entry.imageUrl || v.cardNumber === card.cardNumber,
                            );
                        if (variantEntry) {
                          handleAddCard(variantEntry);
                        } else if (totalCount < 4) {
                          const next = [...deckEntries];
                          next[originalIdx] = {
                            ...next[originalIdx]!,
                            count: next[originalIdx]!.count + 1,
                          };
                          setDeckEntries(next);
                        }
                      }}
                      onRemove={() => handleRemoveCard(entry.variantKey || entry.cardId)}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="删除该卡全部投入"
                    onClick={() => handleDeleteEntry(entry.variantKey || entry.cardId)}
                    className="h-7 w-7 rounded-sm inline-flex items-center justify-center text-fg-subtle hover:text-vermilion-ink hover:bg-vermilion-soft transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* 底部可折叠卡牌检视抽屉 */}
          <div className="border-t border-hairline-primary bg-surface-2 shrink-0">
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setInspectorOpen((v) => !v)}
                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
              >
                {inspectorOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 text-cobalt-ink shrink-0" />
                )}
                {activeCardForPanel ? (
                  <div className="min-w-0 flex items-center gap-1.5 text-label-sm">
                    <span className="font-mono text-micro text-cobalt-ink shrink-0">
                      {activeCardForPanel.cardNumber}
                    </span>
                    <span className="font-semibold text-fg truncate">
                      {activeCardForPanel.name}
                    </span>
                    {activeCardForPanel.basePP !== undefined && (
                      <span className="font-mono text-micro text-fg-muted shrink-0">
                        {activeCardForPanel.basePP}/{activeCardForPanel.baseDP ?? 0}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="font-mono text-eyebrow uppercase text-fg-muted">
                    CARD INSPECTOR
                  </span>
                )}
              </button>

              {activeCardForPanel && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setInspectedCard(activeCardForPanel)}
                    className="px-2 py-0.5 rounded-sm border border-cobalt-border text-micro text-cobalt-ink hover:bg-cobalt-soft cursor-pointer"
                  >
                    大图
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorOpen((v) => !v)}
                    className="px-2 py-0.5 rounded-sm border border-hairline-primary text-micro text-fg-secondary hover:text-fg cursor-pointer"
                  >
                    {inspectorOpen ? '收起' : '详情'}
                  </button>
                </div>
              )}
            </div>

            {inspectorOpen && (
              <div className="px-3 pb-3 max-h-72 overflow-y-auto border-t border-hairline-primary bg-surface/95">
                <CardDetailPanel
                  card={activeCardForPanel}
                  selectedImageUrl={activeCardForPanel?.imageUrl}
                  onOpenModal={() => {
                    if (activeCardForPanel) setInspectedCard(activeCardForPanel);
                  }}
                  customAction={
                    activeCardForPanel
                      ? (() => {
                          const coreNum = extractCoreCardNumber(activeCardForPanel.cardNumber);
                          const totalCount = cardNumberTotalCounts.get(coreNum) || 0;
                          const variantKey =
                            (activeCardForPanel as any).variantKey || activeCardForPanel.id;
                          const inDeckVariant =
                            variantSpecificCounts.get(variantKey) ||
                            (activeCardForPanel.imageUrl
                              ? variantSpecificCounts.get(activeCardForPanel.imageUrl)
                              : 0) ||
                            0;
                          const isMax = totalCount >= 4;

                          return (
                            <div className="flex items-center gap-1.5 font-num text-caption">
                              {inDeckVariant > 0 && (
                                <Button
                                  variant="danger"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRemoveCard(variantKey);
                                  }}
                                >
                                  -1
                                </Button>
                              )}
                              <span className="text-fg-secondary px-1">
                                本版 {inDeckVariant} · 同号 {totalCount}/4
                              </span>
                              <Button
                                variant="cobalt"
                                size="sm"
                                disabled={isMax}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const targetVariant = (activeCardForPanel as any).variantKey
                                    ? (activeCardForPanel as CardVariantEntry)
                                    : ALL_CARD_VARIANT_ENTRIES.find(
                                        (v) => v.cardNumber === activeCardForPanel.cardNumber,
                                      );
                                  if (targetVariant) handleAddCard(targetVariant);
                                }}
                              >
                                +1 投入
                              </Button>
                            </div>
                          );
                        })()
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* 高清检视弹窗 */}
      <CardDetailModal
        card={inspectedCard}
        isOpen={Boolean(inspectedCard)}
        selectedImageUrl={inspectedCard?.imageUrl}
        onClose={() => setInspectedCard(null)}
        actionButton={
          inspectedCard
            ? (() => {
                const coreNum = extractCoreCardNumber(inspectedCard.cardNumber);
                const totalCount = cardNumberTotalCounts.get(coreNum) || 0;
                const variantKey = (inspectedCard as any).variantKey || inspectedCard.id;
                const inDeckVariant =
                  variantSpecificCounts.get(variantKey) ||
                  (inspectedCard.imageUrl
                    ? variantSpecificCounts.get(inspectedCard.imageUrl)
                    : 0) ||
                  0;
                const isMax = totalCount >= 4;

                return (
                  <div className="flex items-center gap-2">
                    {inDeckVariant > 0 && (
                      <Button
                        variant="danger"
                        size="md"
                        onClick={() => handleRemoveCard(variantKey)}
                      >
                        移除 1 张 (本版 {inDeckVariant})
                      </Button>
                    )}
                    <Button
                      variant="cobalt"
                      size="md"
                      disabled={isMax}
                      onClick={() => {
                        const targetVariant = (inspectedCard as any).variantKey
                          ? (inspectedCard as CardVariantEntry)
                          : ALL_CARD_VARIANT_ENTRIES.find(
                              (v) => v.cardNumber === inspectedCard.cardNumber,
                            );
                        if (targetVariant) handleAddCard(targetVariant);
                      }}
                    >
                      {isMax ? '同编号已达 4 张上限' : `投入卡组 (+1 · 同号 ${totalCount}/4)`}
                    </Button>
                  </div>
                );
              })()
            : undefined
        }
      />
    </div>
  );
}
