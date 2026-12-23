import { pluralEn, pluralRu } from '../../i18n/plural';

const dateFormat = (tag: string) => new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'long' });

const EN_DATE = dateFormat('en-GB');
const RU_DATE = dateFormat('ru-RU');

/** Russian takes the genitive after «из» and «у»: «из 1 источника», «из 3 источников». */
const sourcesOfRu = (count: number): string =>
  pluralRu(count, ['источника', 'источников', 'источников']);

const en = {
  heading: 'Other services',
  hint: 'A service with a token collects the found posts itself and works with them on its own side, for example to analyse job listings. It can read the subscription but not change it.',
  depthLabel: 'Load history',
  depthHint:
    'For sources that haven’t loaded history yet: when a service is connected, they give it posts from this period, and after that only new ones. This history isn’t marked as new in the feed or in Telegram.',
  noDepth: 'Don’t load',
  depthDays: (days: number) => `Last ${days} ${pluralEn(days, 'day', 'days')}`,
  loadingHistory: (done: number, total: number) =>
    `Loading history: ${done} of ${total} ${pluralEn(total, 'source', 'sources')} done.`,
  historyFailed: (failed: number) =>
    `Couldn’t load history for ${failed} ${pluralEn(failed, 'source', 'sources')}.`,
  historyLoaded: 'History loaded.',
  retry: 'Try again',
  loading: 'Loading services…',
  loadFailed: 'Couldn’t load the services.',
  noResponse: 'The server didn’t respond. Check your connection and try again.',
  none: 'No services yet.',
  revokeFor: (name: string) => `Revoke token: ${name}`,
  revoke: 'Revoke',
  forgetFor: (name: string) => `Remove from list: ${name}`,
  forget: 'Remove',
  goSilent: 'Turn on “Silent”',
  notSilentNote:
    'The subscription sends notifications to Telegram. A service doesn’t need them: in “Silent” mode posts pile up in the feed, the service collects them and you get nothing.',
  tokenFor: (name: string) => `Token for “${name}”`,
  copied: 'Copied ✓',
  copy: 'Copy',
  done: 'Done',
  selected: 'The token is selected, copy it with your keyboard shortcut. ',
  tokenHint:
    'The token is shown only once. If you lose it, revoke it and create a new one. The service passes the token in the Authorization: Bearer header and sends requests to /api/export/v1/.',
  addForm: 'Add a service',
  nameLabel: 'Service name',
  namePlaceholder: 'For example, job listing analysis',
  create: 'Create token',
  revokeTitle: 'Revoke the token?',
  revokeBody: (name: string) =>
    `The “${name}” service will stop receiving posts: the token stops working immediately. What it has already collected stays with it. Access can’t be restored, a new token is needed.`,
  revokedOn: (date: Date) => `Revoked ${EN_DATE.format(date)}`,
  /** `seen` is a relative time, or null if the service has never connected. */
  status: (lag: number, seen: string | null, stale: boolean) => {
    const waiting =
      lag === 0 ? 'Everything collected' : `${lag} ${pluralEn(lag, 'post', 'posts')} waiting`;
    const visit = seen === null ? 'never connected' : `last seen ${seen}`;
    const note = stale ? '. Not seen for over a month, so the archive no longer waits for it' : '';
    return `${waiting}, ${visit}${note}`;
  },
};

const ru: typeof en = {
  heading: 'Другие сервисы',
  hint: 'Сервис с токеном сам забирает найденные посты и работает с ними у себя, например разбирает вакансии. Читать подписку он может, менять — нет.',
  depthLabel: 'Подтянуть историю',
  depthHint:
    'Для источников, которые ещё не подтягивались: при подключении сервиса они отдадут посты за этот срок, дальше придёт только новое. В ленте и в Telegram эта история не отмечается как новая.',
  noDepth: 'Не подтягивать',
  depthDays: (days) => `За ${days} ${pluralRu(days, ['день', 'дня', 'дней'])}`,
  loadingHistory: (done, total) =>
    `Подтягиваю историю: готово ${done} из ${total} ${sourcesOfRu(total)}.`,
  historyFailed: (failed) => `Не удалось подтянуть историю у ${failed} ${sourcesOfRu(failed)}.`,
  historyLoaded: 'История подтянута.',
  retry: 'Повторить',
  loading: 'Загружаю сервисы…',
  loadFailed: 'Не удалось загрузить сервисы.',
  noResponse: 'Сервер не ответил. Проверьте соединение и повторите попытку.',
  none: 'Сервисов пока нет.',
  revokeFor: (name) => `Отозвать токен: ${name}`,
  revoke: 'Отозвать',
  forgetFor: (name) => `Удалить из списка: ${name}`,
  forget: 'Удалить',
  goSilent: 'Включить «Тихо»',
  notSilentNote:
    'Подписка присылает уведомления в Telegram. Сервису они не нужны: в режиме «Тихо» посты копятся в ленте и сервис их забирает, а вам ничего не приходит.',
  tokenFor: (name) => `Токен для «${name}»`,
  copied: 'Скопировано ✓',
  copy: 'Скопировать',
  done: 'Готово',
  selected: 'Токен выделен, скопируйте его сочетанием клавиш. ',
  tokenHint:
    'Токен показывается один раз. Если потеряете, отзовите его и создайте новый. Сервис передаёт токен в заголовке Authorization: Bearer, а запросы шлёт на /api/export/v1/.',
  addForm: 'Добавить сервис',
  nameLabel: 'Название сервиса',
  namePlaceholder: 'Например, разбор вакансий',
  create: 'Создать токен',
  revokeTitle: 'Отозвать токен?',
  revokeBody: (name) =>
    `Сервис «${name}» перестанет получать посты: токен сразу перестанет работать. Что он уже забрал, останется у него. Вернуть доступ нельзя, понадобится новый токен.`,
  revokedOn: (date) => `Отозван ${RU_DATE.format(date)}`,
  status: (lag, seen, stale) => {
    const waiting =
      lag === 0 ? 'Всё забрано' : `Ждёт ${lag} ${pluralRu(lag, ['пост', 'поста', 'постов'])}`;
    const visit = seen === null ? 'ещё не заходил' : `заходил ${seen}`;
    const note = stale ? '. Не заходит больше месяца, поэтому архив его не ждёт' : '';
    return `${waiting}, ${visit}${note}`;
  },
};

export const consumersText = { en, ru };
