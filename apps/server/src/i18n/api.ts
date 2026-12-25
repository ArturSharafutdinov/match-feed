/**
 * Error messages of the web API.
 *
 * Code that refuses a request throws an `ApiError`, and the error handler in
 * app.ts words it in the language of that request. So neither routes nor helpers
 * need to know the language, and errors raised outside a handler work the same.
 */
import type { Locale } from './locale.js';

const en = {
  signInRequired: 'Sign in required',
  forbidden: 'You don’t have permission to do this',
  invalidData: 'Invalid data',
  internalError: 'Internal server error',
  notFound: 'Not found',
  demoReadOnly: 'This is a demo: changes are switched off',
  tooManyRequests: (seconds: number) => `Too many requests. Try again in ${seconds} s`,
  tooManyPendingLogins: 'Too many unfinished sign-ins. Try again in a few minutes',

  subscriptionNotFound: 'Subscription not found',
  readOnly:
    'This subscription belongs to someone else. You can read it and set your own ' +
    'notifications, but only the owner can change sources, keywords and shared settings',
  ownSubscription: 'This is your subscription, you don’t need to add yourself',
  userNotFound: 'User not found',

  sourceNotFound: 'Source not found',
  sourceInputRequired: 'Enter a link or choose an existing source',
  sourceNotCreated: 'Could not create the source',
  sourceNotReady: 'The source is not ready yet',
  sourceNotLinked: 'The source is not added to this subscription',
  sourceSetNotFound: 'Source set not found',

  keywordPunctuationOnly: 'A keyword can’t consist of punctuation only',
  keywordExists: 'This keyword already exists',
  tooManyKeywords: (limit: number) => `You can add up to ${limit} keywords at a time`,

  matchNotFound: 'Match not found',
  consumerNotFound: 'Service not found',
};

const ru: typeof en = {
  signInRequired: 'Требуется вход',
  forbidden: 'Недостаточно прав',
  invalidData: 'Некорректные данные',
  internalError: 'Внутренняя ошибка сервера',
  notFound: 'Не найдено',
  demoReadOnly: 'Это демо: изменения отключены',
  tooManyRequests: (seconds) => `Слишком много запросов, повторите через ${seconds} с`,
  tooManyPendingLogins: 'Слишком много незавершённых входов, попробуйте через несколько минут',

  subscriptionNotFound: 'Подписка не найдена',
  readOnly:
    'Эта подписка чужая: вы можете читать её и настраивать свои уведомления, ' +
    'но менять источники, слова и общие настройки может только владелец',
  ownSubscription: 'Это ваша подписка, добавлять себя не нужно',
  userNotFound: 'Пользователь не найден',

  sourceNotFound: 'Источник не найден',
  sourceInputRequired: 'Укажите ссылку или выберите существующий источник',
  sourceNotCreated: 'Не удалось создать источник',
  sourceNotReady: 'Источник ещё не готов',
  sourceNotLinked: 'Источник не привязан к этой подписке',
  sourceSetNotFound: 'Набор не найден',

  keywordPunctuationOnly: 'Ключевое слово состоит только из знаков препинания',
  keywordExists: 'Такое ключевое слово уже есть',
  tooManyKeywords: (limit) => `За один раз можно добавить не больше ${limit} слов`,

  matchNotFound: 'Совпадение не найдено',
  consumerNotFound: 'Потребитель не найден',
};

export const apiText: Record<Locale, typeof en> = { en, ru };

/** Picks the sentence out of a dictionary: `(t) => t.sourceNotFound`. */
export type ApiMessage = (t: typeof en) => string;

/** A refusal of a request, with the HTTP status and a message in any language. */
export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    private readonly pick: ApiMessage,
  ) {
    super(pick(en));
    this.name = 'ApiError';
  }

  render(locale: Locale): string {
    return this.pick(apiText[locale]);
  }
}
