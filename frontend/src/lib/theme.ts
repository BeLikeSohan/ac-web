import { useSyncExternalStore } from 'react';

/** 'system' follows the OS setting. The choice is remembered per browser. */
export type ThemePref = 'light' | 'dark' | 'system';
export type Theme = 'light' | 'dark';

const KEY = 'astro.theme';
const listeners = new Set<() => void>();

const media = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null);

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

const resolve = (p: ThemePref): Theme => (p === 'system' ? (media()?.matches ? 'dark' : 'light') : p);

function apply() {
  const theme = resolve(readPref());
  document.documentElement.classList.toggle('dark', theme === 'dark');
  listeners.forEach((l) => l());
}

export function setThemePref(p: ThemePref) {
  try {
    if (p === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    /* storage blocked: the choice just won't persist */
  }
  apply();
}

/** Call once at startup: applies the theme and follows OS changes in 'system' mode. */
export function initTheme() {
  apply();
  media()?.addEventListener?.('change', apply);
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useTheme() {
  const pref = useSyncExternalStore(subscribe, readPref, () => 'system' as ThemePref);
  const theme = useSyncExternalStore(subscribe, () => resolve(readPref()), () => 'light' as Theme);
  return { pref, theme, setPref: setThemePref, toggle: () => setThemePref(theme === 'dark' ? 'light' : 'dark') };
}
