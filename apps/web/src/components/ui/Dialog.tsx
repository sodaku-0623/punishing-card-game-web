'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Eye, X } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  blurBackdrop?: boolean;
  closeOnBackdrop?: boolean;
  hideCloseButton?: boolean;
  /** 允许在决策或选择类弹窗中暂时折叠遮罩，查看后方真实战场局势 */
  allowPeekBoard?: boolean;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<DialogProps['size']>, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
};

/**
 * 战双切角模态弹窗 (docs/design/design-spec.md 5.7)
 * 支持 role="dialog"、aria-modal、Esc 关闭、焦点锁定与可选战场窥视模式
 */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  blurBackdrop = false,
  closeOnBackdrop = true,
  hideCloseButton = false,
  allowPeekBoard = false,
  footer,
  className,
  children,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  const [isPeekingBoard, setIsPeekingBoard] = useState(false);

  useEffect(() => {
    if (!open) {
      setIsPeekingBoard(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const prevActive = document.activeElement as HTMLElement | null;
    if (!isPeekingBoard) {
      panelRef.current?.focus();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (isPeekingBoard) {
          setIsPeekingBoard(false);
          return;
        }
        onClose();
        return;
      }

      // Tab 焦点锁定在弹窗内 (5.7)
      if (!isPeekingBoard && e.key === 'Tab' && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === panelRef.current) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      prevActive?.focus?.();
    };
  }, [open, onClose, isPeekingBoard]);

  if (!open) return null;

  if (allowPeekBoard && isPeekingBoard) {
    return (
      <div className="fixed top-2 left-1/2 -translate-x-1/2 z-modal pointer-events-auto">
        <div
          role="region"
          aria-label="正在检视战场"
          className="pgr-chamfer-frame clip-corner-sm shadow-overlay"
        >
          <div className="pgr-chamfer-frame-inner bg-ink-900 px-4 py-2 flex items-center gap-3">
            <span aria-hidden="true" className="h-3 w-0.5 bg-teal-400" />
            <Eye className="w-3.5 h-3.5 text-teal-400 shrink-0" />
            <span className="text-caption font-medium text-fg whitespace-nowrap">
              正在检视战场{title ? ` · ${typeof title === 'string' ? title : '当前决策'}` : ''}
            </span>
            <button
              type="button"
              onClick={() => setIsPeekingBoard(false)}
              className="px-2.5 py-1 bg-crimson-500 hover:bg-crimson-hover text-fg text-caption font-semibold clip-corner-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              返回选择
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'fixed inset-0 z-modal flex items-center justify-center p-4 bg-overlay animate-in fade-in duration-fast',
        blurBackdrop && 'backdrop-blur-md',
      )}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={cn(
          'relative w-full pgr-chamfer-frame clip-corner-md shadow-overlay',
          'flex flex-col max-h-[90vh] overflow-hidden focus:outline-none',
          'animate-in fade-in zoom-in-95 duration-fast',
          SIZE_CLASSES[size],
          className,
        )}
      >
        <div className="relative flex flex-col flex-1 min-h-0 w-full bg-ink-900 pgr-chamfer-frame-inner overflow-hidden">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 right-0 h-0.5 bg-crimson-500/80"
          />
          {(title || !hideCloseButton || allowPeekBoard) && (
            <div className="flex items-center justify-between gap-3 border-b border-line bg-ink-950/60 px-5 py-3.5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span aria-hidden="true" className="h-4 w-0.5 shrink-0 bg-crimson-500" />
                <div className="min-w-0">
                  {title && (
                    <h2 id={titleId} className="text-title-sm font-semibold text-fg truncate">
                      {title}
                    </h2>
                  )}
                  {subtitle && (
                    <p className="font-display text-hud uppercase text-fg-muted truncate">
                      {subtitle}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {allowPeekBoard && (
                  <button
                    type="button"
                    onClick={() => setIsPeekingBoard(true)}
                    className="h-8 px-2.5 inline-flex items-center gap-1.5 border border-line-teal bg-teal-900/40 text-caption text-teal-400 hover:bg-teal-400/15 transition-colors duration-fast cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>查看战场</span>
                  </button>
                )}
                {!hideCloseButton && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭弹窗"
                    className="h-8 w-8 inline-flex items-center justify-center border border-line text-fg-secondary hover:text-fg hover:border-line-strong hover:bg-ink-800 transition-colors duration-fast cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

          {footer && (
            <div className="flex items-center justify-end gap-3 border-t border-line px-5 py-3 bg-ink-950/70 shrink-0">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
