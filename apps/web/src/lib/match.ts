import type { Match } from '../api';

/** Слова, которые сработали в сообщении. Сервер отдаёт их JSON-строкой. */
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

/** Название источника для подписи: заголовок, иначе @username, иначе «Источник». */
export function sourceName(match: Pick<Match, 'source_title' | 'source_username'>): string {
  return match.source_title ?? match.source_username ?? 'Источник';
}
