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

/**
 * Splits the text into pieces and marks the matched terms. Matching ignores case:
 * people type listings any way they like.
 */
export function highlight(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const cleaned = terms.map((term) => term.trim()).filter(Boolean);
  if (cleaned.length === 0) return [{ text, hit: false }];

  const lowered = new Set(cleaned.map((term) => term.toLowerCase()));
  const pattern = new RegExp(`(${cleaned.map(escapeRegExp).join('|')})`, 'gi');

  return text
    .split(pattern)
    .filter((part) => part.length > 0)
    .map((part) => ({ text: part, hit: lowered.has(part.toLowerCase()) }));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
