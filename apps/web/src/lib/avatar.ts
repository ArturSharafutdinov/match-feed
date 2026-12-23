/** Число тонов в палитре аватаров (см. `.ui-avatar--tone-N` в avatar.css). */
const AVATAR_TONES = 7;

/** Слова, которые не несут смысла для инициалов. */
const SKIP = new Set([
  'и',
  'в',
  'на',
  'с',
  'по',
  'для',
  'б/у',
  'без',
  'про',
  'из',
  'от',
  'за',
  'к',
  'о',
]);

const letters = (word: string): string => word.replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Две буквы для круга: первые буквы первых двух значимых слов
 * («Барахолка Центр» → БЦ). Для одного слова — первые две буквы,
 * а для «MacBook» с внутренней заглавной — M и B.
 */
export function monogram(name: string): string {
  const words = name
    .split(/\s+/)
    .filter((word) => !SKIP.has(word.toLowerCase()))
    .map(letters)
    .filter((word) => word.length >= 2);

  const [first, second] = words;
  if (!first) return '?';

  let result: string;
  if (second) {
    result = first.charAt(0) + second.charAt(0);
  } else {
    const inner = first.slice(1).match(/\p{Lu}/u);
    result = first.charAt(0) + (inner ? inner[0] : first.charAt(1));
  }
  return result.toLocaleUpperCase('ru');
}

/** Номер тона по названию: одно и то же название всегда получает один и тот же цвет. */
export function toneFor(name: string): number {
  let hash = 5381;
  for (const char of name) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return hash % AVATAR_TONES;
}
