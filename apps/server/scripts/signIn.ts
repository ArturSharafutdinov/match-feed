import input from 'input';
import type { TelegramClient } from 'telegram';
import type { StringSession } from 'telegram/sessions/index.js';
import { createClient } from '../src/telegram/client.js';

/**
 * Signs in to Telegram from the terminal. The number, the code and the two-step
 * verification password are typed here and sent nowhere but to Telegram. The
 * caller disconnects the client.
 */
export async function signIn(): Promise<{ client: TelegramClient; session: string }> {
  const client = createClient('');

  await client.start({
    phoneNumber: () => input.text('Phone number (international format, e.g. +15551234567): '),
    password: () => input.password('Two-step verification password: '),
    phoneCode: () => input.text('Code from Telegram: '),
    onError: (error) => {
      console.error('Sign-in error:', error.message);
      return Promise.resolve(false);
    },
  });

  return { client, session: (client.session as StringSession).save() };
}
