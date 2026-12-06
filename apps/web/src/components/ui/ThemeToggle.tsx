'use client';

import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useTheme, type ThemeMode } from '@/lib/theme-context';

export interface ThemeToggleProps {
  /** compact 用于对局与回放顶部 44px 紧凑状态栏（双图标实体滑块） */
  compact?: boolean;
  className?: string;
}

/**
 * 巴比伦尼亚白昼 / 夜间分段滑块主题切换器
 * 白昼（☀ 白瓷实验室）↔ 夜间（☾ 轨道碳黑终端），支持无障碍键盘操作与跨标签页持久化同步
 */
export function ThemeToggle({ compact = false, className }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const isDark = theme === 'dark';

  const handleKeyDown = (e: React.KeyboardEvent, current: ThemeMode) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setTheme(current === 'light' ? 'dark' : 'light');
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label="界面主题切换"
      data-testid="theme-toggle"
      className={cn(
        'relative inline-grid grid-cols-2 items-center rounded-full bg-sunken border border-hairline-primary shadow-inset-well p-0.5 select-none shrink-0',
        compact ? 'h-7' : 'h-8',
        className,
      )}
    >
      {/* 滑动白瓷 / 碳铝高亮拇指 */}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-surface border border-hairline-subtle shadow-ceramic transition-transform duration-base ease-enter',
          isDark ? 'translate-x-full' : 'translate-x-0',
        )}
      />

      <button
        type="button"
        role="radio"
        aria-checked={!isDark}
        aria-label="切换至白昼白瓷模式"
        title="白昼模式 · 空中花园白瓷"
        onClick={() => setTheme('light')}
        onKeyDown={(e) => handleKeyDown(e, 'light')}
        className={cn(
          'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-colors duration-fast cursor-pointer',
          compact ? 'px-2 h-6 text-micro' : 'px-2.5 h-7 text-label-sm',
          !isDark ? 'text-fg' : 'text-fg-muted hover:text-fg-secondary',
        )}
      >
        <Sun
          className={cn(
            'shrink-0',
            compact ? 'w-3.5 h-3.5' : 'w-3.5 h-3.5',
            !isDark ? 'text-amber-ink' : 'text-current',
          )}
        />
        {!compact && <span>白昼</span>}
      </button>

      <button
        type="button"
        role="radio"
        aria-checked={isDark}
        aria-label="切换至夜间碳黑模式"
        title="夜间模式 · 轨道暗面碳黑"
        onClick={() => setTheme('dark')}
        onKeyDown={(e) => handleKeyDown(e, 'dark')}
        className={cn(
          'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-colors duration-fast cursor-pointer',
          compact ? 'px-2 h-6 text-micro' : 'px-2.5 h-7 text-label-sm',
          isDark ? 'text-fg' : 'text-fg-muted hover:text-fg-secondary',
        )}
      >
        <Moon
          className={cn(
            'shrink-0',
            compact ? 'w-3.5 h-3.5' : 'w-3.5 h-3.5',
            isDark ? 'text-cobalt-ink' : 'text-current',
          )}
        />
        {!compact && <span>夜间</span>}
      </button>
    </div>
  );
}
