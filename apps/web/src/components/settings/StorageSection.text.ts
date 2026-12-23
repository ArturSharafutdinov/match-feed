import { pluralEn, pluralRu } from '../../i18n/plural';

const en = {
  heading: 'Checking and storage',
  pollLabel: 'Check interval (seconds)',
  pollHint:
    'At least 60 seconds. Sources are checked one after another, so very frequent checks of a dozen sources will still be limited by the queue of requests to Telegram.',
  dedupLabel: 'Merge duplicates within (hours)',
  dedupHint: 'The same post from several sources gives one entry. 0 turns merging off.',
  retentionLabel: 'Keep read matches (days)',
  retentionHint: 'Unread matches are never deleted. 0 keeps everything.',
  readOnlyLead: 'The owner sets the subscription’s shared options, so they’re read-only here.',
  pollFact: (interval: string) => `Sources are checked every ${interval}.`,
  noDedupFact: 'Identical posts from different sources aren’t merged.',
  dedupFact: (hours: number) =>
    `The same post from several sources within ${hours} h gives one entry.`,
  keepForeverFact: 'Read matches are kept indefinitely.',
  retentionFact: (days: number) =>
    `Read matches are kept for ${days} ${pluralEn(days, 'day', 'days')}; unread ones are never deleted.`,
  minutes: (count: number) => `${count} min`,
  seconds: (count: number) => `${count} s`,
};

const ru: typeof en = {
  heading: 'Опрос и хранение',
  pollLabel: 'Интервал опроса, секунд',
  pollHint:
    'Минимум 60 секунд. Опрос идёт последовательно, поэтому очень частая проверка десятка источников всё равно упрётся в очередь запросов к Telegram.',
  dedupLabel: 'Схлопывать дубли в пределах, часов',
  dedupHint: 'Один и тот же пост из нескольких источников даёт одну запись. 0 — не схлопывать.',
  retentionLabel: 'Хранить прочитанное, дней',
  retentionHint: 'Непрочитанное не удаляется никогда. 0 — хранить всё.',
  readOnlyLead: 'Общие параметры подписки задаёт владелец, поэтому здесь они только для чтения.',
  pollFact: (interval) => `Источники опрашиваются раз в ${interval}.`,
  noDedupFact: 'Одинаковые посты из разных источников не схлопываются.',
  dedupFact: (hours) =>
    `Один и тот же пост из нескольких источников в пределах ${hours} ч даёт одну запись.`,
  keepForeverFact: 'Прочитанное хранится без срока.',
  retentionFact: (days) =>
    `Прочитанное хранится ${days} ${pluralRu(days, ['день', 'дня', 'дней'])}, непрочитанное не удаляется.`,
  minutes: (count) => `${count} мин`,
  seconds: (count) => `${count} с`,
};

export const storageText = { en, ru };
