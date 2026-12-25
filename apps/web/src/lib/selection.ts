/** The server rejects longer terms (`routes/keywords.ts`). */
export const MAX_TERM_LENGTH = 100;

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** The signs that end a name, as in “C++” and “C#”; see `words.ts`. */
const NAME_SIGNS = /^[+#]+/;

const isWordChar = (char: string | undefined): boolean =>
  char !== undefined && WORD_CHAR.test(char);

/** How many of the signs after `end` belong to the name that stops there. */
function signsOfName(text: string, end: number): number {
  const signs = NAME_SIGNS.exec(text.slice(end))?.[0];
  if (!signs || !/\p{L}/u.test(text[end - 1] ?? '')) return 0;

  const next = text[end + signs.length];
  if (!isWordChar(next)) return signs.length;
  // Followed by a number, the signs stay with a one-letter name: “C++17”.
  const version = /\p{N}/u.test(next ?? '') && !isWordChar(text[end - 2]);
  return version && (signs === '++' || signs === '#') ? signs.length : 0;
}

/**
 * The word or phrase in the selection `[start, end)` of the text.
 *
 * The server matches whole words (by word boundaries, no stemming), so a selected
 * fragment such as “playst” out of “playstation” would match nothing. The edges are
 * stretched to word boundaries, and surrounding punctuation and spaces are dropped.
 * An empty string means the selection has no words.
 */
export function snapToWords(text: string, start: number, end: number): string {
  let from = Math.max(0, Math.min(start, end));
  let to = Math.min(text.length, Math.max(start, end));

  while (from > 0 && isWordChar(text[from]) && isWordChar(text[from - 1])) from -= 1;
  while (to < text.length && isWordChar(text[to - 1]) && isWordChar(text[to])) to += 1;

  while (from < to && !isWordChar(text[from])) from += 1;
  while (to > from && !isWordChar(text[to - 1])) to -= 1;

  if (to > from) to += signsOfName(text, to);

  return text.slice(from, to).replace(/\s+/g, ' ');
}
