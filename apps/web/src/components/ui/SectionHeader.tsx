import React from 'react';
import { cn } from '@/lib/cn';

export interface SectionHeaderProps {
  title: string;
  subtitle: string;
  code?: string;
  pageLabel?: string;
  watermark?: string;
  variant?: 'default' | 'card';
  align?: 'center' | 'left';
  action?: React.ReactNode;
  className?: string;
}

/**
 * 瑞士建筑标尺级章节页头 (docs/design/design-spec.md)
 */
export function SectionHeader({
  title,
  subtitle,
  code,
  pageLabel,
  watermark: _watermark,
  variant = 'default',
  align = 'left',
  action,
  className,
}: SectionHeaderProps) {
  void _watermark;

  if (variant === 'card') {
    return (
      <div
        className={cn(
          'relative overflow-hidden rounded-panel border border-hairline-primary bg-surface shadow-ceramic',
          className,
        )}
      >
        <span aria-hidden="true" className="block h-0.5 w-full bg-cobalt" />
        <div className="bg-vitrine-grid px-6 py-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="min-w-0">
            {(code || subtitle) && (
              <div className="inline-flex items-center gap-2 font-mono text-eyebrow uppercase text-fg-muted mb-1.5">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cobalt shrink-0" />
                <span>{code || subtitle}</span>
                {code && subtitle && (
                  <>
                    <span className="text-hairline-strong">/</span>
                    <span>{subtitle}</span>
                  </>
                )}
              </div>
            )}
            <h1 className="font-display text-display-lg font-bold tracking-tight text-fg">
              {title}
            </h1>
          </div>
          {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
        </div>
      </div>
    );
  }

  if (align === 'center') {
    return (
      <div className={cn('relative py-4 text-center', className)}>
        <div className="inline-flex items-center justify-center gap-2 font-mono text-eyebrow uppercase text-fg-muted mb-1.5">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cobalt" />
          <span>{code ? `${code} · ${subtitle}` : subtitle}</span>
        </div>
        <h2 className="font-display text-title-md font-bold tracking-tight text-fg">{title}</h2>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-hairline-subtle pb-4',
        className,
      )}
    >
      <div className="min-w-0">
        <div className="inline-flex items-center gap-2 font-mono text-eyebrow uppercase text-fg-muted mb-1">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cobalt shrink-0" />
          <span>{code || 'ARCHIVE'}</span>
          {pageLabel && (
            <>
              <span aria-hidden="true" className="text-hairline-strong">/</span>
              <span>{pageLabel}</span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="font-display text-display-lg font-bold tracking-tight text-fg">{title}</h1>
          <span className="font-mono text-eyebrow uppercase text-fg-muted">{subtitle}</span>
        </div>
      </div>
      {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
    </div>
  );
}
