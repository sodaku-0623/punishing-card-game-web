'use client';

import { useEffect, useRef } from 'react';
import { isEditableHotkeyTarget } from '@/lib/game-hotkeys';

export interface ReplayHotkeyContext {
  enabled?: boolean;
  onTogglePlay: () => void;
  onStepPrev: () => void;
  onStepNext: () => void;
  onJumpStart: () => void;
  onJumpEnd: () => void;
  onTurnPrev: () => void;
  onTurnNext: () => void;
  onCyclePov: () => void;
  onSetSpeed: (speed: number) => void;
  onToggleTheme?: () => void;
}

const SPEED_KEYS: Record<string, number> = {
  '1': 0.5,
  '2': 1,
  '3': 2,
  '4': 4,
};

/**
 * 回放工作室全局键盘快捷键导航 Hook：
 * Space 播放/暂停，←/→ 步进，[/] 按回合跳转，Home/End 首尾帧，V 切换视角，D 切换主题，1~4 倍速。
 */
export function useReplayHotkeys(ctx: ReplayHotkeyContext): void {
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  useEffect(() => {
    if (ctx.enabled === false || typeof window === 'undefined') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || isEditableHotkeyTarget(e.target)) return;
      // 让键盘焦点所在的按钮保留原生空格激活行为，避免同时切换播放。
      if (e.key === ' ' && e.target instanceof Element && e.target.closest('button, summary')) return;
      if (e.repeat && !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (
        typeof document !== 'undefined' &&
        document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        return;
      }

      const cur = ctxRef.current;
      if (e.key === ' ') {
        e.preventDefault();
        cur.onTogglePlay();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        cur.onStepPrev();
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        cur.onStepNext();
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        cur.onJumpStart();
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        cur.onJumpEnd();
        return;
      }
      if (e.key === '[') {
        e.preventDefault();
        cur.onTurnPrev();
        return;
      }
      if (e.key === ']') {
        e.preventDefault();
        cur.onTurnNext();
        return;
      }
      if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        cur.onCyclePov();
        return;
      }
      if ((e.key === 'd' || e.key === 'D') && cur.onToggleTheme) {
        e.preventDefault();
        cur.onToggleTheme();
        return;
      }
      const speed = SPEED_KEYS[e.key];
      if (speed !== undefined) {
        e.preventDefault();
        cur.onSetSpeed(speed);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [ctx.enabled]);
}
