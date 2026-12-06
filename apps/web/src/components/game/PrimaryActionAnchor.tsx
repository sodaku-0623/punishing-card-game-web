'use client';

import React from 'react';
import { ChevronRight, Clock, Shield, Sparkles, Zap } from 'lucide-react';
import type { PrimaryActionSpec } from '@/lib/action-prompt';

interface PrimaryActionAnchorProps {
  spec: PrimaryActionSpec;
  onAction: () => void;
  className?: string;
}

const TONE_CLASSES: Record<PrimaryActionSpec['tone'], string> = {
  teal: 'bg-cobalt hover:bg-cobalt-hover text-fg-on-accent border-cobalt shadow-float',
  gold: 'bg-amber hover:bg-amber/90 text-fg-on-amber border-amber-border shadow-ceramic',
  crimson: 'bg-vermilion hover:bg-vermilion/90 text-fg-on-accent border-vermilion shadow-ceramic',
  neutral: 'bg-sunken text-fg-muted border-hairline-primary shadow-none',
};

/**
 * 底部战术控制台右侧唯一主行动锚点 (Primary Action Anchor)。
 * 根据当前阶段与优先权自动展示跳过充能、让渡时点、放弃阻挡或处理待决效果。
 */
export const PrimaryActionAnchor: React.FC<PrimaryActionAnchorProps> = React.memo(
  ({ spec, onAction, className = '' }) => {
    const icon =
      spec.kind === 'OPEN_CHOICE' ? (
        <Sparkles className="w-4 h-4 shrink-0" />
      ) : spec.tone === 'crimson' ? (
        <Shield className="w-4 h-4 shrink-0" />
      ) : spec.kind === 'SKIP_CHARGE' ? (
        <Zap className="w-4 h-4 fill-current shrink-0" />
      ) : spec.disabled ? (
        <Clock className="w-4 h-4 shrink-0" />
      ) : (
        <ChevronRight className="w-4 h-4 shrink-0" />
      );

    return (
      <div className={`flex flex-col gap-1 w-full select-none ${className}`}>
        <button
          type="button"
          disabled={spec.disabled}
          onClick={onAction}
          title={spec.subLabel || spec.label}
          className={`relative w-full min-h-12 px-3.5 py-2 rounded-panel border font-sans transition-all duration-fast flex items-center justify-between gap-2 text-left ${
            spec.disabled ? 'opacity-70 cursor-not-allowed' : 'active:scale-95 cursor-pointer'
          } ${TONE_CLASSES[spec.tone]}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {icon}
            <div className="flex flex-col min-w-0">
              <span className="text-caption font-bold leading-snug break-words">
                {spec.label}
              </span>
              {spec.subLabel && (
                <span
                  className={`text-hud leading-snug tracking-normal mt-0.5 break-words ${
                    spec.disabled ? 'text-fg-muted' : 'opacity-85'
                  }`}
                >
                  {spec.subLabel}
                </span>
              )}
            </div>
          </div>

          {spec.hotkey && !spec.disabled && (
            <span className="px-1.5 py-0.5 rounded-xs bg-scrim/15 dark:bg-scrim/35 border border-current/25 font-num text-hud font-semibold shrink-0">
              {spec.hotkey}
            </span>
          )}
        </button>
      </div>
    );
  }
);

PrimaryActionAnchor.displayName = 'PrimaryActionAnchor';
