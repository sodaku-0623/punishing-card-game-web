'use client';

import React, { useState } from 'react';
import type { CardInstance } from '@zhanshuang/shared';
import { Panel, Tabs, type TabItem } from '@/components/ui';
import { CardDetailPanel } from '@/components/game/CardDetailPanel';
import type { ReplayEventRecord, ReplayStepEntry } from '@/lib/replay-engine';
import type { ReplayKeyMoment, ReplayTurnSummary } from '@/lib/replay-analysis';
import { ReplayEventLogWorkspace } from './ReplayEventLogWorkspace';

interface ReplayAnalysisDockProps {
  isSimulated: boolean;
  inspectedCard: CardInstance | null;
  publicCards?: Record<string, CardInstance>;
  steps: ReplayStepEntry[];
  events: ReplayEventRecord[];
  keyMoments: ReplayKeyMoment[];
  turnSummaries: ReplayTurnSummary[];
  currentStep: number;
  playerNamesMap: Record<string, string>;
  cardNameLookup: (idOrNum: string) => string | undefined;
  onSelectStep: (idx: number) => void;
}

const DOCK_TABS: TabItem[] = [
  { id: 'detail', label: '卡牌详情' },
  { id: 'moments', label: '关键节奏' },
  { id: 'log', label: '操作流' },
];

export const ReplayAnalysisDock: React.FC<ReplayAnalysisDockProps> = React.memo(
  ({
    isSimulated,
    inspectedCard,
    publicCards,
    steps,
    events,
    keyMoments,
    turnSummaries,
    currentStep,
    playerNamesMap,
    cardNameLookup,
    onSelectStep,
  }) => {
    const [activeTab, setActiveTab] = useState<'detail' | 'moments' | 'log'>('detail');

    if (!isSimulated) {
      return (
        <div className="space-y-4">
          <ReplayEventLogWorkspace
            isSimulated={false}
            steps={steps}
            events={events}
            currentStep={currentStep}
            playerNamesMap={playerNamesMap}
            cardNameLookup={cardNameLookup}
            onSelectStep={onSelectStep}
          />
        </div>
      );
    }

    return (
      <div className="space-y-3">
        <Tabs
          variant="pill"
          items={DOCK_TABS}
          value={activeTab}
          onChange={(id) => setActiveTab(id as 'detail' | 'moments' | 'log')}
        />

        {activeTab === 'detail' && (
          <CardDetailPanel card={inspectedCard} publicCards={publicCards} />
        )}

        {activeTab === 'moments' && (
          <Panel
            title="回合分节与关键转折"
            subtitle="TURN & MOMENT INDEX"
            padded={false}
          >
            <div className="p-3 border-b border-line space-y-2">
              <div className="text-hud text-fg-muted">快速跳转回合起点</div>
              <div className="flex flex-wrap gap-1.5">
                {turnSummaries.map((turn) => {
                  const isActiveTurn =
                    currentStep >= turn.startStep && currentStep <= turn.endStep;
                  return (
                    <button
                      key={turn.turnNumber}
                      type="button"
                      onClick={() => onSelectStep(turn.startStep)}
                      className={`px-2 py-1 border text-hud font-num cursor-pointer transition-colors ${
                        isActiveTurn
                          ? 'border-teal-400 bg-teal-400/15 text-teal-400 font-bold'
                          : 'border-line bg-ink-950 text-fg-secondary hover:border-teal-400/60'
                      }`}
                    >
                      T{turn.turnNumber}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="h-80 overflow-y-auto divide-y divide-line">
              {keyMoments.length === 0 ? (
                <div className="py-10 text-center text-caption text-fg-disabled">
                  当前回放未检索到高优先级转折节点
                </div>
              ) : (
                keyMoments.map((m) => {
                  const active = m.stepIndex === currentStep;
                  return (
                    <button
                      key={`${m.kind}-${m.stepIndex}`}
                      type="button"
                      onClick={() => onSelectStep(m.stepIndex)}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        active
                          ? 'bg-ink-700 text-fg'
                          : 'bg-ink-850 hover:bg-ink-800 text-fg-secondary'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-caption font-medium text-fg truncate">
                          {m.label}
                        </div>
                        <div className="text-hud font-num text-fg-muted">
                          第 {m.turnNumber} 回合 · STEP {String(m.stepIndex).padStart(2, '0')}
                        </div>
                      </div>
                      <span
                        className={`px-1.5 py-px border text-hud font-sans shrink-0 ${
                          m.tone === 'crimson'
                            ? 'border-crimson-500/60 bg-crimson-500/15 text-crimson-400'
                            : m.tone === 'gold'
                              ? 'border-gold-300/60 bg-gold-300/15 text-gold-300'
                              : 'border-teal-400/60 bg-teal-400/15 text-teal-400'
                        }`}
                      >
                        {m.kind}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </Panel>
        )}

        {activeTab === 'log' && (
          <ReplayEventLogWorkspace
            isSimulated={true}
            steps={steps}
            events={events}
            currentStep={currentStep}
            playerNamesMap={playerNamesMap}
            cardNameLookup={cardNameLookup}
            onSelectStep={onSelectStep}
          />
        )}
      </div>
    );
  }
);

ReplayAnalysisDock.displayName = 'ReplayAnalysisDock';
