'use client';

import React from 'react';
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import type { ReplayKeyMoment, ReplayTurnSummary } from '@/lib/replay-analysis';

interface ReplayTransportBarProps {
  currentStep: number;
  totalSteps: number;
  isPlaying: boolean;
  playSpeed: number;
  keyMoments: ReplayKeyMoment[];
  turnSummaries?: ReplayTurnSummary[];
  canTurnPrev: boolean;
  canTurnNext: boolean;
  onSeekStep: (step: number) => void;
  onReset: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onTurnPrev: () => void;
  onTurnNext: () => void;
  onTogglePlay: () => void;
  onSetSpeed: (speed: number) => void;
}

export function ReplayTransportBar({
  currentStep, totalSteps, isPlaying, playSpeed, keyMoments, turnSummaries = [],
  canTurnPrev, canTurnNext, onSeekStep, onReset, onStepBack, onStepForward,
  onTurnPrev, onTurnNext, onTogglePlay, onSetSpeed,
}: ReplayTransportBarProps) {
  const last = Math.max(0, totalSteps - 1);
  const position = (step: number) => `${last ? (step / last) * 100 : 0}%`;
  const turn = turnSummaries.find((item) => currentStep >= item.startStep && currentStep <= item.endStep);
  const atEnd = currentStep === last;
  const playLabel = isPlaying ? '暂停' : atEnd && last > 0 ? '重新播放' : '播放';
  const PlayIcon = isPlaying ? Pause : atEnd && last > 0 ? RotateCcw : Play;
  const arrows = [
    { label: '回到开局', hotkey: 'Home', icon: ChevronFirst, onClick: onReset, disabled: currentStep <= 0 },
    { label: '上一回合', hotkey: '[', icon: SkipBack, onClick: onTurnPrev, disabled: !canTurnPrev },
    { label: '上一步', hotkey: '←', icon: ChevronLeft, onClick: onStepBack, disabled: currentStep <= 0 },
    { label: playLabel, hotkey: '空格', icon: PlayIcon, onClick: onTogglePlay, disabled: last === 0 },
    { label: '下一步', hotkey: '→', icon: ChevronRight, onClick: onStepForward, disabled: atEnd },
    { label: '下一回合', hotkey: ']', icon: SkipForward, onClick: onTurnNext, disabled: !canTurnNext },
    { label: '跳至终局', hotkey: 'End', icon: ChevronLast, onClick: () => onSeekStep(last), disabled: atEnd },
  ];

  return (
    <section aria-label="回放控制" className="replay-deck">
      <div className="replay-scrub">
        <div className="replay-rail" aria-hidden="true">
          <div className="rounded-full bg-cobalt h-full" style={{ width: position(currentStep) }} />
          {turnSummaries.slice(1).map((t) => (
            <span key={t.startStep} className="replay-tick" style={{ left: position(t.startStep) }} />
          ))}
          {keyMoments.map((m) => (
            <span key={m.stepIndex} style={{ left: position(m.stepIndex) }}
              className={`replay-moment ${m.tone === 'crimson' ? 'bg-vermilion' : m.tone === 'gold' ? 'bg-amber' : 'bg-emerald'}`} />
          ))}
        </div>
        <input type="range" min={0} max={last} value={currentStep} aria-label="回放时间轴"
          aria-valuetext={totalSteps ? `第 ${currentStep + 1} 步，共 ${totalSteps} 步` : '暂无记录'}
          disabled={!last} onChange={(e) => onSeekStep(Number(e.target.value))} />
      </div>
      <div className="replay-progress flex items-center gap-2 text-caption">
        {turn && (
          <select aria-label="跳转到回合" value={turn.startStep}
            className="bg-surface-2 text-cobalt-ink font-semibold rounded-full pl-2 pr-1 h-8 cursor-pointer"
            onChange={(e) => onSeekStep(Number(e.target.value))}>
            {turnSummaries.map((entry) => (
              <option key={entry.startStep} value={entry.startStep}>第 {entry.turnNumber} 回合</option>
            ))}
          </select>
        )}
        <span className="font-num tabular-nums whitespace-nowrap">
          <span className="text-fg-muted hidden xl:inline">STEP </span>
          <strong>{totalSteps ? currentStep + 1 : 0}</strong>
          <span className="text-fg-muted"> / {totalSteps}</span>
        </span>
      </div>
      <div className="replay-buttons">
        {arrows.map(({ label, icon: Icon, hotkey, ...props }) => (
          <button key={hotkey} type="button" className={hotkey === '空格' ? 'replay-play' : 'replay-icon'}
            aria-label={label} title={`${label}（${hotkey}）`} {...props}>
            <Icon size={hotkey === '空格' ? 20 : 18}
              className={Icon === Play || Icon === Pause ? 'fill-current' : ''} />
          </button>
        ))}
      </div>
      <div className="replay-rate flex justify-self-end text-caption font-num" role="group" aria-label="倍速选择">
        {[0.5, 1, 2, 4].map((rate) => (
          <button type="button" key={rate} onClick={() => onSetSpeed(rate)} aria-pressed={rate === playSpeed}
            className={`h-8 px-1.5 sm:px-3 rounded-full transition-colors ${rate === playSpeed
              ? 'text-cobalt-ink bg-cobalt-soft font-bold' : 'text-fg-muted hover:text-fg'}`}>
            {rate}×
          </button>
        ))}
      </div>
    </section>
  );
}
