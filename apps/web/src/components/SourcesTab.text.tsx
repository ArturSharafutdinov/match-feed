const en = {
  managedBy: (owner: string) => `Sources are managed by ${owner}. They’re read-only here.`,
  formLabel: 'Add a source',
  inputLabel: 'Link to a group or channel',
  placeholder: 'https://t.me/group_name or @name',
  checking: 'Checking…',
  add: 'Add',
  publicOnly: 'Public groups and channels only. Private chats and invite links can’t be read.',
  noKeywordsTitle: 'The subscription has no keywords yet.',
  setKeywordsFirst: 'Set keywords first',
  addAnyway: 'Add anyway',
  cancel: 'Cancel',
  catchesEverything: (what: string) => (
    <>
      Empty “any of” and “required” lists mean “take everything”: as soon as you add it, the last 50
      messages from <mark>{what}</mark> land in the feed, followed by every new one.
    </>
  ),
  intended: 'If you meant to follow the whole source, that’s expected: go ahead.',
  sources: 'Sources',
  loading: 'Loading sources…',
  loadFailed: 'Couldn’t load the sources.',
  noResponse: 'The server didn’t respond. Check your connection and try again.',
  emptyTitle: 'No sources yet',
  emptyReadOnly: 'The owner hasn’t added anything yet.',
  empty: 'Paste a link to a public channel or group in the field above, or attach a source set.',
};

const ru: typeof en = {
  managedBy: (owner) => `Источники ведёт ${owner}. Здесь они только для чтения.`,
  formLabel: 'Добавить источник',
  inputLabel: 'Ссылка на группу или канал',
  placeholder: 'https://t.me/имя_группы или @имя',
  checking: 'Проверяю…',
  add: 'Добавить',
  publicOnly:
    'Только публичные группы и каналы. Приватные чаты и ссылки-приглашения читать нельзя.',
  noKeywordsTitle: 'У подписки пока нет ключевых слов.',
  setKeywordsFirst: 'Сначала задать слова',
  addAnyway: 'Всё равно добавить',
  cancel: 'Отмена',
  catchesEverything: (what) => (
    <>
      Пустые списки «любое из» и «обязательные» означают «забирать всё»: сразу после добавления в
      ленту попадут последние 50 сообщений <mark>{what}</mark>, а дальше будут падать все новые
      подряд.
    </>
  ),
  intended: 'Если вы собирались следить за источником целиком — так и задумано, продолжайте.',
  sources: 'Источники',
  loading: 'Загружаю источники…',
  loadFailed: 'Не удалось загрузить источники.',
  noResponse: 'Сервер не ответил. Проверьте соединение и повторите попытку.',
  emptyTitle: 'Источников пока нет',
  emptyReadOnly: 'Владелец пока ничего не добавил.',
  empty:
    'Вставьте ссылку на публичный канал или группу в поле выше либо подключите набор источников.',
};

export const sourcesTabText = { en, ru };
