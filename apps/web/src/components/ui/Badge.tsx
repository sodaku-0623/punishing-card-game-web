import React from 'react';
import { cn } from '@/lib/cn';

export type BadgeVariant =
  | 'neutral'
  | 'cobalt'
  | 'vermilion'
  | 'amber'
  | 'emerald'
  | 'orb-red'
  | 'orb-blue'
  | 'orb-yellow'
  | 'crimson'
  | 'teal'
  | 'gold'
  | 'success'
  | 'steel'
  | 'outline';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  dot?: boolean;
  pulse?: boolean;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-sunken text-fg-secondary border-hairline-subtle',
  cobalt: 'bg-cobalt-soft text-cobalt-ink border-cobalt-border',
  teal: 'bg-cobalt-soft text-cobalt-ink border-cobalt-border',
  vermilion: 'bg-vermilion-soft text-vermilion-ink border-vermilion-border',
  crimson: 'bg-vermilion-soft text-vermilion-ink border-vermilion-border',
  amber: 'bg-amber-soft text-amber-ink border-amber-border',
  gold: 'bg-amber-soft text-amber-ink border-amber-border',
  emerald: 'bg-emerald-soft text-emerald-ink border-emerald-border',
  success: 'bg-emerald-soft text-emerald-ink border-emerald-border',
  steel: 'bg-surface-2 text-fg-secondary border-hairline-primary',
  outline: 'bg-transparent text-fg-secondary border-hairline-strong',
  'orb-red': 'bg-orbTint-red-soft text-orbTint-red-ink border-orbTint-red-border',
  'orb-blue': 'bg-orbTint-blue-soft text-orbTint-blue-ink border-orbTint-blue-border',
  'orb-yellow': 'bg-orbTint-yellow-soft text-orbTint-yellow-ink border-orbTint-yellow-border',
};

const DOT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-fg-muted',
  cobalt: 'bg-cobalt',
  teal: 'bg-cobalt',
  vermilion: 'bg-vermilion',
  crimson: 'bg-vermilion',
  amber: 'bg-amber-bright',
  gold: 'bg-amber-bright',
  emerald: 'bg-emerald',
  success: 'bg-emerald',
  steel: 'bg-fg-muted',
  outline: 'bg-fg-secondary',
  'orb-red': 'bg-orb-red',
  'orb-blue': 'bg-orb-blue',
  'orb-yellow': 'bg-orb-yellow',
};

/**
 * 巴比伦尼亚 V2.0 圆角精工状态胶囊
 */
export function Badge({
  variant = 'neutral',
  dot = false,
  pulse = false,
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-label-sm font-medium whitespace-nowrap leading-snug',
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {(dot || pulse) && (
        <span
          aria-hidden="true"
          className={cn(
            'h-1.5 w-1.5 rounded-full shrink-0',
            DOT_CLASSES[variant],
            pulse && 'animate-pulse',
          )}
        />
      )}
      {children}
    </span>
  );
}
