'use client';

import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { Button, HudCounter, Panel } from '@/components/ui';
import type { ReplayKeyMoment } from '@/lib/replay-analysis';

interface ReplayTransportBarProps {
  currentStep: number;
  totalSteps: number;
  isPlaying: boolean;
  playSpeed: number;
  keyMoments: ReplayKeyMoment[];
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

const SPEEDS = [0.5, 1, 2, 4] as const;

export const ReplayTransportBar: React.FC<ReplayTransportBarProps> = React.memo(
  ({
    currentStep,
    totalSteps,
    isPlaying,
    playSpeed,
    keyMoments,
    canTurnPrev,
    canTurnNext,
    onSeekStep,
    onReset,
    onStepBack,
    onStepForward,
    onTurnPrev,
    onTurnNext,
    onTogglePlay,
    onSetSpeed,
  }) => {
    const maxStep = Math.max(0, totalSteps - 1);

    return (
      <Panel className="space-y-3">
        {/* 关键节点快跳胶囊 */}
        {keyMoments.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <span className="text-hud text-fg-muted font-display uppercase tracking-wider shrink-0">
              KEY MOMENTS:
            </span>
            {keyMoments.slice(0, 14).map((m) => {
              const active = m.stepIndex === currentStep;
              return (
                <button
                  key={`${m.kind}-${m.stepIndex}`}
                  type="button"
                  onClick={() => onSeekStep(m.stepIndex)}
                  title={`跳转至第 ${m.turnNumber} 回合 · ${m.label}`}
                  className={`px-2 py-0.5 border text-hud font-sans shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'border-fg bg-ink-700 text-fg font-semibold'
                      : m.tone === 'crimson'
                        ? 'border-crimson-500/40 bg-crimson-500/10 text-crimson-400 hover:border-crimson-500'
                        : m.tone === 'gold'
                          ? 'border-gold-300/40 bg-gold-300/10 text-gold-300 hover:border-gold-300'
                          : 'border-teal-400/40 bg-teal-400/10 text-teal-400 hover:border-teal-400'
                  }`}
                >
                  #{m.stepIndex} {m.label}
                </button>
              );
            })}
          </div>
        )}

        {/* 时间轴滑块 */}
        <div className="flex items-center gap-3">
          <span className="font-num tabular-nums text-caption text-fg-muted">00</span>
          <input
            type="range"
            min="0"
            max={maxStep}
            value={currentStep}
            aria-label="回放时间轴"
            onChange={(e) => onSeekStep(Number(e.target.value))}
            className="flex-1 accent-crimson-500 cursor-pointer"
          />
          <span className="font-num tabular-nums text-caption text-fg">
            {String(maxStep).padStart(2, '0')}
          </span>
        </div>

        {/* 播放与步进控制栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="icon"
              size="md"
              onClick={onReset}
              aria-label="回到开局"
              title="回到开局 (Home)"
            >
              <RotateCcw className="w-4 h-4" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!canTurnPrev}
              onClick={onTurnPrev}
              aria-label="上一回合"
              title="上一回合 ([)"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">上回合</span>
            </Button>
            <Button
              variant="icon"
              size="md"
              onClick={onStepBack}
              disabled={currentStep <= 0}
              aria-label="上一步"
              title="上一步 (←)"
            >
              <SkipBack className="w-4 h-4" />
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={totalSteps <= 1}
              onClick={onTogglePlay}
              title="播放 / 暂停 (Space)"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              <span>{isPlaying ? '暂停' : '播放'}</span>
            </Button>
            <Button
              variant="icon"
              size="md"
              onClick={onStepForward}
              disabled={currentStep >= maxStep}
              aria-label="下一步"
              title="下一步 (→)"
            >
              <SkipForward className="w-4 h-4" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!canTurnNext}
              onClick={onTurnNext}
              aria-label="下一回合"
              title="下一回合 (])"
            >
              <span className="hidden sm:inline">下回合</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>

          <div className="flex items-center gap-3">
            <HudCounter
              current={totalSteps > 0 ? currentStep + 1 : 0}
              total={totalSteps}
              prefix="STEP"
            />
            <div className="flex items-center gap-1 font-num text-caption" aria-label="倍速选择">
              {SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onSetSpeed(spd)}
                  className={`h-7 px-2.5 border transition-colors cursor-pointer ${
                    playSpeed === spd
                      ? 'border-crimson-500 bg-crimson-500/20 text-fg font-semibold'
                      : 'border-line bg-ink-900 text-fg-muted hover:text-fg'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </Panel>
    );
  }
);

ReplayTransportBar.displayName = 'ReplayTransportBar';
