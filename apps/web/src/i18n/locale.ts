/**
 * The interface language. A module-level value, so that plain formatting
 * functions can read it as well as components.
 *
 * Before sign-in it follows the browser; after sign-in the account's setting,
 * which the bot shares. The public demo opens in English unless the visitor
 * picks another language.
 */
import { useSyncExternalStore } from 'react';

import type { Locale } from '../../../../shared/api';

export type { Locale };

const STORAGE_KEY = 'mf_locale';

const listeners = new Set<() => void>();
let current: Locale = initialLocale();
document.documentElement.lang = current;

function initialLocale(): Locale {
  const stored = readStored();
  if (stored === 'en' || stored === 'ru') return stored;
  return navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

/** Storage can be unavailable, e.g. blocked by the browser's privacy settings. */
function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Whether this browser already has a language of its own for the app. */
export const hasStoredLocale = (): boolean => readStored() !== null;

export const getLocale = (): Locale => current;

export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  document.documentElement.lang = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // The choice then lasts until the page is reloaded.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useLocale = (): Locale => useSyncExternalStore(subscribe, getLocale);

/** The entry of a `{ en, ru }` dictionary for the current language. */
export function useText<T>(dictionary: Record<Locale, T>): T {
  return dictionary[useLocale()];
}
