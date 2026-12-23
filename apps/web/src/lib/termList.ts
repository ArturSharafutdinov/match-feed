import type { KeywordKind } from '../api';
import { MAX_TERM_LENGTH } from './selection';

/**
 * Вид слова в том виде, как его сравнивает сервер (`matching/normalize.ts`): регистр, «ё» и знаки
 * препинания не важны. По нему находим дубли заранее, до отправки: «Vue.js» и «vue js» — одно слово.
 */
function normalizeTerm(term: string): string {
  return term
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Слова из вставленного текста: разделяют перенос строки, запятая и «;». Пустое отбрасывается. */
export function splitTerms(text: string): string[] {
  return text
    .split(/[\n\r,;]+/)
    .map((term) => term.trim())
    .filter(Boolean);
}

/** За один раз сервер принимает не больше стольких слов (`routes/keywords.ts`). */
export const BULK_LIMIT = 300;

export type InvalidReason = 'too_long' | 'only_punctuation';

export interface TermReport {
  /** Что добавится. */
  fresh: string[];
  /** Уже есть среди слов подписки или повторяется в списке. */
  duplicates: string[];
  /** Не подойдёт: слишком длинное или состоит из одних знаков. */
  invalid: Array<{ term: string; reason: InvalidReason }>;
}

/** Раскладывает слова одного вида так же, как это сделает сервер. `existing` — слова этого вида, уже заведённые. */
export function reportTerms(terms: string[], existing: string[]): TermReport {
  const seen = new Set(existing.map(normalizeTerm));
  const report: TermReport = { fresh: [], duplicates: [], invalid: [] };

  for (const term of terms) {
    const norm = normalizeTerm(term);
    if (term.length > MAX_TERM_LENGTH) report.invalid.push({ term, reason: 'too_long' });
    else if (!norm) report.invalid.push({ term, reason: 'only_punctuation' });
    else if (seen.has(norm)) report.duplicates.push(term);
    else {
      seen.add(norm);
      report.fresh.push(term);
    }
  }
  return report;
}

/**
 * Слова, которые после добавления окажутся и в стоп-словах, и в «любом из» или обязательных:
 * такое сообщение не пройдёт никогда. Смотрим только на те пары, где участвует новое слово.
 */
export function findConflicts(
  fresh: Record<KeywordKind, string[]>,
  existing: Record<KeywordKind, string[]>,
): string[] {
  const norms = (terms: string[]) => new Set(terms.map(normalizeTerm));
  const stops = norms([...existing.exclude, ...fresh.exclude]);
  const wanted = norms([
    ...existing.require,
    ...fresh.require,
    ...existing.include,
    ...fresh.include,
  ]);

  const conflicts = new Map<string, string>();
  for (const term of [...fresh.require, ...fresh.include]) {
    const norm = normalizeTerm(term);
    if (stops.has(norm)) conflicts.set(norm, term);
  }
  for (const term of fresh.exclude) {
    const norm = normalizeTerm(term);
    if (wanted.has(norm)) conflicts.set(norm, term);
  }
  return [...conflicts.values()];
}
