import type { Match } from '../api';
import { getLocale } from '../i18n/locale';

/** The words that matched. The server sends them as a JSON string. */
export function termsOf(match: Match): string[] {
  try {
    const parsed: unknown = JSON.parse(match.matched_terms);
    return Array.isArray(parsed)
      ? parsed.filter((term): term is string => typeof term === 'string')
      : [];
  } catch {
    return [];
  }
}

/** The label of a source: its title, else its @username, else a generic word. */
export function sourceName(match: Pick<Match, 'source_title' | 'source_username'>): string {
  const fallback = { en: 'Source', ru: 'Источник' }[getLocale()];
  return match.source_title ?? match.source_username ?? fallback;
}
