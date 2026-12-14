'use client';

import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useTheme } from '@/lib/theme-context';

export interface ThemeToggleProps { compact?: boolean; className?: string }

/** 单一键盘焦点，方向键在切换主题的同时移动焦点。 */
export function ThemeToggle({ compact = false, className }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="界面主题切换" data-testid="theme-toggle"
      className={cn('orbit-mode', compact && 'orbit-mode-small', className)}>
      {(['light', 'dark'] as const).map(mode => {
        const day = mode === 'light';
        const Icon = day ? Sun : Moon;
        const name = day ? '白昼' : '夜间';
        return (
          <button type="button" role="radio" key={mode} aria-label={'切换至' + name + '模式'}
            title={name + '模式'} aria-checked={theme === mode} tabIndex={theme === mode ? 0 : -1}
            onClick={() => setTheme(mode)}
            onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              const other = day ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling;
              setTheme(day ? 'dark' : 'light');
              if (other instanceof HTMLElement) other.focus();
            }}>
            <Icon size={compact ? 14 : 16} aria-hidden />
            {!compact && <span>{name}</span>}
          </button>
        );
      })}
    </div>
  );
}
