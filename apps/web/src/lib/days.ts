const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });

/** Заголовок дня: «Сегодня, 5 октября», «Вчера, 4 октября» или просто «3 октября». */
export function dayLabel(unixSeconds: number, now: Date = new Date()): string {
  const date = new Date(unixSeconds * 1000);
  const text = dayMonth.format(date);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  if (date.toDateString() === now.toDateString()) return `Сегодня, ${text}`;
  if (date.toDateString() === yesterday.toDateString()) return `Вчера, ${text}`;
  return text;
}

/** Разбивает уже отсортированный список на подряд идущие группы по дням. */
export function groupByDay<T>(items: T[], timeOf: (item: T) => number): { label: string; items: T[] }[] {
  const groups: { label: string; items: T[] }[] = [];
  for (const item of items) {
    const label = dayLabel(timeOf(item));
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}
