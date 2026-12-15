import React, { useMemo } from 'react';
import { Activity, List } from 'lucide-react';
import type { ReplayStepEntry } from '@/lib/replay-engine';
import { formatPhaseLabel } from '@/lib/combat-log';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { computeReplayDiff, formatReplayActionHeadline } from '@/lib/replay-analysis';

interface ReplayStepSpotlightProps {
  prevStep: ReplayStepEntry | null;
  currStep: ReplayStepEntry | null;
  stepEventsSummary: string[];
  playerNamesMap: Record<string, string>;
  onShowEvents?: () => void;
}

export function ReplayStepSpotlight({
  prevStep, currStep, stepEventsSummary, playerNamesMap, onShowEvents,
}: ReplayStepSpotlightProps) {
  const diff = useMemo(() => computeReplayDiff(prevStep, currStep), [prevStep, currStep]);
  if (!currStep) return null;

  const deltas = [
    [diff.erosionDeltas, '侵蚀', 'text-vermilion-ink'],
    [diff.handCountDeltas, '手牌', 'text-emerald-ink'],
    [diff.costCountDeltas, '费用', 'text-amber-ink'],
  ] as const;
  const changes = deltas.flatMap(([counts, label, tone]) =>
    Object.entries(counts).map(([id, value]) => ({
      label: `${playerNamesMap[id] || id.slice(0, 6)} ${label} ${value > 0 ? '+' : ''}${value}`, tone,
    }))
  );
  for (const [cards, action, tone] of [
    [diff.enteredField, '进场', 'text-emerald-ink'],
    [diff.leftField, '离场', 'text-vermilion-ink'],
  ] as const) {
    for (const card of cards) {
      changes.push({ label: `${findCardByNumberOrId(card.cardNumber || card.cardId)?.name || card.cardNumber}${action}`, tone });
    }
  }

  const { turnNumber, phase } = currStep.rawState;
  const headline = formatReplayActionHeadline(currStep, playerNamesMap);
  return (
    <div className="replay-focus">
      <div className="flex items-center gap-2 text-caption text-cobalt-ink">
        <Activity className="hidden sm:block" size={18} />
        <div className="font-medium">
          <div>第 {turnNumber} 回合</div>
          <div className="text-fg-secondary">{formatPhaseLabel(phase)}</div>
        </div>
      </div>
      <div className="min-w-0">
        <h2 className="text-body-sm font-semibold truncate" title={headline}>{headline}</h2>
        <div className="text-caption flex gap-3 whitespace-nowrap overflow-x-auto">
          {changes.length ? changes.map((item, idx) => (
            <span key={idx} className={item.tone}>{item.label}</span>
          )) : (
            <span className="text-fg-muted truncate" title={stepEventsSummary[0]}>
              {stepEventsSummary[0] || '本步没有附加事件'}
            </span>
          )}
        </div>
      </div>
      <button type="button" onClick={onShowEvents} title="查看本步事件"
        aria-label={`查看本步 ${stepEventsSummary.length} 条事件`}
        className="replay-icon px-2 text-caption gap-1">
        <List size={16} />{stepEventsSummary.length}
      </button>
    </div>
  );
}
