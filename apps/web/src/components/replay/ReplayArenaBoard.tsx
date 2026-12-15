'use client';

import React, { useState } from 'react';
import { Layers, Lock, Orbit, Shield, Trophy, Users, Zap } from 'lucide-react';
import type { CardInstance, PublicGameState } from '@zhanshuang/shared';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { getDisplayStats } from '@/lib/card-stats';
import { getSlotOccupancy } from '@/lib/battle-actions';
import { resolveOrbDisplayInfo } from '@/lib/signal-orbs';
import type { ReplayBoardPerspective, ReplayPov, ReplaySideSnapshot, ReplayStepEntry } from '@/lib/replay-engine';
import { ReplayStepSpotlight } from './ReplayStepSpotlight';

interface ReplayArenaBoardProps {
  boardPerspective: ReplayBoardPerspective;
  simState: PublicGameState;
  winnerUserId?: string | null;
  selectedCardId?: string | null;
  pov: ReplayPov;
  prevStep: ReplayStepEntry | null;
  currStep: ReplayStepEntry | null;
  stepEventsSummary: string[];
  playerNamesMap: Record<string, string>;
  onSelectCard: (card: CardInstance) => void;
  onShowEvents?: () => void;
}

type SeatProps = Pick<ReplayArenaBoardProps, 'simState' | 'winnerUserId' | 'selectedCardId' | 'onSelectCard'> & {
  side: ReplaySideSnapshot;
  top?: boolean;
};

function CardFace({ card }: { card: CardInstance }) {
  const def = findCardByNumberOrId(card.cardNumber || card.cardId);
  const image = card.imageUrl || def?.imageUrl;
  return (
    <span className="relative block h-full w-full overflow-hidden rounded-card bg-sunken">
      <span className="absolute inset-0 flex items-center justify-center text-micro text-fg-muted break-all">{card.cardNumber}</span>
      {image && (
        <img key={image} alt="" className="relative h-full w-full object-fill" loading="lazy"
          src={getCardThumbnailUrl(image, card.cardNumber)}
          onError={(event) => handleThumbnailError(event, image, card.cardNumber)} />
      )}
    </span>
  );
}

function ReplayField({ side, simState, onSelectCard, selectedCardId }: SeatProps) {
  const cards = simState.publicCards ?? {};
  return (
    <div className="replay-lanes">
      {[0, 1, 2, 3, 4].map((slotIndex) => {
        const slot = side.slots.find((s) => s.slotIndex === slotIndex) ?? { slotIndex };
        const { card, kind } = getSlotOccupancy(slot, cards);
        if (!card) return (
          <div key={slotIndex} className="replay-slot replay-vacant" aria-label={`空卡位 ${slotIndex + 1}`}>
            <Orbit size={22} strokeWidth={1} />
            <span className="font-num text-caption">0{slotIndex + 1}</span>
          </div>
        );
        const def = findCardByNumberOrId(card.cardNumber || card.cardId);
        const name = def?.name || card.cardNumber;
        const stats = getDisplayStats(card, def);
        const equips = new Set([card.attachedEquipmentId, ...(card.extraAttachedEquipmentIds ?? [])].filter(Boolean)).size;
        const partner = card.partnerCardId ? cards[card.partnerCardId] : undefined;
        const underneath = card.underneathCardIds?.length ?? 0;
        const status = [card.isFrozen && '冰冻', !card.isReady && '横置', kind === 'ASSIST' && '辅助机',
          kind === 'STANDALONE_EQUIPMENT' && '装备', underneath > 0 && `下方 ${underneath} 张`].filter(Boolean).join(' · ');
        return (
          <button key={slotIndex} type="button" className="replay-slot replay-occupied"
            onClick={() => onSelectCard(card)} aria-pressed={selectedCardId === card.instanceId}
            aria-label={`查看卡位 ${slotIndex + 1} ${name} ${status}`} title={`${name} ${status}`}>
            <span className={`replay-face ${!card.isReady ? 'replay-rested' : ''}`}><CardFace card={card} /></span>
            <span className="replay-attachments text-micro">
              {card.isFrozen && <span className="text-frost">冰冻</span>}
              {equips > 0 && <span title="已装备"><Shield size={11} />{equips}</span>}
              {partner && <span title={findCardByNumberOrId(partner.cardNumber || partner.cardId)?.name || '搭档'}><Users size={12} /></span>}
              {underneath > 0 && <span title="下方牌"><Layers size={11} />{underneath}</span>}
            </span>
            <span className="replay-readout text-micro font-num">
              {kind === 'ROLE' ? (
                <>
                  <span title="力量 PP" className={stats.ppBonus > 0 ? 'text-emerald-ink' : stats.ppBonus < 0 ? 'text-vermilion-ink' : undefined}>
                    {stats.pp}
                  </span>
                  <span title="破坏 DP" className="text-amber-ink">{stats.dp}</span>
                </>
              ) : kind === 'ASSIST' ? '辅助机' : '装备'}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ReplaySeat(props: SeatProps) {
  const { side, onSelectCard, selectedCardId, simState, winnerUserId, top } = props;
  const [zone, setZone] = useState<'hand' | 'cost' | 'graveyard'>('hand');
  const { playerState } = side;
  const erosion = playerState?.erosionCount ?? 0;
  const active = simState.activePlayerId === side.playerId;
  const seat = side.seatOrder === 0 ? 'P1' : 'P2';
  const zones = [
    { key: 'hand', label: '手牌', count: side.handCount, cards: side.handCards },
    { key: 'cost', label: '费用', count: `${playerState?.availableOpenCostCount ?? 0}/${playerState?.totalCostCount ?? 0}`, cards: side.costCards },
    { key: 'graveyard', label: '墓地', count: side.graveyardCards.length, cards: side.graveyardCards },
  ] as const;
  const current = zones.find((item) => item.key === zone)!;
  return (
    <section className={`replay-seat ${top ? 'replay-north' : ''}`} aria-label={`${seat} 战区`}
      data-seat={seat} data-active={active}>
      <div className="replay-bio">
        <div className="flex gap-2 items-center">
          <div className="replay-seal font-num text-body font-semibold">{seat}</div>
          <div className="min-w-0">
            <strong title={side.playerId} className="block truncate text-caption">{side.playerId}</strong>
            <span className="replay-initiative text-micro">
              {side.playerId === winnerUserId ? <><Trophy size={12} /> 胜者</> : active ? '行动方' : '等待方'}
            </span>
          </div>
        </div>
        <div className="replay-erosion">
          <div className="flex justify-between text-caption gap-2">
            <span>侵蚀 <b className="font-num text-vermilion-ink">{erosion}/7</b></span>
            <span>牌组 <b className="font-num">{side.deckCount}</b></span>
          </div>
          <div aria-hidden="true" className="flex gap-0.5 mt-1">
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i < erosion ? 'bg-vermilion' : 'bg-hairline-primary'}`} />
            ))}
          </div>
        </div>
        <div className="replay-orbs" aria-label="信号球区">
          {side.orbCards.length === 0 && <span className="text-caption text-fg-muted">暂无信号球</span>}
          {side.orbCards.map((orb, index) => {
            const info = resolveOrbDisplayInfo(orb, index);
            const bg = { RED: 'bg-orb-red', BLUE: 'bg-orb-blue', YELLOW: 'bg-orb-yellow', UNKNOWN: 'bg-hairline-strong' }[info.color];
            return (
              <button type="button" key={orb.instanceId} disabled={!info.isFaceUp}
                onClick={() => onSelectCard(orb)} aria-pressed={orb.instanceId === selectedCardId}
                className="replay-orb text-micro" title={info.name}>
                <i aria-hidden="true" className={`rounded-full w-2 h-2 ${bg}`} />
                {info.label}{info.orbValue > 1 && `×${info.orbValue}`}
              </button>
            );
          })}
        </div>
      </div>
      <ReplayField {...props} />
      <div className="replay-reserve">
        <div role="group" aria-label={`${seat} 查看区域`} className="flex gap-1 shrink-0">
          {zones.map((item) => (
            <button type="button" key={item.key} aria-pressed={zone === item.key}
              title={item.key === 'cost' ? '可用明费 / 总费用' : item.label}
              onClick={() => setZone(item.key)}
              className="replay-zone text-caption">
              {item.label} <b className="font-num">{item.count}</b>
              {item.key === 'cost' && !!playerState?.hiddenCostCount && ` · 暗${playerState.hiddenCostCount}`}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 h-10 min-w-0 overflow-x-auto">
          {side.processingCards.length > 0 && (
            <span className="flex items-center gap-1 text-amber-ink shrink-0 text-caption">
              <Zap size={13} /> 处理区/浮空
            </span>
          )}
          {side.processingCards.map((card) => (
            <button key={card.instanceId} type="button" onClick={() => onSelectCard(card)}
              className="rounded-full bg-amber-soft text-amber-ink shrink-0 px-2 py-1 text-caption">
              {card.isAirborne && '浮空 · '}{findCardByNumberOrId(card.cardNumber || card.cardId)?.name || card.cardNumber}
            </button>
          ))}
          {zone === 'hand' && !side.isHandVisible ? (
            <span className="text-caption text-fg-muted inline-flex items-center gap-1 shrink-0"><Lock size={12} /> 对方手牌已隐藏</span>
          ) : current.cards.length === 0 ? (
            <span className="text-caption text-fg-muted shrink-0">{current.label}区为空</span>
          ) : current.cards.map((card) => {
            const hidden = card.cardNumber === 'HIDDEN_COST' || card.instanceId.startsWith('hidden-cost:');
            const name = hidden ? '暗费' : findCardByNumberOrId(card.cardNumber || card.cardId)?.name || card.cardNumber;
            return (
              <button type="button" key={card.instanceId} disabled={hidden} aria-label={name}
                title={name} aria-pressed={card.instanceId === selectedCardId}
                className="replay-mini" onClick={() => onSelectCard(card)}>
                {hidden ? <Lock size={13} /> : <CardFace card={card} />}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function ReplayArenaBoard({
  boardPerspective: { topSide, bottomSide }, prevStep, currStep, stepEventsSummary, playerNamesMap,
  onShowEvents, ...props
}: ReplayArenaBoardProps) {
  return (
    <article className="replay-arena">
      <ReplaySeat key={topSide.playerId} side={topSide} top {...props} />
      <ReplayStepSpotlight {...{ prevStep, currStep, stepEventsSummary, playerNamesMap, onShowEvents }} />
      <ReplaySeat key={bottomSide.playerId} side={bottomSide} {...props} />
    </article>
  );
}
