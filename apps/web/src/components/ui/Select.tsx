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
 * 巴比伦尼亚 V2.0 精密仪器下拉选择器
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
            className="block text-label-sm text-fg-secondary mb-1.5 font-medium"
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
              'w-full h-9 pl-3 pr-8 appearance-none rounded-sm bg-surface dark:bg-sunken border text-body-sm text-fg shadow-inset-well select-text',
              'transition-colors duration-fast ease-enter focus:outline-none focus:ring-2 cursor-pointer whitespace-nowrap',
              error
                ? 'border-vermilion focus:border-vermilion focus:ring-vermilion/20'
                : 'border-hairline-primary hover:border-hairline-strong focus:border-cobalt focus:ring-cobalt/20',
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
          <p role="alert" className="mt-1 text-label-sm text-vermilion-ink">
            {error}
          </p>
        ) : hint ? (
          <p className="mt-1 text-label-sm text-fg-muted">{hint}</p>
        ) : null}
      </div>
    );
  },
);
