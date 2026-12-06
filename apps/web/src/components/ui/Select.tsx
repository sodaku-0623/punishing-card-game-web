'use client';

import React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string | null;
  hint?: string;
  containerClassName?: string;
}

/**
 * 直角战术下拉选择器，与 Input 保持一致高度与聚焦规范 (docs/design/design-spec.md 5.6)
 */
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    {
      label,
      error,
      hint,
      id,
      className,
      containerClassName,
      children,
      ...props
    },
    ref,
  ) {
    const generatedId = React.useId();
    const selectId = id ?? generatedId;

    return (
      <div className={cn('w-full', containerClassName)}>
        {label && (
          <label
            htmlFor={selectId}
            className="block text-caption text-fg-muted mb-1.5 font-medium"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          <select
            ref={ref}
            id={selectId}
            aria-invalid={error ? 'true' : undefined}
            className={cn(
              'w-full h-9 pl-3 pr-8 appearance-none bg-ink-800 border text-body-sm text-fg rounded-none',
              'transition-colors duration-fast ease-enter focus:outline-none cursor-pointer',
              error
                ? 'border-crimson-400 focus:border-crimson-400'
                : 'border-line hover:border-line-strong focus:border-teal-400 focus:bg-ink-850',
              className,
            )}
            {...props}
          >
            {children}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 w-3.5 h-3.5 text-fg-muted"
          />
        </div>
        {error ? (
          <p className="mt-1 text-caption text-crimson-400">{error}</p>
        ) : hint ? (
          <p className="mt-1 text-caption text-fg-muted">{hint}</p>
        ) : null}
      </div>
    );
  },
);
