/** The interface languages and how one is picked. */

import type { Locale } from '../../../../shared/api.js';

export type { Locale };

const DEFAULT_LOCALE: Locale = 'en';

/** `ru-RU`, `ru` → `ru`; `en-GB` → `en`; anything else → null. */
export function parseLocale(tag: string | null | undefined): Locale | null {
  const primary = tag?.trim().toLowerCase().split(/[-_]/)[0];
  return primary === 'ru' || primary === 'en' ? primary : null;
}

export const localeFromTag = (tag: string | null | undefined): Locale =>
  parseLocale(tag) ?? DEFAULT_LOCALE;

/** The preferred language of an `Accept-Language` header: its first entry. */
export const localeFromHeader = (header: string | undefined): Locale =>
  localeFromTag(header?.split(',')[0]?.split(';')[0]);
