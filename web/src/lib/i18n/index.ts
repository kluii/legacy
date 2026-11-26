/**
 * i18n runtime: EN is the source of truth (flat dotted keys), fr.json mirrors
 * the exact key set (docs/01 §7, plan T11 enforces parity). t() interpolates
 * "{var}" placeholders and falls back to EN, then to the key itself.
 */
import { useSyncExternalStore } from 'react';
import en from './en.json';
import fr from './fr.json';

export type Locale = 'en' | 'fr';

const DICTS: Record<Locale, Record<string, string>> = { en, fr };
const STORAGE_KEY = 'klui_locale';

const listeners = new Set<() => void>();
function emitChange(): void {
  for (const fn of listeners) fn();
}

export function detectLocale(): Locale {
  const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
  if (stored === 'en' || stored === 'fr') return stored;
  if (globalThis.navigator?.language?.toLowerCase().startsWith('fr')) return 'fr';
  return 'en';
}

let currentLocale: Locale = detectLocale();

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(locale: Locale): void {
  currentLocale = locale;
  globalThis.localStorage?.setItem(STORAGE_KEY, locale);
  emitChange();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders the component when the locale changes (pair with t()). */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

export function t(key: string, vars?: Record<string, string | number>): string {
  let text: string = DICTS[currentLocale][key] ?? DICTS.en[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}

/** Convenience hook for components that must re-render on locale change. */
export function useT(): typeof t {
  useLocale();
  return t;
}
