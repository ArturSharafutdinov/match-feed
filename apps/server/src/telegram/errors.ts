/**
 * What the user is told when a call to Telegram fails.
 *
 * Messages of our own errors are written for people and pass through. Anything
 * thrown by the Telegram library can carry request internals, so it is replaced
 * with a short explanation and kept in the server log only.
 */

/** An error whose message is safe to show and to store. */
export class UserError extends Error {}

const RPC_MESSAGES: Record<string, string> = {
  USERNAME_NOT_OCCUPIED: 'Такого адреса в Telegram нет.',
  USERNAME_INVALID: 'Такого адреса в Telegram нет.',
  CHANNEL_PRIVATE: 'Группа или канал закрыты для аккаунта парсера.',
  CHANNEL_INVALID: 'Telegram не находит этот канал. Нажмите «Повторить».',
};

export function userMessage(error: unknown): string {
  if (error instanceof UserError) return error.message;

  // RPC errors carry a code such as CHANNEL_PRIVATE, which names nothing of ours.
  const code = (error as { errorMessage?: unknown }).errorMessage;
  if (typeof code === 'string' && /^[A-Z0-9_]+$/.test(code)) {
    return RPC_MESSAGES[code] ?? `Telegram отклонил запрос (${code}).`;
  }

  const raw = error instanceof Error ? error.message : String(error);
  if (/^No user has .* as username|^Cannot find any entity/.test(raw)) {
    return RPC_MESSAGES.USERNAME_NOT_OCCUPIED as string;
  }

  console.error('[telegram]', error);
  return 'Не удалось получить ответ от Telegram. Попробуйте позже.';
}
