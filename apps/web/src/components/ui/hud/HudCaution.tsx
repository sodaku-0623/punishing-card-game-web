import React from 'react';
import { cn } from '@/lib/cn';

export interface HudCautionProps {
  label?: string;
  accent?: 'muted' | 'crimson' | 'gold';
  className?: string;
}

export function HudCaution({
  label = 'NOTICE',
  accent = 'muted',
  className,
}: HudCautionProps) {
  const colorClass =
    accent === 'crimson'
      ? 'text-vermilion-ink'
      : accent === 'gold'
        ? 'text-amber-ink'
        : 'text-fg-muted';

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex items-center gap-1.5 font-mono text-eyebrow uppercase select-none pointer-events-none',
        colorClass,
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current shrink-0" />
      <span>{label}</span>
    </span>
  );
}
