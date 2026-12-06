'use client';

import React from 'react';
import {
  Archive,
  Coins,
  Hand,
  Layers,
  Moon,
  Shield,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import type { CardInstance, PublicGameState } from '@zhanshuang/shared';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { getDisplayStats } from '@/lib/card-stats';
import { getSlotOccupancy } from '@/lib/battle-actions';
import type {
  ReplayBoardPerspective,
  ReplayPov,
  ReplaySideSnapshot,
  ReplayStepEntry,
} from '@/lib/replay-engine';
import { SignalOrbQueueView } from '@/components/game/SignalOrbQueueView';
import { ErosionBar } from '@/components/game/ErosionBar';
import { Badge } from '@/components/ui';
import { ReplayStepSpotlight } from './ReplayStepSpotlight';

const EMPTY_ORB_IDS: string[] = [];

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
}

function ReplaySideHeader({
  side,
  label,
  isActive,
  isWinner,
}: {
  side: ReplaySideSnapshot;
  label: string;
  isActive: boolean;
  isWinner: boolean;
}) {
  const isTopAccent = side.seatOrder === 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-panel border border-hairline-primary bg-surface/95 shadow-ceramic text-caption">
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`px-2 py-px rounded-xs border font-num text-hud font-bold ${
            isTopAccent
              ? 'border-vermilion-border bg-vermilion-soft text-vermilion-ink'
              : 'border-cobalt-border bg-cobalt-soft text-cobalt-ink'
          }`}
        >
          {label}
        </span>
        <span className="font-semibold text-fg truncate max-w-32">{side.playerId}</span>
        {isActive && (
          <Badge variant="cobalt" className="text-hud">
            行动回合
          </Badge>
        )}
        {isWinner && (
          <Badge variant="amber" className="text-hud">
            <Trophy className="w-3 h-3 mr-0.5" />
            胜者
          </Badge>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 font-num tabular-nums text-hud text-fg-secondary">
        <span className="flex items-center gap-1" title="手牌数量">
          <Hand className="w-3 h-3 text-cobalt-ink" />
          手牌 {side.handCount}
        </span>
        <span className="flex items-center gap-1" title="牌组剩余">
          <Layers className="w-3 h-3 text-fg-muted" />
          牌组 {side.deckCount}
        </span>
        <span className="flex items-center gap-1" title="墓地张数">
          <Archive className="w-3 h-3 text-fg-muted" />
          墓地 {side.graveyardCards.length}
        </span>
        <span className="flex items-center gap-1 text-amber-ink font-semibold" title="费用区可用明费/总费与暗费">
          <Coins className="w-3 h-3" />
          费用 {side.playerState?.availableOpenCostCount ?? 0}/{side.playerState?.totalCostCount ?? 0}
          {(side.playerState?.hiddenCostCount ?? 0) > 0 && (
            <span className="text-airborne flex items-center gap-0.5">
              <Moon className="w-2.5 h-2.5" />
              暗{side.playerState.hiddenCostCount}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

function ReplayProcessingStrip({
  processingCards,
  onSelectCard,
}: {
  processingCards: CardInstance[];
  onSelectCard: (card: CardInstance) => void;
}) {
  if (processingCards.length === 0) return null;
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto px-2.5 py-1.5 rounded-panel border border-cobalt-border bg-cobalt-soft/60">
      <span className="text-hud text-cobalt-ink font-semibold flex items-center gap-1 shrink-0">
        <Zap className="w-3 h-3 fill-current" />
        <span>处理区/浮空：</span>
      </span>
      {processingCards.map((c) => {
        const def = findCardByNumberOrId(c.cardNumber || c.cardId);
        return (
          <button
            key={c.instanceId}
            type="button"
            onClick={() => onSelectCard(c)}
            className={`px-2 py-0.5 rounded-full border text-hud shrink-0 cursor-pointer transition-colors shadow-ceramic ${
              c.isAirborne
                ? 'border-amber-border bg-amber-soft text-amber-ink'
                : 'border-cobalt-border bg-surface text-fg hover:border-cobalt'
            }`}
          >
            {c.isAirborne ? '[浮空] ' : ''}
            {def?.name || c.cardNumber}
          </button>
        );
      })}
    </div>
  );
}

function ReplayBattlefieldRow({
  side,
  publicState,
  selectedCardId,
  onSelectCard,
}: {
  side: ReplaySideSnapshot;
  publicState: PublicGameState;
  selectedCardId?: string | null;
  onSelectCard: (card: CardInstance) => void;
}) {
  const publicCards = publicState.publicCards || {};
  return (
    <div className="grid grid-cols-5 gap-2">
      {[0, 1, 2, 3, 4].map((slotIdx) => {
        const slot = side.slots.find((s) => s.slotIndex === slotIdx) ?? { slotIndex: slotIdx };
        const occ = getSlotOccupancy(slot, publicCards);
        const card = occ.card;
        const def = card ? findCardByNumberOrId(card.cardNumber || card.cardId) : undefined;
        const stats = card ? getDisplayStats(card, def) : null;
        const equipIds = card
          ? Array.from(
              new Set(
                [card.attachedEquipmentId, ...(card.extraAttachedEquipmentIds ?? [])].filter(
                  (id): id is string => Boolean(id)
                )
              )
            )
          : [];
        const partnerCard = card?.partnerCardId ? publicCards[card.partnerCardId] : undefined;
        const partnerDef = partnerCard
          ? findCardByNumberOrId(partnerCard.cardNumber || partnerCard.cardId)
          : undefined;
        const underneathCount = card?.underneathCardIds?.length ?? 0;
        const isSelected = Boolean(card && selectedCardId === card.instanceId);

        if (!card) {
          return (
            <div
              key={slotIdx}
              className="h-28 xl:h-32 mx-auto aspect-card max-w-full rounded-panel border border-hairline-primary bg-board-zone/85 shadow-inset-well flex items-center justify-center text-hud font-num text-fg-muted"
            >
              0{slotIdx + 1}
            </div>
          );
        }

        return (
          <button
            key={slotIdx}
            type="button"
            onClick={() => onSelectCard(card)}
            aria-label={`查看卡位 ${slotIdx + 1} ${def?.name || card.cardNumber}`}
            className={`relative h-28 xl:h-32 mx-auto aspect-card max-w-full rounded-panel border p-1 bg-surface flex flex-col justify-between text-left transition-all cursor-pointer overflow-hidden shadow-card-physical ${
              isSelected
                ? 'border-cobalt ring-2 ring-cobalt/45 shadow-float'
                : 'border-hairline-primary hover:border-cobalt-border'
            }`}
          >
            <div className="relative flex-1 w-full overflow-hidden rounded-card bg-sunken">
              {def?.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={getCardThumbnailUrl(def.imageUrl, def.cardNumber)}
                  onError={(e) => handleThumbnailError(e, def.imageUrl)}
                  alt={def.name}
                  className={`w-full h-full object-cover transition-transform duration-fast ${
                    !card.isReady ? 'rotate-90 scale-75 opacity-75' : ''
                  }`}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-hud font-num text-fg-muted">
                  {card.cardNumber}
                </div>
              )}

              <div className="absolute top-0.5 left-0.5 flex flex-col gap-0.5">
                {!card.isReady && (
                  <span className="px-1 rounded-xs bg-elevated/95 border border-amber-border text-amber-ink text-hud font-semibold shadow-ceramic">
                    横
                  </span>
                )}
                {card.isFrozen && (
                  <span className="px-1 rounded-xs bg-elevated/95 border border-cobalt-border text-frost text-hud font-semibold shadow-ceramic">
                    冰
                  </span>
                )}
                {occ.kind === 'ASSIST' && (
                  <span className="px-1 rounded-xs bg-elevated/95 border border-cobalt-border text-cobalt-ink text-hud font-semibold shadow-ceramic">
                    辅
                  </span>
                )}
                {occ.kind === 'STANDALONE_EQUIPMENT' && (
                  <span className="px-1 rounded-xs bg-elevated/95 border border-amber-border text-amber-ink text-hud font-semibold shadow-ceramic">
                    装
                  </span>
                )}
              </div>

              {underneathCount > 0 && (
                <span className="absolute top-0.5 right-0.5 px-1 rounded-xs bg-elevated/95 border border-hairline-strong text-fg-secondary text-hud font-num shadow-ceramic">
                  下{underneathCount}
                </span>
              )}
            </div>

            <div className="pt-1 space-y-0.5 w-full">
              <div className="text-hud font-semibold text-fg truncate">
                {def?.name || card.cardNumber}
              </div>
              {stats && occ.kind === 'ROLE' && (
                <div className="flex items-center justify-between text-hud font-num tabular-nums">
                  <span
                    className={
                      stats.ppBonus > 0
                        ? 'text-emerald-ink font-bold'
                        : stats.ppBonus < 0
                          ? 'text-vermilion-ink font-bold'
                          : 'text-fg'
                    }
                  >
                    {stats.pp}
                  </span>
                  <span className="text-amber-ink">DP {stats.dp}</span>
                </div>
              )}
              {(equipIds.length > 0 || partnerCard) && (
                <div className="flex items-center gap-1 flex-wrap text-hud">
                  {equipIds.length > 0 && (
                    <span className="px-1 rounded-xs bg-amber-soft border border-amber-border text-amber-ink flex items-center gap-0.5">
                      <Shield className="w-2.5 h-2.5" />
                      {equipIds.length}
                    </span>
                  )}
                  {partnerCard && (
                    <span
                      className="px-1 rounded-xs bg-cobalt-soft border border-cobalt-border text-cobalt-ink flex items-center gap-0.5 truncate max-w-full"
                      title={partnerDef?.name || partnerCard.cardNumber}
                    >
                      <Users className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">{partnerDef?.name || '搭档'}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function ReplayHandStrip({
  side,
  selectedCardId,
  onSelectCard,
}: {
  side: ReplaySideSnapshot;
  selectedCardId?: string | null;
  onSelectCard: (card: CardInstance) => void;
}) {
  if (!side.isHandVisible) {
    return (
      <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-panel border border-hairline-primary bg-surface/90 text-hud text-fg-muted shadow-ceramic">
        <span>手牌（隐藏）：</span>
        <div className="flex items-center gap-1">
          {Array.from({ length: Math.min(side.handCount, 7) }).map((_, i) => (
            <span key={i} className="w-3 h-4 rounded-card bg-surface-2 border border-hairline-strong" />
          ))}
        </div>
        <span className="font-num ml-1">{side.handCount} 张</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto px-2.5 py-1.5 rounded-panel border border-hairline-primary bg-surface/90 shadow-ceramic">
      <span className="text-hud text-fg-muted shrink-0">手牌：</span>
      {side.handCards.length === 0 ? (
        <span className="text-hud text-fg-disabled">空</span>
      ) : (
        side.handCards.map((c) => {
          const def = findCardByNumberOrId(c.cardNumber || c.cardId);
          const isSelected = selectedCardId === c.instanceId;
          return (
            <button
              key={c.instanceId}
              type="button"
              onClick={() => onSelectCard(c)}
              className={`px-2 py-0.5 rounded-full border text-hud shrink-0 cursor-pointer transition-colors ${
                isSelected
                  ? 'border-cobalt bg-cobalt-soft text-cobalt-ink font-semibold shadow-ceramic'
                  : 'border-hairline-primary bg-surface-2 hover:border-cobalt-border text-fg-secondary hover:text-fg'
              }`}
            >
              {def?.name || c.cardNumber}
            </button>
          );
        })
      )}
    </div>
  );
}

export const ReplayArenaBoard: React.FC<ReplayArenaBoardProps> = React.memo(
  ({
    boardPerspective,
    simState,
    winnerUserId,
    selectedCardId,
    pov,
    prevStep,
    currStep,
    stepEventsSummary,
    playerNamesMap,
    onSelectCard,
  }) => {
    const topLabel = boardPerspective.topSide.seatOrder === 0 ? 'P1' : 'P2';
    const bottomLabel = boardPerspective.bottomSide.seatOrder === 0 ? 'P1' : 'P2';

    return (
      <div className="relative rounded-panel border border-hairline-primary bg-surface-2/85 bg-board-grid shadow-ceramic p-2.5 space-y-2 overflow-hidden">
        <div aria-hidden="true" className="absolute top-0 inset-x-0 h-0.5 bg-vermilion/35" />
        <div aria-hidden="true" className="absolute bottom-0 inset-x-0 h-0.5 bg-cobalt/40" />

        {/* 上半区玩家 */}
        <div className="space-y-1.5">
          <ReplaySideHeader
            side={boardPerspective.topSide}
            label={topLabel}
            isActive={simState.activePlayerId === boardPerspective.topSide.playerId}
            isWinner={winnerUserId === boardPerspective.topSide.playerId}
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <ErosionBar
              current={boardPerspective.topSide.playerState?.erosionCount ?? 0}
              playerName={topLabel}
              isOpponent={boardPerspective.topSide.seatOrder === 1}
              compact
            />
            <SignalOrbQueueView
              orbs={boardPerspective.topSide.orbCards}
              selectedOrbIds={EMPTY_ORB_IDS}
              isOpponent={pov !== 'GOD'}
              compact
              onInspectCard={onSelectCard}
            />
          </div>
          <ReplayProcessingStrip
            processingCards={boardPerspective.topSide.processingCards}
            onSelectCard={onSelectCard}
          />
          <ReplayHandStrip
            side={boardPerspective.topSide}
            selectedCardId={selectedCardId}
            onSelectCard={onSelectCard}
          />
          <ReplayBattlefieldRow
            side={boardPerspective.topSide}
            publicState={simState}
            selectedCardId={selectedCardId}
            onSelectCard={onSelectCard}
          />
        </div>

        {/* 中场当前步增量差异聚焦条 */}
        <ReplayStepSpotlight
          prevStep={prevStep}
          currStep={currStep}
          stepEventsSummary={stepEventsSummary}
          playerNamesMap={playerNamesMap}
        />

        {/* 下半区玩家 */}
        <div className="space-y-1.5">
          <ReplayBattlefieldRow
            side={boardPerspective.bottomSide}
            publicState={simState}
            selectedCardId={selectedCardId}
            onSelectCard={onSelectCard}
          />
          <ReplayHandStrip
            side={boardPerspective.bottomSide}
            selectedCardId={selectedCardId}
            onSelectCard={onSelectCard}
          />
          <ReplayProcessingStrip
            processingCards={boardPerspective.bottomSide.processingCards}
            onSelectCard={onSelectCard}
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <ErosionBar
              current={boardPerspective.bottomSide.playerState?.erosionCount ?? 0}
              playerName={bottomLabel}
              isOpponent={boardPerspective.bottomSide.seatOrder === 1}
              compact
            />
            <SignalOrbQueueView
              orbs={boardPerspective.bottomSide.orbCards}
              selectedOrbIds={EMPTY_ORB_IDS}
              isOpponent={false}
              compact
              onInspectCard={onSelectCard}
            />
          </div>
          <ReplaySideHeader
            side={boardPerspective.bottomSide}
            label={bottomLabel}
            isActive={simState.activePlayerId === boardPerspective.bottomSide.playerId}
            isWinner={winnerUserId === boardPerspective.bottomSide.playerId}
          />
        </div>
      </div>
    );
  }
);

ReplayArenaBoard.displayName = 'ReplayArenaBoard';
