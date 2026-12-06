'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'pgr-tcg-theme';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
});

function applyThemeToDocument(theme: ThemeMode, disableTransitions = false): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (disableTransitions) {
    root.setAttribute('data-theme-switching', 'true');
  }
  root.setAttribute('data-theme', theme);
  root.classList.toggle('dark', theme === 'dark');

  if (disableTransitions && typeof window !== 'undefined') {
    window.requestAnimationFrame(() => {
      root.removeAttribute('data-theme-switching');
    });
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // SSR 与首帧客户端保持一致为 'light'，实际首屏由 layout.tsx 内联脚本在绘制前无闪烁注入
  const [theme, setThemeState] = useState<ThemeMode>('light');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      const attr = document.documentElement.getAttribute('data-theme');
      const resolved: ThemeMode =
        stored === 'dark' || stored === 'light'
          ? stored
          : attr === 'dark'
            ? 'dark'
            : 'light';
      setThemeState(resolved);
      applyThemeToDocument(resolved, false);
    } catch {
      applyThemeToDocument('light', false);
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY && (e.newValue === 'light' || e.newValue === 'dark')) {
        setThemeState(e.newValue);
        applyThemeToDocument(e.newValue, true);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    applyThemeToDocument(next, true);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      applyThemeToDocument(next, true);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
