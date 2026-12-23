import { pluralEn, pluralRu } from './i18n/plural';

const en = {
  loading: 'Loading subscription…',
  loadFailed: 'Couldn’t load the subscription.',
  noResponse: 'The server didn’t respond. Check your connection and try again.',
  managedBy: (owner: string | null) => `Managed by ${owner ?? 'another member'}, read-only`,
  sharedWith: (count: number) => `Shared with ${count} ${pluralEn(count, 'person', 'people')}`,
  noSources: 'No sources yet',
  sources: (count: number) => `${count} ${pluralEn(count, 'source', 'sources')}`,
  attachedSets: (count: number) => `${count} ${pluralEn(count, 'source set', 'source sets')}`,
  /** Stands in for the owner’s name when the account has none. */
  owner: 'the owner',
  tabsLabel: 'Subscription sections',
  matches: 'Matches',
  sourcesTab: 'Sources',
  keywords: 'Keywords',
  settings: 'Settings',
  pausedNote:
    'The subscription is paused, so its sources aren’t checked. Turn it on with the switch at the top of the page.',
  pausedByOwnerNote:
    'The owner paused the subscription, so there are no new matches for now. Everything found earlier is still in the feed.',
  mutedNote:
    'You muted this subscription: new matches don’t pile up and you get no notifications. Turn it on with the switch at the top of the page.',
};

const ru: typeof en = {
  loading: 'Загружаю подписку…',
  loadFailed: 'Не удалось загрузить подписку.',
  noResponse: 'Сервер не ответил. Проверьте соединение и повторите попытку.',
  managedBy: (owner) => `Ведёт ${owner ?? 'другой участник'}, только чтение`,
  // Genitive after «у»: «у 1 человека», «у 2 человек».
  sharedWith: (count) => `Доступ у ${count} ${pluralRu(count, ['человека', 'человек', 'человек'])}`,
  noSources: 'Источников пока нет',
  sources: (count) => `${count} ${pluralRu(count, ['источник', 'источника', 'источников'])}`,
  attachedSets: (count) =>
    `${count} ${pluralRu(count, ['подключённый набор', 'подключённых набора', 'подключённых наборов'])}`,
  owner: 'владелец',
  tabsLabel: 'Разделы подписки',
  matches: 'Совпадения',
  sourcesTab: 'Источники',
  keywords: 'Ключевые слова',
  settings: 'Настройки',
  pausedNote:
    'Подписка на паузе — источники не опрашиваются. Включить её можно переключателем в шапке страницы.',
  pausedByOwnerNote:
    'Владелец приостановил подписку, поэтому новых совпадений пока нет. Всё найденное раньше осталось в ленте.',
  mutedNote:
    'Подписка заглушена для вас: новое не копится и уведомления не приходят. Включить её можно переключателем в шапке страницы.',
};

export const subscriptionPageText = { en, ru };
