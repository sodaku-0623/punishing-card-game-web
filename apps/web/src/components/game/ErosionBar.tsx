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

/**
 * 侵蚀条 (docs/design/design-spec.md 6. 对局界面)
 * crimson-500 实心分段条，每段之间 2px 间隔，无持续闪烁
 */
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
        className={`flex items-center justify-between gap-2 px-3 py-1 rounded-panel border backdrop-blur-md transition-colors duration-fast select-none min-w-48 shadow-ceramic ${
          isAttackTargetable
            ? 'border-vermilion bg-vermilion-soft shadow-float'
            : isDanger
              ? 'border-vermilion-border bg-vermilion-soft'
              : 'border-hairline-primary bg-surface/95'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {isDanger ? (
            <ShieldAlert className="w-3.5 h-3.5 text-vermilion-ink shrink-0" />
          ) : (
            <Activity
              className={`w-3.5 h-3.5 shrink-0 ${
                isOpponent ? 'text-vermilion-ink' : 'text-cobalt-ink'
              }`}
            />
          )}
          <span className="font-semibold text-fg text-caption truncate max-w-20">
            {playerName}
          </span>
          <span className="text-hud text-fg-muted shrink-0">
            侵蚀
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* 7 段模块化侵蚀刻度格 */}
          <div className="flex items-center gap-0.5" aria-label={`侵蚀度 ${current} / 7`}>
            {[1, 2, 3, 4, 5, 6, 7].map((val) => {
              const filled = val <= current;
              return (
                <div
                  key={val}
                  className={`w-1.5 h-3 rounded-xs border transition-colors duration-base ${
                    filled
                      ? val >= 6
                        ? 'bg-vermilion border-vermilion animate-pulse'
                        : 'bg-vermilion border-vermilion-border'
                      : 'bg-sunken border-hairline-subtle'
                  }`}
                  title={`侵蚀格 ${val}`}
                />
              );
            })}
          </div>

          <span
            className={`font-num tabular-nums font-bold text-caption px-1.5 py-px rounded-xs border ${
              isDanger
                ? 'bg-vermilion text-fg-on-accent border-vermilion'
                : 'bg-surface-2 text-fg border-hairline-primary'
            }`}
          >
            {current}/7
          </span>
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
