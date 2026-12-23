import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { getConfig } from '../config.js';
import { UserError } from './errors.js';

let client: TelegramClient | null = null;

export function createClient(session: string): TelegramClient {
  const config = getConfig();
  return new TelegramClient(new StringSession(session), config.TG_API_ID, config.TG_API_HASH, {
    connectionRetries: 5,
    // Delay between automatic retries, so the library does not hammer the API.
    retryDelay: 2000,
    autoReconnect: true,
  });
}

class NoSessionError extends UserError {
  constructor() {
    super('no_session');
    this.name = 'NoSessionError';
  }
}

export async function getClient(): Promise<TelegramClient> {
  if (client) return client;

  const session = getConfig().TG_SESSION;
  if (!session) throw new NoSessionError();

  const created = createClient(session);
  await created.connect();

  if (!(await created.isUserAuthorized())) {
    throw new UserError('session_invalid');
  }

  client = created;
  return client;
}

export function hasSession(): boolean {
  return getConfig().TG_SESSION.length > 0;
}

export async function disconnectClient(): Promise<void> {
  if (!client) return;
  await client.disconnect();
  client = null;
}
