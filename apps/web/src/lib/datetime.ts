const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });

/** «18:32» для сегодняшних сообщений и «5 окт, 18:32» для остальных. */
export function formatMessageTime(unixSeconds: number, now: Date = new Date()): string {
  const date = new Date(unixSeconds * 1000);
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return time.format(date);
  return `${dayMonth.format(date).replace('.', '')}, ${time.format(date)}`;
}

/** Метка времени в формате ISO для атрибута datetime. */
export function toIso(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString();
}
