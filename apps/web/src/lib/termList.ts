import type { KeywordKind } from '../api';
import { MAX_TERM_LENGTH } from './selection';

/**
 * A term the way the server compares it (`matching/normalize.ts`): case, punctuation and the two
 * Russian spellings of “yo” don’t matter. Used to spot duplicates before sending: “Vue.js” and
 * “vue js” are one word. Keep it in step with the server.
 */
function normalizeTerm(term: string): string {
  return term
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Splits pasted text into terms on newlines, commas and semicolons; empty pieces are dropped. */
export function splitTerms(text: string): string[] {
  return text
    .split(/[\n\r,;]+/)
    .map((term) => term.trim())
    .filter(Boolean);
}

/** The most words the server accepts at once (`routes/keywords.ts`). */
export const BULK_LIMIT = 300;

export type InvalidReason = 'too_long' | 'only_punctuation';

export interface TermReport {
  /** Will be added. */
  fresh: string[];
  /** Already among the subscription’s keywords or repeated in the list. */
  duplicates: string[];
  /** Rejected: too long or punctuation only. */
  invalid: Array<{ term: string; reason: InvalidReason }>;
}

/** Sorts terms of one kind the way the server will. `existing` holds the saved terms of that kind. */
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
 * Terms that would end up both among the stop words and among “any of” or required ones, so such a
 * message could never pass. Only pairs that involve a new term are reported.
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
