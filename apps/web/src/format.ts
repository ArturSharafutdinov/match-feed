import { getLocale, type Locale } from './i18n/locale';

const ago: Record<
  Locale,
  { now: string; minutes: string; hours: string; days: string; date: string }
> = {
  en: { now: 'just now', minutes: 'min ago', hours: 'h ago', days: 'd ago', date: 'en-GB' },
  ru: {
    now: 'только что',
    minutes: 'мин назад',
    hours: 'ч назад',
    days: 'дн назад',
    date: 'ru-RU',
  },
};

/** Relative time: in the feed “5 minutes ago” matters more than the exact date. */
export function timeAgo(unixSeconds: number): string {
  const text = ago[getLocale()];
  const diff = Math.floor(Date.now() / 1000) - unixSeconds;
  if (diff < 60) return text.now;
  if (diff < 3600) return `${Math.floor(diff / 60)} ${text.minutes}`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ${text.hours}`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} ${text.days}`;
  return new Date(unixSeconds * 1000).toLocaleDateString(text.date);
}

// The same rules as in `matching/normalize.ts` on the server: `+` and `#` belong
// to a word only when they end a name (“C++”, “C#”).
const LOOSE_SIGNS = /(?<![\p{L}+#])[+#]+|[+#]+(?=[\p{L}\p{N}])/gu;
const SEPARATORS = /[^\p{L}\p{N}+#]+/u;

/**
 * Splits the text into pieces and marks the matched terms by the rules of the
 * matcher: case and “ё” do not count, words match whole, and the words of a
 * phrase may be separated by any punctuation.
 */
export function highlight(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const alternatives = terms.map(patternOf).filter((pattern) => pattern !== null);
  if (alternatives.length === 0) return [{ text, hit: false }];

  // Longest first, so that a phrase wins over a word inside it.
  alternatives.sort((a, b) => b.length - a.length);
  const pattern = new RegExp(
    // Not inside a longer word, and “C” is not the start of “C++”.
    `(?<![\\p{L}\\p{N}])(${alternatives.join('|')})` +
      `(?![\\p{L}\\p{N}])(?!(?<=\\p{L})[+#]+(?![\\p{L}\\p{N}+#]))`,
    'giu',
  );

  // With one capturing group, `split` puts the hits at the odd positions.
  return text
    .split(pattern)
    .map((part, index) => ({ text: part, hit: index % 2 === 1 }))
    .filter((part) => part.text.length > 0);
}

/** A term as a pattern, or null if nothing is left of it. */
function patternOf(term: string): string | null {
  const words = term.toLowerCase().replace(LOOSE_SIGNS, ' ').split(SEPARATORS).filter(Boolean);
  if (words.length === 0) return null;
  return words.map((word) => anyYo(escapeRegExp(word))).join('[^\\p{L}\\p{N}]+');
}

function anyYo(pattern: string): string {
  return pattern.replace(/[её]/g, '[её]');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
