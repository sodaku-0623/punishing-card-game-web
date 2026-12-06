import React from 'react';
import { cn } from '@/lib/cn';

export interface HudRuleProps {
  code?: string;
  align?: 'left' | 'right' | 'center';
  accent?: 'muted' | 'crimson';
  className?: string;
}

/**
 * 瑞士建筑 1px 精密分割细线
 */
export function HudRule({ code, align = 'left', accent = 'muted', className }: HudRuleProps) {
  const dotClass = accent === 'crimson' ? 'bg-vermilion' : 'bg-cobalt';

  return (
    <div
      aria-hidden="true"
      className={cn('flex items-center gap-2.5 select-none pointer-events-none', className)}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', dotClass)} />
      <span className="h-px flex-1 bg-hairline-subtle" />
      {code && (
        <span
          className={cn(
            'font-mono text-eyebrow uppercase text-fg-muted shrink-0',
            align === 'center' && 'px-1',
          )}
        >
          {code}
        </span>
      )}
      {code && <span className="h-px flex-1 bg-hairline-subtle" />}
    </div>
  );
}
