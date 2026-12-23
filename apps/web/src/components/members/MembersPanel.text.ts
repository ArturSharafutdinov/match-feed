const joinedFormat = (tag: string) =>
  new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'long' });

const EN_DATE = joinedFormat('en-GB');
const RU_DATE = joinedFormat('ru-RU');

const en = {
  heading: 'Members',
  hint: 'A member gets the subscription as their own: they read the feed, see sources and keywords, and choose how and when to be notified. They can’t change the subscription.',
  loading: 'Loading members…',
  loadFailed: 'Couldn’t load the members.',
  retry: 'Try again',
  noResponse: 'The server didn’t respond. Check your connection and try again.',
  onlyYou: 'So far only you use this subscription.',
  unnamed: (id: number) => `User ${id}`,
  since: (date: Date) => `since ${EN_DATE.format(date)}`,
  removeAccessFor: (name: string) => `Remove access: ${name}`,
  removeAccess: 'Remove access',
  addForm: 'Add a member',
  pickLabel: 'Who to add',
  pickOption: 'Choose a person…',
  add: 'Add',
  allAdded: 'Everyone who has signed in to the app is already added.',
  noUsers: 'There are no other users yet. You can invite someone on the “Access” page.',
  confirmTitle: 'Remove access?',
  confirmBody: (name: string | null, subscription: string) =>
    `${name ?? 'The member'} will stop getting the “${subscription}” subscription: the feed and notifications disappear. You can restore access by adding them again, but their unread matches start from scratch.`,
};

const ru: typeof en = {
  heading: 'Участники',
  hint: 'Участник получает подписку как свою: читает ленту, видит источники и слова, сам выбирает, как и когда получать уведомления. Менять подписку он не может.',
  loading: 'Загружаю участников…',
  loadFailed: 'Не удалось загрузить участников.',
  retry: 'Повторить',
  noResponse: 'Сервер не ответил. Проверьте соединение и повторите попытку.',
  onlyYou: 'Пока подпиской пользуетесь только вы.',
  unnamed: (id) => `Пользователь ${id}`,
  since: (date) => `с ${RU_DATE.format(date)}`,
  removeAccessFor: (name) => `Убрать доступ: ${name}`,
  removeAccess: 'Убрать доступ',
  addForm: 'Добавить участника',
  pickLabel: 'Кого добавить',
  pickOption: 'Выберите человека…',
  add: 'Добавить',
  allAdded: 'Все, кто вошёл в приложение, уже добавлены.',
  noUsers: 'Других пользователей пока нет. Позвать человека можно на странице «Доступ».',
  confirmTitle: 'Убрать доступ?',
  confirmBody: (name, subscription) =>
    `${name ?? 'Участник'} перестанет получать подписку «${subscription}»: пропадут лента и уведомления. Вернуть доступ можно, добавив человека снова, но непрочитанное для него начнётся с чистого листа.`,
};

export const membersText = { en, ru };
