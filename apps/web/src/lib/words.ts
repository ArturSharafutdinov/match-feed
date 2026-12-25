/**
 * What counts as a word: the same rules as `matching/normalize.ts` on the
 * server, which highlighting, selection and duplicate checks have to agree with.
 */

/** “C++17” and “C#10”: after a one-letter name a number is a version of it. */
const VERSIONED_NAME = /(?<![\p{L}\p{N}])\p{L}(?:\+\+|#)(?=\p{N})/gu;
/** Elsewhere `+` and `#` belong to a word only when they end it. */
const LOOSE_SIGNS = /(?<![\p{L}+#])[+#]+|[+#]+(?=[\p{L}\p{N}])/gu;
const SEPARATORS = /[^\p{L}\p{N}+#]+/u;

/** The words of a term or a phrase, as they were typed. */
export function wordsOf(term: string): string[] {
  return term
    .replace(VERSIONED_NAME, '$& ')
    .replace(LOOSE_SIGNS, ' ')
    .split(SEPARATORS)
    .filter(Boolean);
}
