'use client';

import React from 'react';
import { ShieldAlert, Skull, Activity } from 'lucide-react';

interface ErosionBarProps {
  current: number;
  playerName: string;
  isOpponent?: boolean;
  compact?: boolean;
  isAttackTargetable?: boolean;
}

/** 双方侵蚀按七格展示，达到五点时标出危险区。 */
export const ErosionBar: React.FC<ErosionBarProps> = React.memo(({
  current,
  playerName,
  isOpponent = false,
  compact = false,
  isAttackTargetable = false,
}) => {
  const isDanger = current >= 5;
  const isLoss = current >= 7;
  const TICKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  if (compact) {
    return (
      <div
        {...(isOpponent && isAttackTargetable ? { 'data-opponent-player-target': 'true' } : {})}
        className={`orbit-erosion flex flex-col gap-2 w-full min-w-0 ${isOpponent ? 'text-vermilion-ink' : 'text-cobalt-ink'}`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="flex items-center gap-1.5 font-bold min-w-0">
            <span className="orbit-pilot-mark flex shrink-0 items-center justify-center rounded-full">
              {isDanger ? <ShieldAlert className="w-4 h-4" /> : <Activity className="w-4 h-4" />}
            </span>
            <span className="truncate text-body-sm">{playerName}</span>
          </span>
          <span className="text-fg-secondary text-hud whitespace-nowrap flex items-baseline gap-1">
            <span>{isAttackTargetable ? '攻击对手' : '侵蚀'}</span>
            <strong className={`text-title-sm font-num leading-none ${isDanger ? 'text-vermilion-ink' : 'text-fg'}`}>{current}</strong>
            <span className="font-num">/7</span>
          </span>
        </div>
        <div role="meter" aria-label="侵蚀度" aria-valuemin={0} aria-valuemax={7} aria-valuenow={Math.min(7, current)}
          className="flex gap-1 w-full" title={`侵蚀度 ${current} / 7，达到 7 时败北`}>
          {[1, 2, 3, 4, 5, 6, 7].map((val) => (
            <span
              key={val}
              className={`flex-1 h-1.5 rounded-full ${val <= current ? 'bg-vermilion' : 'bg-hairline-strong/60'}`}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      {...(isOpponent && isAttackTargetable ? { 'data-opponent-player-target': 'true' } : {})}
      className={`flex flex-col gap-2 p-3 rounded-panel border bg-surface shadow-ceramic select-none transition-colors duration-fast ${
        isDanger ? 'border-vermilion-border' : 'border-hairline-primary'
      }`}
    >
      <div className="flex justify-between items-center text-caption">
        <span className="flex items-center gap-1.5 text-fg font-semibold">
          {isDanger ? (
            <ShieldAlert className="w-4 h-4 text-vermilion-ink" />
          ) : (
            <Activity className={`w-3.5 h-3.5 ${isOpponent ? 'text-vermilion-ink' : 'text-cobalt-ink'}`} />
          )}
          <span>{playerName}</span>
          <span className="text-hud text-fg-muted font-normal">侵蚀</span>
        </span>

        <div className="flex items-center gap-2">
          <span className="text-hud text-fg-muted">败北界限 7</span>
          <span
            className={`font-num tabular-nums font-bold px-2 py-0.5 rounded-xs border text-caption ${
              isDanger
                ? 'bg-vermilion text-fg-on-accent border-vermilion'
                : 'bg-surface-2 text-fg border-hairline-primary'
            }`}
          >
            {current} / 7
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 rounded-sm bg-sunken p-2 border border-hairline-subtle">
        <div className="flex items-center justify-between font-num text-hud px-0.5">
          <span className="text-fg-muted font-display uppercase">EROSION</span>
          <div className="flex items-center gap-2 sm:gap-3">
            {TICKS.map((val) => {
              const isCurrent = val === current;
              const isThreshold = val === 7;
              return (
                <span
                  key={val}
                  className={`tabular-nums min-w-3.5 text-center transition-colors ${
                    isCurrent
                      ? 'text-fg font-bold'
                      : isThreshold
                        ? 'text-vermilion-ink font-semibold'
                        : 'text-fg-disabled'
                  }`}
                >
                  {val}
                </span>
              );
            })}
          </div>
        </div>

        {/* 实心分段条 */}
        <div className="grid grid-cols-11 gap-0.5 h-2 w-full">
          {TICKS.map((val) => {
            const filled = val <= current && val > 0;
            return (
              <div
                key={val}
                className={`h-full rounded-xs transition-colors duration-base ${
                  filled ? 'bg-vermilion' : 'bg-surface border border-hairline-subtle'
                } ${val === 7 ? 'border-r border-vermilion' : ''}`}
              />
            );
          })}
        </div>
      </div>

      {isLoss && (
        <div className="flex items-center justify-center gap-1.5 text-caption text-vermilion-ink font-semibold py-0.5">
          <Skull className="w-4 h-4" />
          <span>侵蚀超限 · 达到 7 败北判定 (1.2.2.a)</span>
        </div>
      )}
    </div>
  );
});

ErosionBar.displayName = 'ErosionBar';
