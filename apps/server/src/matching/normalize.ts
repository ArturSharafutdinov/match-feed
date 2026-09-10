/**
 * Нормализация текста для сопоставления с ключевыми словами.
 *
 * Приводим сообщение и термины к одному виду, чтобы «PlayStation 5», «playstation-5»
 * и «ПлейСтейшён 5» вели себя предсказуемо. Морфологию намеренно не трогаем:
 * стемминг русского даёт слишком много ложных срабатываний, а пользователь всегда
 * может добавить нужную словоформу отдельным ключевым словом.
 */

export interface Normalized {
  /** Текст в нижнем регистре, без пунктуации, с одиночными пробелами. */
  text: string;
  /** Токены этого текста — для поиска однословных терминов по границе слова. */
  tokens: Set<string>;
}

/** Всё, что не буква и не цифра, считаем разделителем слов. */
const SEPARATORS = /[^\p{L}\p{N}]+/gu;

export function normalize(input: string): Normalized {
  const text = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(SEPARATORS, ' ')
    .trim()
    .replace(/\s+/g, ' ');

  return { text, tokens: new Set(text ? text.split(' ') : []) };
}

/** Нормализованная форма термина; пустая строка означает «термин бессмысленный». */
export function normalizeTerm(term: string): string {
  return normalize(term).text;
}

/**
 * Есть ли термин в нормализованном тексте.
 * Однословный термин ищем по токенам, многословный — как фразу с границами слов.
 */
export function hasTerm(haystack: Normalized, normalizedTerm: string): boolean {
  if (!normalizedTerm) return false;
  if (!normalizedTerm.includes(' ')) return haystack.tokens.has(normalizedTerm);
  return ` ${haystack.text} `.includes(` ${normalizedTerm} `);
}
