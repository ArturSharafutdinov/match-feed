/**
 * The login request in the bot: its text, buttons and parsing of button presses.
 * Rendering only, without Telegram or the database.
 */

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

export function loginConfirmMessage(code: string): LoginConfirmMessage {
  return {
    text: [
      `Вход в Match Feed с кодом ${code}.`,
      '',
      '⚠️ Подтверждайте, только если вы сами открыли страницу входа и видите на ней этот код. ' +
        'Если код вам прислали или попросили отправить — нажмите «Это не я»: иначе этот ' +
        'человек войдёт в ваш аккаунт.',
    ].join('\n'),
    confirm: { text: '✓ Подтвердить вход', data: `login:yes:${code}` },
    reject: { text: '✕ Это не я', data: `login:no:${code}` },
  };
}
