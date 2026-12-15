'use client';

import React from 'react';
import { CardInstance } from '@zhanshuang/shared';
import { findCardByNumberOrId, formatCardType } from '@/lib/cards-data';
import { Archive, Play, Zap } from 'lucide-react';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { Button, Dialog } from '@/components/ui';
import type { ActivatedAbilityOption, NonHandPlayAction } from '@/lib/battle-actions';

interface GraveyardModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: CardInstance[];
  title?: string;
  isFriendly?: boolean;
  abilityOptionsByCardId?: Record<string, ActivatedAbilityOption[]>;
  nonHandActionsByCardId?: Record<string, NonHandPlayAction>;
  onActivateAbility?: (card: CardInstance, abilityIndex: number) => void;
  onNonHandPlay?: (card: CardInstance, action: NonHandPlayAction) => void;
  onSelectCard?: (card: CardInstance) => void;
  onLongPress?: (card: CardInstance) => void;
}

export function GraveyardModal({
  isOpen,
  onClose,
  cards,
  title = '墓地卡牌清单',
  isFriendly = false,
  abilityOptionsByCardId,
  nonHandActionsByCardId,
  onActivateAbility,
  onNonHandPlay,
  onSelectCard,
  onLongPress,
}: GraveyardModalProps) {
  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title={title}
      subtitle={`墓地 · ${cards.length} 张`}
      size="xl"
      blurBackdrop
      allowPeekBoard
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          关闭检视
        </Button>
      }
    >
      <div className="select-none">
        {cards.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-fg-muted text-caption">
            <Archive className="w-10 h-10 stroke-1 mb-2 text-fg-disabled" />
            <span>当前墓地为空</span>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {cards.map((c, idx) => {
              const def = findCardByNumberOrId(c.cardNumber || c.cardId);
              const abilityOpts = isFriendly ? abilityOptionsByCardId?.[c.instanceId] ?? [] : [];
              const nonHandAction = isFriendly ? nonHandActionsByCardId?.[c.instanceId] : undefined;

              return (
                <div
                  key={`${c.instanceId}-${idx}`}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onLongPress?.(c);
                  }}
                  className="relative group rounded-panel border border-hairline-primary bg-surface-2 p-2 flex flex-col items-center hover:border-cobalt-border hover:bg-surface shadow-ceramic transition-colors duration-fast cursor-pointer"
                >
                  <button
                    type="button"
                    onClick={() => onSelectCard?.(c)}
                    aria-label={`查看 ${def?.name || c.cardNumber} 的详情`}
                    className="relative w-full aspect-card rounded-card overflow-hidden bg-sunken"
                  >
                    {def?.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={getCardThumbnailUrl(def.imageUrl, def.cardNumber)}
                        onError={(e) => handleThumbnailError(e, def.imageUrl)}
                        loading="lazy"
                        alt={def.name}
                        className="w-full h-full object-cover transition-transform duration-fast group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-caption font-num text-fg-muted">
                        {c.cardNumber}
                      </div>
                    )}
                  </button>

                  <button type="button" className="text-center w-full mt-1" onClick={() => onSelectCard?.(c)}>
                    <div className="text-hud text-cobalt-ink">{formatCardType(def?.cardType, def?.isInstant)}</div>
                    <div className="text-caption font-semibold text-fg truncate">
                      {def?.name || c.cardNumber}
                    </div>
                    <div className="text-hud text-fg-muted font-num">
                      {c.cardNumber}
                    </div>
                  </button>

                  {isFriendly && (abilityOpts.length > 0 || nonHandAction) && (
                    <div className="w-full flex flex-col gap-1 mt-1.5">
                      {abilityOpts.map((opt) => (
                        <button
                          key={`gy-act-${c.instanceId}-${opt.abilityIndex}`}
                          type="button"
                          disabled={opt.disabled}
                          title={opt.disabled ? opt.reason : opt.label}
                          onClick={(e) => {
                            e.stopPropagation();
                            onActivateAbility?.(c, opt.abilityIndex);
                            onClose();
                          }}
                          className="w-full px-2 py-1 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Zap className="w-3 h-3 fill-current shrink-0" />
                          <span>发动【起】</span>
                        </button>
                      ))}

                      {nonHandAction && onNonHandPlay && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNonHandPlay(c, nonHandAction);
                          }}
                          className="w-full px-2 py-1 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-ceramic"
                        >
                          <Play className="w-3 h-3 shrink-0" />
                          <span>{nonHandAction.label}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
}
