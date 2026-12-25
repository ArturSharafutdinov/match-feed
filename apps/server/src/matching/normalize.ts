/**
 * Normalises text for matching against keywords.
 *
 * Messages and terms are brought to one form, so that “PlayStation 5” and
 * “playstation-5” behave alike and the Russian “ё” matches “е”. There is
 * deliberately no morphology: stemming Russian gives too many false matches, and
 * a needed word form can always be added as a keyword of its own.
 */

export interface Normalized {
  /** The text in lower case, without punctuation, with single spaces. */
  text: string;
  /** Its tokens, for finding one-word terms on word boundaries. */
  tokens: Set<string>;
}

/** “C++17” and “C#10”: after a one-letter name a number is a version of it. */
const VERSIONED_NAME = /(?<![\p{L}\p{N}])\p{L}(?:\+\+|#)(?=\p{N})/gu;

/**
 * `+` and `#` belong to a word only when they end a name: “C++”, “C#”. Anywhere
 * else (“#remote”, “500+”, “salary+bonus”) they are punctuation.
 */
const LOOSE_SIGNS = /(?<![\p{L}+#])[+#]+|[+#]+(?=[\p{L}\p{N}])/gu;

/** Anything else that is not a letter or a digit separates words. */
const SEPARATORS = /[^\p{L}\p{N}+#]+/gu;

export function normalize(input: string): Normalized {
  const text = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(VERSIONED_NAME, '$& ')
    .replace(LOOSE_SIGNS, ' ')
    .replace(SEPARATORS, ' ')
    .trim()
    .replace(/\s+/g, ' ');

  return { text, tokens: new Set(text ? text.split(' ') : []) };
}

/** The normalised form of a term; an empty string means the term is meaningless. */
export function normalizeTerm(term: string): string {
  return normalize(term).text;
}

/**
 * Whether the term occurs in the normalised text.
 * A single word is looked up among the tokens, a phrase on word boundaries.
 */
export function hasTerm(haystack: Normalized, normalizedTerm: string): boolean {
  if (!normalizedTerm) return false;
  if (!normalizedTerm.includes(' ')) return haystack.tokens.has(normalizedTerm);
  return ` ${haystack.text} `.includes(` ${normalizedTerm} `);
}
