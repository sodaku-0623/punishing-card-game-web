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
  variant?: 'default' | 'board-peek';
  blurBackdrop?: boolean;
  closeOnBackdrop?: boolean;
  hideCloseButton?: boolean;
  /** 允许在决策或选择类弹窗中暂时折叠遮罩，清晰查看后方战场局势 */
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
 * 星轨模态窗口
 * 支持 role="dialog"、aria-modal、Esc 关闭、焦点锁定与对局透视棋盘模式
 */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  variant,
  blurBackdrop = true,
  closeOnBackdrop = true,
  hideCloseButton = false,
  allowPeekBoard = false,
  footer,
  className,
  children,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  // 表单输入会重新创建回调，锁定焦点只与开关和透视状态有关。
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  const [isPeekingBoard, setIsPeekingBoard] = useState(false);

  const isBoardPeekVariant = variant === 'board-peek' || allowPeekBoard;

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
        closeRef.current();
        return;
      }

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
  }, [open, isPeekingBoard]);

  if (!open) return null;

  if (allowPeekBoard && isPeekingBoard) {
    return (
      <div className="fixed top-12 left-1/2 -translate-x-1/2 z-modal pointer-events-auto animate-in fade-in duration-fast">
        <div
          role="region"
          aria-label="正在检视战场"
          className="rounded-full bg-elevated border border-cobalt-border shadow-float px-4 py-1.5 flex items-center gap-3"
        >
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-cobalt animate-pulse shrink-0" />
          <Eye className="w-3.5 h-3.5 text-cobalt-ink shrink-0" />
          <span className="text-label-sm font-medium text-fg whitespace-nowrap">
            正在透视战场{title ? ` · ${typeof title === 'string' ? title : '当前决策'}` : ''}
          </span>
          <button
            type="button"
            onClick={() => setIsPeekingBoard(false)}
            className="px-3 py-1 rounded-full bg-cobalt hover:bg-cobalt-hover text-fg-on-accent text-label-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            返回选择
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'fixed inset-0 z-modal flex items-center justify-center p-4 animate-in fade-in duration-fast',
        isBoardPeekVariant
          ? 'bg-scrim/15 dark:bg-scrim/35'
          : 'bg-scrim/35 dark:bg-scrim/65',
        !isBoardPeekVariant && blurBackdrop && 'backdrop-blur-sm',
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
          'relative w-full rounded-dialog border border-hairline-primary shadow-float overflow-hidden',
          isBoardPeekVariant ? 'bg-glass-board/95 backdrop-blur-md' : 'bg-elevated',
          'flex flex-col orbit-dialog focus:outline-none',
          'animate-in fade-in zoom-in-95 duration-fast',
          SIZE_CLASSES[size],
          className,
        )}
      >
        {(title || !hideCloseButton || allowPeekBoard) && (
          <div className="flex items-center justify-between gap-3 border-b border-hairline-subtle bg-surface-2/80 px-5 py-3.5 shrink-0">
            <div className="min-w-0">
              {subtitle && (
                <p className="font-mono text-eyebrow uppercase text-fg-muted truncate mb-0.5">
                  {subtitle}
                </p>
              )}
              {title && (
                <h2 id={titleId} className="text-title-md font-semibold text-fg truncate">
                  {title}
                </h2>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {allowPeekBoard && (
                <button
                  type="button"
                  onClick={() => setIsPeekingBoard(true)}
                  className="h-8 px-3 rounded-full inline-flex items-center gap-1.5 border border-cobalt-border bg-cobalt-soft text-label-sm font-medium text-cobalt-ink hover:bg-cobalt hover:text-fg-on-accent transition-colors duration-fast cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>透视战场</span>
                </button>
              )}
              {!hideCloseButton && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭弹窗"
                  className="h-8 w-8 rounded-full inline-flex items-center justify-center border border-hairline-primary bg-surface text-fg-secondary hover:text-fg hover:border-hairline-strong hover:bg-surface-2 transition-colors duration-fast cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2.5 border-t border-hairline-subtle px-5 py-3.5 bg-surface-2/80 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
