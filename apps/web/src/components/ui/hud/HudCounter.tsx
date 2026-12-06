import React from 'react';
import { cn } from '@/lib/cn';

export interface HudCounterProps {
  current: number | string;
  total: number | string;
  prefix?: string;
  className?: string;
}

function padTwo(value: number | string): string {
  if (typeof value === 'number') {
    return String(value).padStart(2, '0');
  }
  return value;
}

export function HudCounter({ current, total, prefix, className }: HudCounterProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex items-baseline gap-1 font-mono tabular-nums text-label-sm select-none pointer-events-none',
        className,
      )}
    >
      {prefix && (
        <span className="font-mono text-eyebrow uppercase text-fg-muted mr-1">{prefix}</span>
      )}
      <span className="font-semibold text-cobalt-ink">{padTwo(current)}</span>
      <span className="text-fg-subtle">/</span>
      <span className="text-fg-muted">{padTwo(total)}</span>
    </span>
  );
}
