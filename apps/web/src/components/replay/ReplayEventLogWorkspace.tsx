'use client';

import React, { useMemo, useState } from 'react';
import { Search, Terminal } from 'lucide-react';
import { Input, Panel } from '@/components/ui';
import { formatCombatLogEvent } from '@/lib/combat-log';
import type { ReplayEventRecord, ReplayStepEntry } from '@/lib/replay-engine';

interface ReplayEventLogWorkspaceProps {
  isSimulated: boolean;
  steps: ReplayStepEntry[];
  events: ReplayEventRecord[];
  currentStep: number;
  playerNamesMap: Record<string, string>;
  cardNameLookup: (idOrNum: string) => string | undefined;
  onSelectStep: (idx: number) => void;
}

export const ReplayEventLogWorkspace: React.FC<ReplayEventLogWorkspaceProps> = React.memo(
  ({
    isSimulated,
    steps,
    events,
    currentStep,
    playerNamesMap,
    cardNameLookup,
    onSelectStep,
  }) => {
    const [query, setQuery] = useState('');

    const totalSteps = isSimulated ? steps.length : events.length;

    const rows = useMemo(() => {
      const q = query.trim().toLowerCase();
      if (isSimulated) {
        return steps
          .map((stepEntry, idx) => {
            const summary =
              stepEntry.events.length > 0
                ? formatCombatLogEvent(stepEntry.events[0]!, {
                    playerNames: playerNamesMap,
                    cardNameLookup,
                  })
                : '无附加事件';
            return {
              idx,
              stepLabel: `NO.${String(stepEntry.step).padStart(2, '0')}`,
              typeLabel: stepEntry.action ? stepEntry.action.actionType : 'INIT',
              turnTag: `T${stepEntry.rawState.turnNumber}`,
              summary,
            };
          })
          .filter(
            (row) =>
              !q ||
              row.summary.toLowerCase().includes(q) ||
              row.typeLabel.toLowerCase().includes(q) ||
              row.stepLabel.toLowerCase().includes(q)
          );
      }

      return events
        .map((evt, idx) => {
          const summary = formatCombatLogEvent(evt.payload, {
            playerNames: playerNamesMap,
          });
          return {
            idx,
            stepLabel: `NO.${String(evt.seq).padStart(2, '0')}`,
            typeLabel: evt.eventType,
            turnTag: undefined,
            summary,
          };
        })
        .filter(
          (row) =>
            !q ||
            row.summary.toLowerCase().includes(q) ||
            row.typeLabel.toLowerCase().includes(q) ||
            row.stepLabel.toLowerCase().includes(q)
        );
    }, [isSimulated, steps, events, playerNamesMap, cardNameLookup, query]);

    return (
      <Panel
        title={isSimulated ? '行动与重演步骤流' : '真实事件审计流'}
        subtitle={isSimulated ? 'REPLAY TIMELINE' : 'AUDIT EVENT STREAM'}
        headerRight={
          <span className="font-num tabular-nums text-caption text-fg-muted">
            {currentStep + (totalSteps > 0 ? 1 : 0)} / {totalSteps}
          </span>
        }
        padded={false}
      >
        <div className="p-2 border-b border-line bg-ink-950/70">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="过滤步骤、卡牌或动作类型..."
            aria-label="过滤回放步骤流"
            leftSlot={<Search className="w-3.5 h-3.5" />}
          />
        </div>

        <div className="h-96 overflow-y-auto divide-y divide-line">
          {rows.length === 0 ? (
            <div className="py-10 text-center text-caption text-fg-disabled">
              {totalSteps === 0 ? '暂无可展示操作记录' : '没有匹配的筛选步骤'}
            </div>
          ) : (
            rows.map((row) => {
              const isCurrent = row.idx === currentStep;
              return (
                <button
                  key={`${row.stepLabel}-${row.idx}`}
                  type="button"
                  onClick={() => onSelectStep(row.idx)}
                  className={`w-full text-left px-4 py-2.5 border-l-2 transition-colors duration-fast cursor-pointer ${
                    isCurrent
                      ? 'border-crimson-500 bg-ink-700 text-fg'
                      : 'border-transparent bg-ink-850 text-fg-secondary hover:bg-ink-800 hover:text-fg'
                  }`}
                >
                  <div className="flex items-center justify-between text-caption mb-0.5">
                    <span className="font-num font-semibold text-crimson-400 flex items-center gap-1.5">
                      <Terminal className="w-3 h-3" />
                      <span>{row.stepLabel}</span>
                      {row.turnTag && (
                        <span className="px-1 bg-ink-950 border border-line text-hud text-teal-400">
                          {row.turnTag}
                        </span>
                      )}
                    </span>
                    <span className="font-display text-hud uppercase text-fg-muted">
                      {row.typeLabel}
                    </span>
                  </div>
                  <div className="text-caption text-fg-muted truncate">{row.summary}</div>
                </button>
              );
            })
          )}
        </div>
      </Panel>
    );
  }
);

ReplayEventLogWorkspace.displayName = 'ReplayEventLogWorkspace';
