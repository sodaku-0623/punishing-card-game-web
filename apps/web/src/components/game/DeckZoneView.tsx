'use client';

import React from 'react';
import { Layers } from 'lucide-react';

interface DeckZoneViewProps {
  cardCount: number;
  label?: string;
  isMyDeck?: boolean;
}

export const DeckZoneView: React.FC<DeckZoneViewProps> = React.memo(({
  cardCount,
  label = '牌库',
  isMyDeck = true,
}) => {
  const isLowDeck = cardCount > 0 && cardCount <= 5;
  return (
    <div className="relative flex flex-col items-center justify-center p-1.5 border border-line bg-ink-900/85 w-full select-none">
      <div className="text-hud text-fg-muted mb-1 flex items-center justify-between w-full px-0.5">
        <span className="flex items-center gap-1 truncate">
          <Layers className="w-3 h-3 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        {isLowDeck && (
          <span className="px-1 bg-gold-300/15 border border-gold-300/60 text-gold-300 font-num">
            LOW
          </span>
        )}
      </div>

      <div className="relative w-14 sm:w-16">
        {cardCount > 2 && (
          <div
            aria-hidden="true"
            className="absolute inset-0 translate-x-1 translate-y-1 rounded-card border border-line bg-ink-950/80"
          />
        )}
        <div
          className={`relative w-full aspect-card rounded-card overflow-hidden border bg-ink-950 flex flex-col items-center justify-center p-1 ${
            isLowDeck
              ? 'border-gold-300/70'
              : isMyDeck
                ? 'border-teal-400/45'
                : 'border-crimson-500/45'
          }`}
        >
          <div className="w-full h-full border border-crimson-500/30 flex flex-col items-center justify-center p-1 bg-crimson-700/10">
            <div className="h-5 w-5 border border-crimson-500/60 flex items-center justify-center font-display text-hud text-crimson-400 font-bold mb-0.5">
              PR
            </div>
            <span className="font-display text-hud text-fg-muted text-center leading-none">
              DECK
            </span>
          </div>

          <div
            className={`absolute bottom-1 inset-x-1 py-0.5 bg-ink-950/90 text-caption text-center font-num tabular-nums font-bold border ${
              isLowDeck ? 'text-gold-300 border-gold-300/60' : 'text-fg border-line'
            }`}
          >
            {cardCount}
          </div>
        </div>
      </div>
    </div>
  );
});

DeckZoneView.displayName = 'DeckZoneView';
