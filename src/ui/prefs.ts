// Tiny localStorage mirror of language/theme so the error screen and the very first paint
// (before IndexedDB has loaded) can use the user's choice. The real source of truth is Settings in the DB.
import type { Language, Theme } from '../types';

const LANG_KEY = 'bucketlist.lang';
const THEME_KEY = 'bucketlist.theme';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage blocked — ignore */
  }
}

export function cachedLang(): Language {
  return read(LANG_KEY) === 'ms' ? 'ms' : 'en';
}

export function cacheLang(lang: Language) {
  write(LANG_KEY, lang);
}

export function cachedTheme(): Theme {
  const v = read(THEME_KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function cacheTheme(theme: Theme) {
  write(THEME_KEY, theme);
}
