'use client';

import { useEffect, useRef } from 'react';
import { dispatchGameHotkey, type GameHotkeyContext } from '@/lib/game-hotkeys';

export type UseGameHotkeysContext = GameHotkeyContext;

/**
 * 全局对局快捷键监听 Hook。
 * 使用 Ref 保持最新的状态与回调，使 window keydown 监听器仅绑定一次，
 * 避免高频状态变化导致反复解绑与重绑。
 */
export function useGameHotkeys(
  context: UseGameHotkeysContext,
  enabled = true
): void {
  const contextRef = useRef<UseGameHotkeysContext>(context);
  contextRef.current = context;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const latest = contextRef.current;
      const hasDomOverlay =
        latest.hasDomOverlay ??
        (typeof document !== 'undefined' &&
          Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]')));

      dispatchGameHotkey(e, {
        ...latest,
        hasDomOverlay,
      });
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled]);
}
