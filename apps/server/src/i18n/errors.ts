/**
 * Errors that are kept in the database or shown to users.
 *
 * The database stores a code and its argument rather than a sentence, so the same
 * record reads in the language of whoever looks at it.
 */
import type { Locale } from './locale.js';

const en = {
  empty_link: () => 'The link is empty',
  invite_link: () =>
    'This is an invite link to a private chat. Such sources cannot be read: ' +
    'you need a public group or channel with an address like t.me/name',
  not_telegram_link: (input: string) => `Not a Telegram link: ${input}`,
  no_channel_name: (input: string) => `The link has no channel name: ${input}`,
  private_channel_link: () =>
    'This is a link to a private channel (t.me/c/...). Such sources cannot be read.',
  bad_address: (input: string) =>
    `“${input}” does not look like a public Telegram address. Expected t.me/name or @name`,
  is_user: () => 'This is a user, not a group or channel',
  basic_group: () =>
    'This is a basic group without a public address. Only public groups and channels are supported.',
  unknown_source_kind: () => 'Unknown source type',
  no_access_hash: () => 'Telegram did not return an access hash for this source',
  source_not_resolved: (id: string) => `Source ${id} is not resolved yet`,
  no_session: () =>
    'There is no Telegram session. Run `pnpm tg:login` in the project root: you will need ' +
    'the phone number, the code from Telegram and the two-step verification password.',
  session_invalid: () => 'The Telegram session is invalid or revoked. Run `pnpm tg:login` again.',
  flood_wait: (minutes: string) => `Telegram asks to wait ${minutes} min`,
  resolve_flood_wait: (minutes: string) =>
    `Telegram asks to wait ${minutes} min. Press “Retry” later.`,
  history_closed: () =>
    'History is not readable without joining. Join the group from the reader account ' +
    'and press “Retry”.',
  username_not_found: () => 'There is no such address on Telegram.',
  channel_private: () => 'The group or channel is closed to the reader account.',
  channel_invalid: () => 'Telegram cannot find this channel. Press “Retry”.',
  rpc_error: (code: string) => `Telegram rejected the request (${code}).`,
  telegram_unavailable: () => 'Could not get a response from Telegram. Try again later.',
};

export type ErrorCode = keyof typeof en;

const ru: Record<ErrorCode, (arg: string) => string> = {
  empty_link: () => 'Пустая ссылка',
  invite_link: () =>
    'Это ссылка-приглашение в приватный чат. Такие источники читать нельзя — ' +
    'нужна публичная группа или канал с адресом вида t.me/name',
  not_telegram_link: (input) => `Не похоже на ссылку Telegram: ${input}`,
  no_channel_name: (input) => `В ссылке нет имени канала: ${input}`,
  private_channel_link: () =>
    'Это ссылка на приватный канал (t.me/c/...). Читать такие источники нельзя.',
  bad_address: (input) =>
    `«${input}» не похоже на публичный адрес Telegram. Ожидается t.me/name или @name`,
  is_user: () => 'Это пользователь, а не группа или канал',
  basic_group: () =>
    'Это обычная группа без публичного адреса. Поддерживаются только публичные группы и каналы.',
  unknown_source_kind: () => 'Неизвестный тип источника',
  no_access_hash: () => 'Telegram не выдал access_hash для источника',
  source_not_resolved: (id) => `Источник ${id} не резолвлен`,
  no_session: () =>
    'Нет сессии Telegram. Выполните `pnpm tg:login` в корне проекта — понадобится номер ' +
    'телефона, код из Telegram и пароль двухфакторной аутентификации.',
  session_invalid: () =>
    'Сессия Telegram недействительна или отозвана. Выполните `pnpm tg:login` заново.',
  flood_wait: (minutes) => `Telegram просит подождать ${minutes} мин`,
  resolve_flood_wait: (minutes) =>
    `Telegram просит подождать ${minutes} мин. Нажмите «Повторить» позже.`,
  history_closed: () =>
    'История недоступна без вступления в группу. Вступите в неё с аккаунта парсера ' +
    'и нажмите «Повторить».',
  username_not_found: () => 'Такого адреса в Telegram нет.',
  channel_private: () => 'Группа или канал закрыты для аккаунта парсера.',
  channel_invalid: () => 'Telegram не находит этот канал. Нажмите «Повторить».',
  rpc_error: (code) => `Telegram отклонил запрос (${code}).`,
  telegram_unavailable: () => 'Не удалось получить ответ от Telegram. Попробуйте позже.',
};

const dictionaries: Record<Locale, Record<ErrorCode, (arg: string) => string>> = { en, ru };

/** The form in which an error is written to the database. */
export const encodeError = (code: ErrorCode, arg = ''): string => JSON.stringify([code, arg]);

/**
 * Turns a stored error into a sentence. A value that is not an encoded error,
 * such as text written by an earlier version, is returned as it is.
 */
export function renderError(stored: string, locale: Locale): string {
  if (!stored.startsWith('["')) return stored;
  try {
    const [code, arg] = JSON.parse(stored) as [string, string?];
    const message = Object.hasOwn(en, code) ? dictionaries[locale][code as ErrorCode] : null;
    return message ? message(arg ?? '') : stored;
  } catch {
    return stored;
  }
}
