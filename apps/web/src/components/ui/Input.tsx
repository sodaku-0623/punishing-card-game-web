'use client';

import React from 'react';
import { cn } from '@/lib/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string | null;
  hint?: string;
  containerClassName?: string;
  leftSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
}

/**
 * 星轨输入框
 */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  function Input(
    {
      label,
      error,
      hint,
      id,
      className,
      containerClassName,
      leftSlot,
      rightSlot,
      ...props
    },
    ref,
  ) {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;

    return (
      <div className={cn('w-full', containerClassName)}>
        {label && (
          <label
            htmlFor={inputId}
            className="block text-label-sm text-fg-secondary mb-1.5 font-medium"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftSlot && (
            <div className="pointer-events-none absolute left-3 flex items-center text-fg-muted">
              {leftSlot}
            </div>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-describedby={error || hint ? inputId + '-help' : undefined}
            aria-invalid={error ? 'true' : undefined}
            className={cn(
              'w-full h-10 px-3 rounded-md bg-surface dark:bg-sunken border text-body-md text-fg placeholder:text-fg-disabled shadow-inset-well select-text',
              'transition-colors duration-fast ease-enter focus:outline-none focus:ring-2',
              error
                ? 'border-vermilion focus:border-vermilion focus:ring-vermilion/20'
                : 'border-hairline-primary hover:border-hairline-strong focus:border-cobalt focus:ring-cobalt/20',
              leftSlot && 'pl-9',
              rightSlot && 'pr-9',
              className,
            )}
            {...props}
          />
          {rightSlot && (
            <div className="absolute right-2.5 flex items-center text-fg-muted">
              {rightSlot}
            </div>
          )}
        </div>
        {error ? (
          <p id={inputId + '-help'} role="alert" className="mt-1 text-label-sm text-vermilion-ink">
            {error}
          </p>
        ) : hint ? (
          <p id={inputId + '-help'} className="mt-1 text-label-sm text-fg-muted">{hint}</p>
        ) : null}
      </div>
    );
  },
);
