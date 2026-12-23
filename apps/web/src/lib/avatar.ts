/** Number of tones in the avatar palette (see `.ui-avatar--tone-N` in avatar.css). */
const AVATAR_TONES = 7;

/** Russian prepositions and the like, which make meaningless initials. */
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
 * Two letters for the circle: the initials of the first two meaningful words
 * (“Flea Market” → FM). A single word gives its first two letters, or, with an
 * inner capital, the two capitals (“MacBook” → MB).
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

/** Tone number for a name: the same name always gets the same color. */
export function toneFor(name: string): number {
  let hash = 5381;
  for (const char of name) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return hash % AVATAR_TONES;
}
