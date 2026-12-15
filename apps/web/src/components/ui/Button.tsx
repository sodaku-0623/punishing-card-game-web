'use client';

import React from 'react';
import { cn } from '@/lib/cn';

export type ButtonVariant =
  | 'primary'
  | 'cobalt'
  | 'ink'
  | 'secondary'
  | 'teal'
  | 'ghost'
  | 'danger'
  | 'danger-subtle'
  | 'icon';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-cobalt text-fg-on-accent border border-transparent shadow-ceramic hover:bg-cobalt-hover disabled:bg-sunken disabled:text-fg-disabled disabled:border-hairline-subtle disabled:shadow-none',
  cobalt:
    'bg-cobalt text-fg-on-accent border border-transparent shadow-ceramic hover:bg-cobalt-hover disabled:bg-sunken disabled:text-fg-disabled disabled:border-hairline-subtle disabled:shadow-none',
  ink:
    'bg-fg text-fg-inverse border border-transparent shadow-ceramic hover:bg-fg/90 disabled:bg-sunken disabled:text-fg-disabled disabled:shadow-none',
  secondary:
    'bg-surface text-fg border border-hairline-primary shadow-ceramic hover:bg-surface-2 hover:border-hairline-strong disabled:bg-sunken disabled:text-fg-disabled disabled:border-hairline-subtle disabled:shadow-none',
  teal:
    'bg-cobalt-soft text-cobalt-ink border border-cobalt-border shadow-xs hover:bg-cobalt hover:text-fg-on-accent hover:border-cobalt disabled:bg-sunken disabled:text-fg-disabled disabled:border-hairline-subtle',
  ghost:
    'bg-transparent text-fg-secondary border border-transparent hover:bg-sunken hover:text-fg disabled:text-fg-disabled disabled:hover:bg-transparent',
  danger:
    'bg-vermilion text-fg-on-accent border border-transparent shadow-ceramic hover:bg-vermilion-hover disabled:bg-sunken disabled:text-fg-disabled disabled:shadow-none',
  'danger-subtle':
    'bg-vermilion-soft text-vermilion-ink border border-vermilion-border hover:bg-vermilion hover:text-fg-on-accent hover:border-vermilion disabled:bg-sunken disabled:text-fg-disabled disabled:border-hairline-subtle',
  icon:
    'bg-surface text-fg-secondary border border-hairline-primary shadow-xs hover:text-fg hover:border-hairline-strong hover:bg-surface-2 disabled:bg-sunken disabled:text-fg-disabled',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-label-sm gap-1',
  sm: 'h-8 px-3 text-label-sm gap-1.5',
  md: 'h-9 px-4 text-body-sm gap-2',
  lg: 'h-11 px-5 text-body-md gap-2',
};

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 w-7 p-0',
  sm: 'h-8 w-8 p-0',
  md: 'h-9 w-9 p-0',
  lg: 'h-11 w-11 p-0',
};

/**
 * 星轨操作按钮
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'secondary',
      size = 'md',
      loading = false,
      disabled,
      className,
      children,
      type = 'button',
      ...props
    },
    ref,
  ) {
    const isDisabled = disabled || loading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={cn(
          'inline-flex items-center justify-center rounded-md font-semibold whitespace-nowrap select-none',
          'transition-all duration-fast ease-enter cursor-pointer active:translate-y-px disabled:cursor-not-allowed disabled:active:translate-y-0',
          VARIANT_CLASSES[variant],
          variant === 'icon' ? ICON_SIZE_CLASSES[size] : SIZE_CLASSES[size],
          className,
        )}
        {...props}
      >
        {loading && (
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 border-2 border-current border-t-transparent rounded-full animate-spin"
          />
        )}
        {children}
      </button>
    );
  },
);
