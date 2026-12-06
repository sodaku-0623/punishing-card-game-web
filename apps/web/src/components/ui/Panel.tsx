import React from 'react';
import { cn } from '@/lib/cn';

export type PanelAccent = 'cobalt' | 'vermilion' | 'amber' | 'emerald' | 'crimson' | 'teal' | 'gold' | 'none';
export type PanelVariant = 'ceramic' | 'recessed' | 'glass' | 'interactive' | 'combat';

export interface PanelProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: React.ReactNode;
  subtitle?: string;
  eyebrow?: string;
  headerRight?: React.ReactNode;
  variant?: PanelVariant;
  interactive?: boolean;
  padded?: boolean;
  accent?: PanelAccent;
  accentTop?: PanelAccent;
  /** 兼容保留字段：V2.0 统一使用白瓷细线几何，不再渲染旧版四角括号或切角 */
  brackets?: boolean;
  cutCorner?: boolean;
  steel?: boolean;
}

const TOP_BAR_CLASSES: Record<PanelAccent, string> = {
  cobalt: 'bg-cobalt',
  teal: 'bg-cobalt',
  vermilion: 'bg-vermilion',
  crimson: 'bg-vermilion',
  amber: 'bg-amber-bright',
  gold: 'bg-amber-bright',
  emerald: 'bg-emerald',
  none: 'bg-transparent',
};

const VARIANT_CLASSES: Record<PanelVariant, string> = {
  ceramic: 'bg-surface border-hairline-primary shadow-ceramic',
  recessed: 'bg-sunken border-hairline-subtle shadow-inset-well',
  glass: 'bg-glass/90 backdrop-blur-md border-hairline-primary shadow-float',
  interactive:
    'bg-surface border-hairline-primary shadow-ceramic hover:border-cobalt/60 hover:shadow-float hover:-translate-y-0.5 transition-all duration-fast cursor-pointer',
  combat: 'bg-surface border-vermilion-border shadow-ceramic',
};

/**
 * 白瓷双层细线容器面板 (docs/design/design-spec.md)
 */
export function Panel({
  title,
  subtitle,
  eyebrow,
  headerRight,
  variant,
  interactive = false,
  padded = true,
  accent,
  accentTop,
  brackets: _brackets,
  cutCorner: _cutCorner,
  steel: _steel,
  className,
  children,
  ...props
}: PanelProps) {
  void _brackets;
  void _cutCorner;
  void _steel;

  const resolvedVariant: PanelVariant = variant ?? (interactive ? 'interactive' : 'ceramic');
  const resolvedTopAccent: PanelAccent =
    accentTop ?? (resolvedVariant === 'combat' ? 'vermilion' : accent === 'none' ? 'none' : accent ?? 'none');

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-panel border',
        VARIANT_CLASSES[resolvedVariant],
        interactive && resolvedVariant !== 'interactive' && 'transition-all duration-fast hover:border-hairline-strong hover:shadow-float',
        className,
      )}
      {...props}
    >
      {resolvedTopAccent !== 'none' && (
        <span
          aria-hidden="true"
          className={cn('pointer-events-none block h-0.5 w-full', TOP_BAR_CLASSES[resolvedTopAccent])}
        />
      )}

      {(title || subtitle || eyebrow || headerRight) && (
        <div
          className={cn(
            'flex items-center justify-between gap-3 border-b border-hairline-subtle px-5 py-3.5',
            resolvedVariant === 'combat' ? 'bg-vermilion-soft/50' : 'bg-surface-2/70',
          )}
        >
          <div className="min-w-0">
            {(eyebrow || subtitle) && (
              <p className="font-mono text-eyebrow uppercase text-fg-muted truncate mb-0.5">
                {eyebrow || subtitle}
              </p>
            )}
            {title && (
              <h3 className="text-title-sm font-semibold text-fg truncate">{title}</h3>
            )}
          </div>
          {headerRight && <div className="shrink-0 flex items-center gap-2">{headerRight}</div>}
        </div>
      )}

      <div className={cn(padded && 'p-5')}>{children}</div>
    </div>
  );
}
