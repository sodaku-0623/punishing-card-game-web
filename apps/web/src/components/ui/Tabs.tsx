'use client';

import React from 'react';
import { cn } from '@/lib/cn';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

export interface TabsProps<T extends string = string> {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  variant?: 'line' | 'underline' | 'pill' | 'segmented';
  className?: string;
}

/**
 * 星轨标签导航
 * underline/line: 鸢尾紫下划线
 * segmented/pill: 分段选项
 */
export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  variant = 'underline',
  className,
}: TabsProps<T>) {
  const isSegmented = variant === 'pill' || variant === 'segmented';

  const moveTab = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const from = tabs.findIndex(tab => tab === event.target);
    if (from < 0) return;
    const next: Record<string, number> = {
      ArrowRight: (from + 1) % tabs.length,
      ArrowLeft: (from + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    const destination = next[event.key];
    if (destination === undefined || !tabs[destination]) return;
    event.preventDefault();
    event.stopPropagation();
    tabs[destination]!.focus();
    tabs[destination]!.click();
  };

  if (isSegmented) {
    return (
      <div
        role="tablist" onKeyDown={moveTab}
        className={cn(
          'inline-flex flex-wrap items-center gap-0.5 rounded-full bg-sunken border border-hairline-subtle p-0.5 shadow-inset-well',
          className,
        )}
      >
        {items.map((item) => {
          const active = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              role="tab" tabIndex={active ? 0 : -1}
              aria-selected={active}
              onClick={() => onChange(item.id)}
              className={cn(
                'relative inline-flex items-center gap-1.5 rounded-full h-7 px-3 text-label-sm font-medium whitespace-nowrap shrink-0 transition-all duration-fast cursor-pointer',
                active
                  ? 'bg-surface text-fg border border-hairline-subtle shadow-ceramic'
                  : 'text-fg-muted hover:text-fg',
              )}
            >
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span
                  className={cn(
                    'font-mono tabular-nums text-micro px-1.5 py-0.5 rounded-full',
                    active ? 'bg-cobalt-soft text-cobalt-ink' : 'text-fg-muted',
                  )}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist" onKeyDown={moveTab}
      className={cn(
        'flex flex-wrap items-end gap-6 border-b border-hairline-subtle',
        className,
      )}
    >
      {items.map((item, idx) => {
        const active = item.id === value;
        const indexLabel = String(idx + 1).padStart(2, '0');

        return (
          <button
            key={item.id}
            type="button"
            role="tab" tabIndex={active ? 0 : -1}
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              'group relative pb-3 pt-1.5 text-left whitespace-nowrap shrink-0 transition-colors duration-fast cursor-pointer',
              active ? 'text-fg font-semibold' : 'text-fg-muted hover:text-fg',
            )}
          >
            <div className="flex items-baseline gap-1.5">
              <span
                aria-hidden="true"
                className={cn(
                  'font-mono text-micro tabular-nums transition-colors duration-fast',
                  active ? 'text-cobalt-ink font-semibold' : 'text-fg-muted group-hover:text-fg-muted',
                )}
              >
                {indexLabel}
              </span>
              <span className="text-body-md">{item.label}</span>
              {typeof item.count === 'number' && (
                <span
                  className={cn(
                    'font-mono tabular-nums text-micro px-1.5 py-0.5 rounded-full',
                    active ? 'bg-cobalt-soft text-cobalt-ink' : 'bg-sunken text-fg-muted',
                  )}
                >
                  {item.count}
                </span>
              )}
            </div>
            <span
              aria-hidden="true"
              className={cn(
                'absolute inset-x-0 -bottom-px h-0.5 bg-cobalt transition-all duration-base ease-enter',
                active ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0 group-hover:opacity-40 group-hover:scale-x-50',
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
