/**
 * The login request in the bot: its text, buttons and parsing of button presses.
 * Rendering only, without Telegram or the database.
 */
import type { Locale } from '../i18n/locale.js';

const en = {
  title: (code: string) => `Sign in to Match Feed with code ${code}.`,
  warning:
    '⚠️ Confirm only if you opened the sign-in page yourself and see this code on it. ' +
    'If someone sent you the code or asked you to send it, press “It’s not me”: otherwise ' +
    'that person will get into your account.',
  confirm: '✓ Confirm sign-in',
  reject: '✕ It’s not me',
};

const ru: typeof en = {
  title: (code) => `Вход в Match Feed с кодом ${code}.`,
  warning:
    '⚠️ Подтверждайте, только если вы сами открыли страницу входа и видите на ней этот код. ' +
    'Если код вам прислали или попросили отправить — нажмите «Это не я»: иначе этот ' +
    'человек войдёт в ваш аккаунт.',
  confirm: '✓ Подтвердить вход',
  reject: '✕ Это не я',
};

const requestText = { en, ru };

export interface LoginConfirmMessage {
  text: string;
  confirm: { text: string; data: string };
  reject: { text: string; data: string };
}

export interface LoginAction {
  code: string;
  confirm: boolean;
}

export function parseLoginAction(data: string): LoginAction | null {
  const match = /^login:(yes|no):(\d{6})$/.exec(data);
  if (!match?.[2]) return null;
  return { code: match[2], confirm: match[1] === 'yes' };
}

export function loginConfirmMessage(code: string, locale: Locale): LoginConfirmMessage {
  const t = requestText[locale];
  return {
    text: [t.title(code), '', t.warning].join('\n'),
    confirm: { text: t.confirm, data: `login:yes:${code}` },
    reject: { text: t.reject, data: `login:no:${code}` },
  };
}
