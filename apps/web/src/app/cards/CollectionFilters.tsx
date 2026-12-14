import React from 'react';
import { Select } from '@/components/ui';
import { CardType } from '@zhanshuang/shared';
import { CardVariantEntry } from '@/lib/cards-data';
import {
  PACKAGE_OPTIONS,
  KIND_OPTIONS,
  COST_OPTIONS,
  ATTR_OPTIONS,
  RARITY_OPTIONS,
  VARIANT_OPTIONS,
  CardsBrowserState,
} from '@/lib/cards-browser-state';

export type CollectionFilters = Pick<CardsBrowserState,
  'searchQuery' | 'selectedAttr' | 'selectedKind' | 'selectedPackage' |
  'selectedCost' | 'selectedRarity' | 'selectedVariant'
>;

/** 图鉴、编辑器共用同一套异画与卡包筛选，保留旧链接中的卡类别名。 */
export function matchesCollection(card: CardVariantEntry, filters: CollectionFilters) {
  const {
    searchQuery, selectedPackage, selectedRarity, selectedVariant, selectedKind, selectedAttr, selectedCost,
  } = filters;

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
    if (selectedCost === '7+' ? card.cost < 7 : card.cost !== Number(selectedCost)) return false;
  }

  return true;
}

const settings = [
  ['selectedPackage', '卡包与预组', PACKAGE_OPTIONS],
  ['selectedKind', '卡牌种类', KIND_OPTIONS],
  ['selectedAttr', '属性', ATTR_OPTIONS],
  ['selectedCost', '费用', COST_OPTIONS],
  ['selectedRarity', '稀有度', RARITY_OPTIONS],
  ['selectedVariant', '异画', VARIANT_OPTIONS],
] as const;

export function CollectionFilterFields({ filters, onChange, editor = false }: {
  filters: CollectionFilters;
  onChange: (patch: Partial<CollectionFilters>) => void;
  editor?: boolean;
}) {
  return (
    <div className={editor ? 'pool-fields' : 'archive-fields'}>
      {settings.map(([key, label, options]) => (
        <Select
          key={key}
          label={label}
          value={filters[key]}
          onChange={(event) => onChange({ [key]: event.target.value })}
          containerClassName="min-w-0"
        >
          {options.map((option) => {
            const value = typeof option === 'string' ? option : option.id;
            const text = typeof option === 'string' ? option === 'ALL' ? '全部' : option : option.label;
            if ((value === '辅助机' || value === '装备') && filters[key] !== value) return null;
            return <option key={value} value={value} className="bg-surface text-fg">{text}</option>;
          })}
          {editor && key === 'selectedCost' && <option value="7+">7 费及以上</option>}
        </Select>
      ))}
    </div>
  );
}
