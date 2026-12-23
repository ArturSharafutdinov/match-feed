import { getLocale, type Locale } from '../i18n/locale';

const formats = (tag: string) => ({
  time: new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit' }),
  dayMonth: new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short' }),
});

const byLocale: Record<Locale, ReturnType<typeof formats>> = {
  en: formats('en-GB'),
  ru: formats('ru-RU'),
};

/** `18:32` for today's messages and `5 Oct, 18:32` for older ones. */
export function formatMessageTime(unixSeconds: number, now: Date = new Date()): string {
  const { time, dayMonth } = byLocale[getLocale()];
  const date = new Date(unixSeconds * 1000);
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return time.format(date);
  return `${dayMonth.format(date).replace('.', '')}, ${time.format(date)}`;
}

/** ISO form for the `datetime` attribute. */
export function toIso(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString();
}
