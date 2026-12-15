import React from 'react';
import { cn } from '@/lib/cn';

export interface HudStripesProps {
  className?: string;
}

export function HudStripes({ className }: HudStripesProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('hud-stripes h-2 w-16 rounded-full pointer-events-none select-none opacity-60', className)}
    />
  );
}
