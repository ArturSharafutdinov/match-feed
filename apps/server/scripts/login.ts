/**
 * One-time sign-in to the Telegram reader account.
 *
 * The number, the code and the two-step verification password are typed here and
 * sent nowhere but to Telegram. The result is a session string to put into .env
 * as TG_SESSION.
 */
import input from 'input';
import { StringSession } from 'telegram/sessions/index.js';
import { createClient } from '../src/telegram/client.js';
import { getConfig } from '../src/config.js';

async function main(): Promise<void> {
  getConfig(); // fails with a clear message if TG_API_ID / TG_API_HASH are missing

  const client = createClient('');

  console.log('\nSign in to Telegram. Use a separate reader account, not your own.\n');

  await client.start({
    phoneNumber: () => input.text('Phone number (international format, e.g. +15551234567): '),
    password: () => input.password('Two-step verification password: '),
    phoneCode: () => input.text('Code from Telegram: '),
    onError: (error) => {
      console.error('Sign-in error:', error.message);
      return Promise.resolve(false);
    },
  });

  const session = (client.session as StringSession).save();
  await client.disconnect();

  console.log('\nDone. Add this line to .env in the project root:\n');
  console.log(`TG_SESSION=${session}\n`);
  console.log('Keep it secret: it gives full access to the account.\n');
  process.exit(0);
}

main().catch((error: Error) => {
  console.error(`\n${error.message}\n`);
  process.exit(1);
});
