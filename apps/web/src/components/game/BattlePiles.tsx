'use client';

import React from 'react';
import { Archive, Layers } from 'lucide-react';
import type { CardInstance } from '@zhanshuang/shared';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';

interface BattlePilesProps {
  count: number;
  graveyard: CardInstance[];
  opponent?: boolean;
  onOpen: () => void;
  onHover: (card: CardInstance | null) => void;
}

/** 牌组只显示张数，墓地提供公开顶牌的预览与完整检视。 */
export const BattlePiles = React.memo(function BattlePiles({
  count, graveyard, opponent, onOpen, onHover,
}: BattlePilesProps) {
  const owner = opponent ? '对手' : '我方';
  const top = graveyard[graveyard.length - 1];
  const def = top ? findCardByNumberOrId(top.cardNumber || top.cardId) : null;
  return (
    <div className="orbit-pile-group text-hud text-fg-secondary">
      <div className="orbit-pile" title={`${owner}牌组剩余 ${count} 张`}>
        <span className="orbit-pile-label"><Layers aria-hidden="true" />牌组</span>
        <strong className={`font-num ${count <= 5 ? 'text-amber-ink' : 'text-fg'}`}>{count}</strong>
      </div>
      <button type="button" onClick={onOpen}
        onMouseEnter={() => { if (top) onHover(top); }}
        onMouseLeave={() => onHover(null)}
        aria-label={`检视${owner}墓地 (${graveyard.length}张)`}
        title={`点击检视${owner}墓地 (${graveyard.length}张)`}
        className="orbit-pile cursor-pointer hover:text-cobalt-ink">
        <span className="orbit-pile-label"><Archive aria-hidden="true" />墓地</span>
        {def?.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img alt={def.name} src={getCardThumbnailUrl(def.imageUrl, def.cardNumber)}
            onError={(e) => handleThumbnailError(e, def.imageUrl)}
            className="orbit-grave-top rounded-card object-cover" />
        )}
        <strong className="font-num text-cobalt-ink">{graveyard.length}</strong>
      </button>
    </div>
  );
});
