'use client';

import React from 'react';
import '@/styles/game-cards.css';
import { Layers, Orbit } from 'lucide-react';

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
    <div className="relative flex flex-col items-center justify-center p-1 rounded-panel border border-hairline-primary bg-surface/95 shadow-ceramic w-full select-none">
      <div className="text-hud text-fg-muted mb-0.5 flex items-center justify-between w-full px-0.5">
        <span className="flex items-center gap-1 truncate">
          <Layers className="w-3 h-3 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        {isLowDeck && (
          <span className="px-1 rounded-xs bg-amber-soft border border-amber-border text-amber-ink font-num font-semibold">
            将尽
          </span>
        )}
      </div>

      <div className="relative w-12 xl:w-14">
        {cardCount > 2 && (
          <div
            aria-hidden="true"
            className="absolute inset-0 translate-x-1 translate-y-1 rounded-card border border-hairline-primary bg-sunken"
          />
        )}
        <div
          className={`orbit-card-back relative w-full aspect-card rounded-card overflow-hidden border shadow-card-physical flex flex-col items-center justify-center p-1 ${
            isLowDeck
              ? 'border-amber-border'
              : isMyDeck
                ? 'border-cobalt-border'
                : 'border-vermilion-border'
          }`}
        >
          <Orbit className="w-5 h-5 mb-4" />
          <div
            className={`absolute bottom-1 inset-x-1 py-0.5 rounded-xs bg-elevated/95 text-caption text-center font-num tabular-nums font-bold border shadow-ceramic ${
              isLowDeck ? 'text-amber-ink border-amber-border' : 'text-fg border-hairline-primary'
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
