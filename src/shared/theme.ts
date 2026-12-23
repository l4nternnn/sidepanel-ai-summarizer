import type { ThemeMode } from './types';

const STORAGE_KEY = 'edge-ai-theme';
const QUERY = '(prefers-color-scheme: dark)';

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  return typeof window !== 'undefined' && window.matchMedia?.(QUERY)?.matches ? 'dark' : 'light';
}

export function applyTheme(mode: ThemeMode) {
  const resolved = resolveTheme(mode);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.style.colorScheme = resolved;
  }
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
  return resolved;
}

export function watchSystemTheme(mode: ThemeMode) {
  applyTheme(mode);
  if (mode !== 'system' || typeof window === 'undefined' || !window.matchMedia) return () => {};
  const media = window.matchMedia(QUERY);
  const update = () => applyTheme('system');
  media.addEventListener?.('change', update);
  return () => media.removeEventListener?.('change', update);
}
