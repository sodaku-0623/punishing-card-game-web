'use client';

import React, { useMemo } from 'react';
import { Zap } from 'lucide-react';
import type { ReplayStepEntry } from '@/lib/replay-engine';
import { formatPhaseLabel } from '@/lib/combat-log';
import { findCardByNumberOrId } from '@/lib/cards-data';
import {
  computeReplayDiff,
  formatReplayActionHeadline,
} from '@/lib/replay-analysis';

interface ReplayStepSpotlightProps {
  prevStep: ReplayStepEntry | null;
  currStep: ReplayStepEntry | null;
  stepEventsSummary: string[];
  playerNamesMap: Record<string, string>;
}

function formatSignedDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : `${delta}`;
}

export const ReplayStepSpotlight: React.FC<ReplayStepSpotlightProps> = React.memo(
  ({ prevStep, currStep, stepEventsSummary, playerNamesMap }) => {
    const headline = useMemo(
      () => (currStep ? formatReplayActionHeadline(currStep, playerNamesMap) : '暂无步骤'),
      [currStep, playerNamesMap]
    );

    const diff = useMemo(
      () => computeReplayDiff(prevStep, currStep),
      [prevStep, currStep]
    );

    if (!currStep) return null;

    const diffPills: Array<{ key: string; text: string; tone: 'crimson' | 'teal' | 'gold' }> = [];

    for (const [pid, delta] of Object.entries(diff.erosionDeltas)) {
      const label = playerNamesMap[pid] || pid.slice(0, 6);
      diffPills.push({
        key: `erosion-${pid}`,
        text: `${label} 侵蚀 ${formatSignedDelta(delta)}`,
        tone: 'crimson',
      });
    }
    for (const [pid, delta] of Object.entries(diff.handCountDeltas)) {
      const label = playerNamesMap[pid] || pid.slice(0, 6);
      diffPills.push({
        key: `hand-${pid}`,
        text: `${label} 手牌 ${formatSignedDelta(delta)}`,
        tone: 'teal',
      });
    }
    for (const [pid, delta] of Object.entries(diff.costCountDeltas)) {
      const label = playerNamesMap[pid] || pid.slice(0, 6);
      diffPills.push({
        key: `cost-${pid}`,
        text: `${label} 费用 ${formatSignedDelta(delta)}`,
        tone: 'gold',
      });
    }
    for (const card of diff.enteredField) {
      const name = findCardByNumberOrId(card.cardNumber || card.cardId)?.name || card.cardNumber;
      diffPills.push({
        key: `enter-${card.instanceId}`,
        text: `进场 《${name}》`,
        tone: 'teal',
      });
    }
    for (const card of diff.leftField) {
      const name = findCardByNumberOrId(card.cardNumber || card.cardId)?.name || card.cardNumber;
      diffPills.push({
        key: `leave-${card.instanceId}`,
        text: `离场 《${name}》`,
        tone: 'crimson',
      });
    }

    return (
      <div className="px-4 py-2.5 rounded-panel bg-surface border border-hairline-primary shadow-ceramic text-caption space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-semibold text-fg">
            <Zap className="w-3.5 h-3.5 text-cobalt-ink shrink-0" />
            <span className="font-num text-cobalt-ink">
              STEP {String(currStep.step).padStart(2, '0')}
            </span>
            <span>{headline}</span>
          </span>

          <div className="flex items-center gap-1.5 font-num text-hud text-fg-muted">
            <span>回合 {currStep.rawState.turnNumber}</span>
            <span>·</span>
            <span>{formatPhaseLabel(currStep.rawState.phase)}</span>
          </div>
        </div>

        {diffPills.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {diffPills.map((pill) => (
              <span
                key={pill.key}
                className={`px-2 py-px rounded-full border text-hud font-sans font-medium ${
                  pill.tone === 'crimson'
                    ? 'border-vermilion-border bg-vermilion-soft text-vermilion-ink'
                    : pill.tone === 'gold'
                      ? 'border-amber-border bg-amber-soft text-amber-ink'
                      : 'border-cobalt-border bg-cobalt-soft text-cobalt-ink'
                }`}
              >
                {pill.text}
              </span>
            ))}
          </div>
        )}

        {stepEventsSummary.length === 0 ? (
          <div className="text-hud text-fg-muted">无附加状态变更事件</div>
        ) : (
          <div className="space-y-0.5 text-fg-secondary text-hud">
            {stepEventsSummary.slice(0, 4).map((line, i) => (
              <div key={i} className="truncate">
                {line}
              </div>
            ))}
            {stepEventsSummary.length > 4 && (
              <div className="text-hud text-fg-muted">
                另有 {stepEventsSummary.length - 4} 条关联事件…
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);

ReplayStepSpotlight.displayName = 'ReplayStepSpotlight';
