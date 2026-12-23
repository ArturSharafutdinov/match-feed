/** Сервер не принимает слова длиннее (`routes/keywords.ts`). */
export const MAX_TERM_LENGTH = 100;

const WORD_CHAR = /[\p{L}\p{N}]/u;

const isWordChar = (char: string | undefined): boolean =>
  char !== undefined && WORD_CHAR.test(char);

/**
 * Слово или фраза из выделения `[start, end)` в тексте.
 *
 * Сервер ищет слово целиком (по границам слов, без морфологии), поэтому выделенный обрывок
 * вроде «купл» из «куплю» ничего бы не нашёл. Края выделения растягиваются до границ слов,
 * а знаки препинания и пробелы по краям отбрасываются. Пустая строка — слов в выделении нет.
 */
export function snapToWords(text: string, start: number, end: number): string {
  let from = Math.max(0, Math.min(start, end));
  let to = Math.min(text.length, Math.max(start, end));

  while (from > 0 && isWordChar(text[from]) && isWordChar(text[from - 1])) from -= 1;
  while (to < text.length && isWordChar(text[to - 1]) && isWordChar(text[to])) to += 1;

  while (from < to && !isWordChar(text[from])) from += 1;
  while (to > from && !isWordChar(text[to - 1])) to -= 1;

  return text.slice(from, to).replace(/\s+/g, ' ');
}
