'use client';

import React, { useEffect, useState } from 'react';
import { MousePointerClick, Star } from 'lucide-react';
import type { CardInstance } from '@zhanshuang/shared';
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
  onZoom?: () => void;
  inspectionIndex?: number;
}

const tabs = [['log', '操作记录'], ['moments', '关键节奏'], ['detail', '卡牌详情']] as const;
const momentLabels = { EROSION: '侵蚀', ASCENSION: '升变', TRIPLE_ORB: '三消', COMBAT: '攻击', GAME_OVER: '终局' };

export function ReplayAnalysisDock({
  inspectedCard, publicCards, keyMoments, turnSummaries, onZoom, inspectionIndex, ...logProps
}: ReplayAnalysisDockProps) {
  const { isSimulated, currentStep, onSelectStep } = logProps;
  const [tab, setTab] = useState<typeof tabs[number][0]>(inspectedCard ? 'detail' : 'log');
  useEffect(() => {
    if (inspectionIndex) setTab('detail');
  }, [inspectionIndex]);
  if (!isSimulated) return <ReplayEventLogWorkspace {...logProps} />;

  return (
    <>
      <div className="replay-dock-tabs" role="group" aria-label="复盘工具">
        {tabs.map(([key, label]) => (
          <button key={key} aria-pressed={tab === key} type="button" onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'detail' && (
        <div className="replay-scroll">
          {inspectedCard ? (
            <CardDetailPanel key={inspectedCard.instanceId} card={inspectedCard}
              publicCards={publicCards} onOpenModal={onZoom} />
          ) : (
            <div className="flex flex-col items-center text-center gap-2 py-10 px-6 text-fg-muted text-body-sm">
              <MousePointerClick size={28} className="text-cobalt-ink"/>
              点击战场、手牌或其他区域中的可见卡牌，查看本步的数值和效果。
            </div>
          )}
        </div>
      )}
      {tab === 'moments' && (
        <div className="replay-scroll">
          {turnSummaries.map((turn) => {
            const active = currentStep >= turn.startStep && currentStep <= turn.endStep;
            const moments = keyMoments.filter((m) => m.stepIndex >= turn.startStep && m.stepIndex <= turn.endStep);
            return (
              <section key={turn.startStep} className="border-b border-hairline-subtle pb-1">
                <button type="button" onClick={() => onSelectStep(turn.startStep)} aria-current={active ? 'step' : undefined}
                  className={`flex w-full justify-between items-center p-2.5 rounded-sm text-caption hover:bg-surface-2 ${active ? 'text-cobalt-ink bg-cobalt-soft' : 'text-fg-secondary'}`}>
                  <strong>第 {turn.turnNumber} 回合 · {logProps.playerNamesMap[turn.activePlayerId]}</strong>
                  <span>{turn.eventsCount} 项事件</span>
                </button>
                {moments.map((m) => (
                  <button type="button" key={m.stepIndex} onClick={() => onSelectStep(m.stepIndex)}
                    aria-current={m.stepIndex === currentStep ? 'step' : undefined} className="replay-entry">
                    <span className="replay-num font-num text-caption">{String(m.stepIndex + 1).padStart(2, '0')}</span>
                    <span>
                      <span className={`inline-flex items-center gap-1 text-caption ${m.tone === 'crimson' ? 'text-vermilion-ink' : m.tone === 'gold' ? 'text-amber-ink' : 'text-emerald-ink'}`}>
                        <Star size={12} />{momentLabels[m.kind]}
                      </span>
                      <span className="block text-body-sm">{m.label}</span>
                    </span>
                  </button>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {tab === 'log' && <ReplayEventLogWorkspace {...logProps} />}
    </>
  );
}
