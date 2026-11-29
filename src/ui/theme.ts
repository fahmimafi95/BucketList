import { createContext, useContext, useEffect, useState } from 'react';
import type { Theme } from '../types';

export type ResolvedTheme = 'light' | 'dark';

const QUERY = '(prefers-color-scheme: dark)';

function systemIsDark(): boolean {
  try {
    return window.matchMedia(QUERY).matches;
  } catch {
    return false;
  }
}

export function resolveTheme(theme: Theme): ResolvedTheme {
  if (theme === 'system') return systemIsDark() ? 'dark' : 'light';
  return theme;
}

/** Resolves 'system' to light/dark and follows OS changes live. */
export function useResolvedTheme(theme: Theme): ResolvedTheme {
  const [sysDark, setSysDark] = useState(systemIsDark);
  useEffect(() => {
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia(QUERY);
    } catch {
      return;
    }
    const onChange = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  if (theme === 'system') return sysDark ? 'dark' : 'light';
  return theme;
}

/** Sets data-theme on <html> and updates the browser UI colour. */
export function applyTheme(resolved: ResolvedTheme) {
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0b1220' : '#0f766e');
}

export const ThemeContext = createContext<ResolvedTheme>('light');
export const useTheme = () => useContext(ThemeContext);
