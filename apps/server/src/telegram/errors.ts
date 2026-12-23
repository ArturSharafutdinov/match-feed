/**
 * What is kept and shown when a call to Telegram fails.
 *
 * Our own errors carry a code that can be rendered in any language. Anything
 * thrown by the Telegram library can carry request internals, so it is replaced
 * with a short explanation and kept in the server log only.
 */
import { encodeError, renderError, type ErrorCode } from '../i18n/errors.js';

/** An error that is safe to show and to store. */
export class UserError extends Error {
  readonly stored: string;

  constructor(code: ErrorCode, arg: string | number = '') {
    const stored = encodeError(code, String(arg));
    super(renderError(stored, 'en'));
    this.stored = stored;
  }
}

const RPC_CODES: Record<string, ErrorCode> = {
  USERNAME_NOT_OCCUPIED: 'username_not_found',
  USERNAME_INVALID: 'username_not_found',
  CHANNEL_PRIVATE: 'channel_private',
  CHANNEL_INVALID: 'channel_invalid',
};

/** The encoded form of any failure; see `i18n/errors.ts`. */
export function storedError(error: unknown): string {
  if (error instanceof UserError) return error.stored;

  // RPC errors carry a code such as CHANNEL_PRIVATE, which names nothing of ours.
  const rpc = (error as { errorMessage?: unknown }).errorMessage;
  if (typeof rpc === 'string' && /^[A-Z0-9_]+$/.test(rpc)) {
    const known = RPC_CODES[rpc];
    return known ? encodeError(known) : encodeError('rpc_error', rpc);
  }

  const raw = error instanceof Error ? error.message : String(error);
  if (/^No user has .* as username|^Cannot find any entity/.test(raw)) {
    return encodeError('username_not_found');
  }

  console.error('[telegram]', error);
  return encodeError('telegram_unavailable');
}
