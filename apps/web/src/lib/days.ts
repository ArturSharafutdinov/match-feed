import { getLocale, type Locale } from '../i18n/locale';

const text: Record<Locale, { today: string; yesterday: string; format: Intl.DateTimeFormat }> = {
  en: {
    today: 'Today',
    yesterday: 'Yesterday',
    format: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }),
  },
  ru: {
    today: 'Сегодня',
    yesterday: 'Вчера',
    format: new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }),
  },
};

/** A day heading: “Today, 5 October”, “Yesterday, 4 October” or just “3 October”. */
function dayLabel(unixSeconds: number, now: Date = new Date()): string {
  const { today, yesterday, format } = text[getLocale()];
  const date = new Date(unixSeconds * 1000);
  const day = format.format(date);
  const previous = new Date(now);
  previous.setDate(now.getDate() - 1);

  if (date.toDateString() === now.toDateString()) return `${today}, ${day}`;
  if (date.toDateString() === previous.toDateString()) return `${yesterday}, ${day}`;
  return day;
}

/**
 * The bounds of a filter by dates, in Unix seconds. The values come from date
 * inputs, and a day is the reader’s own, as in the headings of the feed.
 */
export function dateRange(from: string, to: string): { from?: number; to?: number } {
  // A date with a time and no zone is local; a bare date would be read as UTC.
  const at = (value: string) => Math.floor(new Date(value).getTime() / 1000);
  return {
    from: from ? at(`${from}T00:00:00`) : undefined,
    to: to ? at(`${to}T23:59:59`) : undefined,
  };
}

/** Splits an already sorted list into consecutive runs by day. */
export function groupByDay<T>(
  items: T[],
  timeOf: (item: T) => number,
): { label: string; items: T[] }[] {
  const groups: { label: string; items: T[] }[] = [];
  for (const item of items) {
    const label = dayLabel(timeOf(item));
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}
