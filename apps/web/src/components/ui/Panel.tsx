import React from 'react';
import { cn } from '@/lib/cn';
import { HudBrackets } from './hud/HudBrackets';

export interface PanelProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: React.ReactNode;
  subtitle?: string;
  headerRight?: React.ReactNode;
  brackets?: boolean;
  interactive?: boolean;
  cutCorner?: boolean;
  steel?: boolean;
  padded?: boolean;
  accent?: 'crimson' | 'teal' | 'gold' | 'none';
}

const ACCENT_BAR: Record<NonNullable<PanelProps['accent']>, string> = {
  crimson: 'bg-crimson-500',
  teal: 'bg-teal-400',
  gold: 'bg-gold-300',
  none: 'bg-line-strong',
};

/**
 * 直角战术面板 (docs/design/design-spec.md 5.2)
 * 当 cutCorner 开启时使用闭合切角边框工艺，避免单层 border 出现切角缺口
 */
export function Panel({
  title,
  subtitle,
  headerRight,
  brackets = false,
  interactive = false,
  cutCorner = false,
  steel = false,
  padded = true,
  accent = 'crimson',
  className,
  children,
  ...props
}: PanelProps) {
  const innerContent = (
    <>
      {brackets && <HudBrackets interactive={interactive} />}

      {(title || headerRight) && (
        <div className="flex items-center justify-between gap-3 border-b border-line bg-ink-900/80 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span aria-hidden="true" className={cn('h-4 w-0.5 shrink-0', ACCENT_BAR[accent])} />
            <div className="min-w-0">
              {title && (
                <h3 className="text-title-sm font-medium text-fg truncate">{title}</h3>
              )}
              {subtitle && (
                <p className="font-display text-hud uppercase text-fg-muted truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {headerRight && <div className="shrink-0 flex items-center gap-2">{headerRight}</div>}
        </div>
      )}

      <div className={cn(padded && 'p-4')}>{children}</div>
    </>
  );

  if (cutCorner) {
    return (
      <div
        className={cn(
          'relative rounded-none pgr-chamfer-frame clip-corner-md',
          interactive && 'group transition-colors duration-fast ease-enter hover:bg-fg/40',
          className,
        )}
        {...props}
      >
        <div
          className={cn(
            'relative h-full w-full pgr-chamfer-frame-inner',
            steel ? 'bg-steel-grid' : 'pgr-panel-sheen',
          )}
        >
          {innerContent}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative rounded-none border border-line',
        steel ? 'bg-steel-grid' : 'pgr-panel-sheen',
        interactive && 'group transition-colors duration-fast ease-enter hover:border-line-strong',
        className,
      )}
      {...props}
    >
      {innerContent}
    </div>
  );
}
