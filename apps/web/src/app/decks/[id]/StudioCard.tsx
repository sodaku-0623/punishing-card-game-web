'use client';

import { Minus, Plus, Trash2, ZoomIn } from 'lucide-react';
import { useLongPress } from '@/hooks/useLongPress';
import { CardData, CardVariantEntry, formatCardType, getAttributeDisplay } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';

interface StudioCardProps {
  card: CardData | CardVariantEntry;
  count: number;
  total: number;
  mode: 'GRID' | 'LIST' | 'DECK';
  onInspect: () => void;
  onAdd: () => void;
  onRemove: () => void;
  onDelete?: () => void;
  onSelect?: () => void;
  selected?: boolean;
}

export default function StudioCard({
  card, count, total, mode, onInspect, onAdd, onRemove, onDelete, onSelect, selected,
}: StudioCardProps) {
  const handlers = useLongPress({ onLongPress: onInspect, onClick: onSelect ?? onInspect });
  const max = total >= 4;
  const variant = 'variantBadge' in card ? card.variantBadge : card.rarity;
  return (
    <article
      className="studio-card rounded-panel"
      data-view={mode}
      data-chosen={count > 0}
      data-selected={selected}
    >
      <button
        type="button"
        {...handlers}
        title={`${card.name} · ${card.cardNumber} · ${variant || '原画'}`}
        aria-label={`查看${card.name}详情`}
        className="studio-inspect"
      >
        <img
          className="aspect-card rounded-sm shadow-xs object-contain bg-sunken"
          src={getCardThumbnailUrl(card.imageUrl, card.cardNumber)}
          loading="lazy" alt=""
          onError={(e) => handleThumbnailError(e, card.imageUrl || `/cards/${card.cardNumber}.png`)}
        />
        <span className="min-w-0 text-left grow">
          <span className="block font-semibold truncate text-body-sm">{card.name}</span>
          <span className="block text-caption text-fg-muted truncate">
            <strong className="text-cobalt-ink">{card.cost}费</strong> · {mode === 'DECK' ? card.cardNumber : variant}
          </span>
          {mode === 'LIST' && (
            <>
              <span className="block text-caption text-fg-secondary mt-1">
                {card.cardNumber} · {getAttributeDisplay(card.attribute, card.attributeName).name} · {formatCardType(card.cardType, card.isInstant)}
                {card.basePP !== undefined && ` · PP ${card.basePP} / DP ${card.baseDP ?? 0}`}
              </span>
              <span className="mt-1 text-caption text-fg-secondary line-clamp-2">{card.rulesText}</span>
            </>
          )}
        </span>
      </button>
      <div className="studio-stepper">
        <button type="button" disabled={!count} onClick={onRemove} aria-label={`减少一张${card.name}`}><Minus size={15} /></button>
        <span className="text-center font-mono text-caption flex-1" title={`此卡面 ${count} 张，同编号 ${total}/4 张`}>
          {mode === 'DECK' ? count : <>{count}<small className="text-fg-muted"> / 4</small></>}
        </span>
        <button className="studio-plus" type="button" disabled={max} onClick={onAdd}
          aria-label={`增加一张${card.name}`} title={max ? '同编号已达上限' : '加入卡组'}>
          <Plus size={15} />
        </button>
        {onDelete && (
          <button type="button" onClick={onDelete} aria-label={`移除全部${card.name}`} title="移除本卡面全部投入">
            <Trash2 size={14} />
          </button>
        )}
        {onSelect && mode !== 'DECK' && (
          <button type="button" onClick={onInspect} aria-label={`放大${card.name}`} title="放大卡面"><ZoomIn size={15} /></button>
        )}
      </div>
      {mode !== 'DECK' && total !== count && (
        <span className="text-caption text-amber-ink col-span-full text-center">含异画共 {total}/4 张</span>
      )}
    </article>
  );
}
