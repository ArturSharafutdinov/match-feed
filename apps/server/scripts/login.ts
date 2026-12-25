/**
 * Signs in the Telegram reader account and prints the session string to put into
 * .env as TG_SESSION. `pnpm setup:telegram` does the same as part of a first setup.
 */
import { getConfig } from '../src/config.js';
import { signIn } from './signIn.js';

async function main(): Promise<void> {
  getConfig(); // fails with a clear message if TG_API_ID / TG_API_HASH are missing

  console.log('\nSign in to Telegram. A separate reader account is safer than your own.\n');
  const { client, session } = await signIn();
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
