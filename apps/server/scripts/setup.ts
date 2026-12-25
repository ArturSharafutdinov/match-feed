/**
 * The first setup: asks for what only you can get (API keys and a bot token),
 * signs in the reader account and writes .env. Run it again to change an answer.
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import input from 'input';
import { repoRoot } from '../src/config.js';
import { parseEnv, updateEnv } from '../src/envFile.js';
import { signIn } from './signIn.js';

const envPath = resolve(repoRoot, '.env');
const examplePath = resolve(repoRoot, '.env.example');

/** A Docker image has no .env.example; the file then starts empty. */
function readText(): string {
  const path = [envPath, examplePath].find((candidate) => existsSync(candidate));
  return path ? readFileSync(path, 'utf8') : '';
}

let text = readText();
const current = parseEnv(text);

/** Saved after every step, so that an interrupted setup keeps the earlier answers. */
function save(values: Record<string, string>): void {
  text = updateEnv(text, values);
  writeFileSync(envPath, text, { mode: 0o600 });
  try {
    chmodSync(envPath, 0o600);
  } catch {
    // A mounted file may belong to another user; its permissions then stay.
  }
  Object.assign(process.env, values);
}

/** Asks until the answer passes. Enter keeps the value the file already has. */
async function ask(
  key: string,
  question: string,
  valid: (value: string) => boolean,
  { secret = false, fallback = '' } = {},
): Promise<string> {
  const kept = current.get(key) || fallback;
  const hint = kept ? (secret ? ' [Enter keeps the current one]' : ` [${kept}]`) : '';
  for (;;) {
    const read = secret ? input.password : input.text;
    const value = (await read(`${question}${hint}: `)).trim() || kept;
    if (valid(value)) return value;
    console.log('That does not look right, try again.');
  }
}

/** A question without a default: Enter alone must not decide who owns the app. */
async function yesNo(question: string): Promise<boolean> {
  for (;;) {
    const answer = (await input.text(`${question} (y/n): `)).trim().toLowerCase();
    if (answer === 'y' || answer === 'n') return answer === 'y';
  }
}

interface BotUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
}

/** A Bot API call. The token is part of the address, so errors never print it. */
async function botApi<T>(token: string, method: string): Promise<T | null> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      signal: AbortSignal.timeout(40_000),
    });
    const body = (await response.json()) as { ok: boolean; result: T };
    return body.ok ? body.result : null;
  } catch {
    return null;
  }
}

async function askBot(): Promise<{ token: string; username: string }> {
  console.log('\nCreate a bot: open @BotFather in Telegram and send /newbot.');
  for (;;) {
    const token = await ask('TG_BOT_TOKEN', 'Bot token', (value) => /^\d+:[\w-]+$/.test(value), {
      secret: true,
    });
    const bot = await botApi<BotUser>(token, 'getMe');
    if (bot?.username) return { token, username: bot.username };
    console.log('Telegram did not accept this token.');
    current.delete('TG_BOT_TOKEN');
  }
}

/** The ID of whoever writes to the bot next, or null if nobody does in time. */
async function waitForMessage(token: string, username: string): Promise<BotUser | null> {
  console.log(`\nFrom your own account, send any message to @${username}. Waiting…`);
  const startedAt = Math.floor(Date.now() / 1000);
  let offset = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    const updates = await botApi<
      { update_id: number; message?: { date: number; from?: BotUser; chat: { type: string } } }[]
    >(token, `getUpdates?timeout=30&offset=${offset}`);
    // Null also means that a running app already reads this bot’s updates.
    if (!updates) return null;
    for (const { update_id, message } of updates) {
      offset = update_id + 1;
      if (message?.from && message.chat.type === 'private' && message.date >= startedAt - 300) {
        return message.from;
      }
    }
  }
  return null;
}

async function askOwnerId(token: string, username: string): Promise<string> {
  const known = current.get('OWNER_TELEGRAM_ID');
  if (known) return known;

  const sender = await waitForMessage(token, username);
  if (sender && (await yesNo(`Make ${sender.first_name} (${sender.id}) the owner?`))) {
    return String(sender.id);
  }
  console.log('Enter your numeric Telegram ID, or nothing to let the first /start claim the app.');
  return ask('OWNER_TELEGRAM_ID', 'Your Telegram ID', (value) => /^\d*$/.test(value));
}

async function main(): Promise<void> {
  console.log('Match Feed setup. Stop the app first if it is running.\n');
  console.log('API keys: https://my.telegram.org -> API development tools.');
  const apiId = await ask('TG_API_ID', 'api_id', (value) => /^[1-9]\d*$/.test(value));
  const apiHash = await ask('TG_API_HASH', 'api_hash', (value) => value.length > 0, {
    secret: true,
  });
  save({ TG_API_ID: apiId, TG_API_HASH: apiHash });

  const { token, username } = await askBot();
  save({ TG_BOT_TOKEN: token, TG_BOT_USERNAME: username });

  const keep =
    Boolean(current.get('TG_SESSION')) && (await yesNo('Keep the current reader account sign-in?'));
  if (!keep) {
    console.log(`
The app reads channels through a Telegram account. It only reads: it sends
nothing and joins nothing. The saved session still gives full access to that
account to anyone who can read .env, and Telegram may limit an account that
reads automatically. A separate account is safer; your own works too.
`);
    const { client, session } = await signIn();
    save({ TG_SESSION: session });
    const me = await client.getMe();
    await client.disconnect();
    if (
      await yesNo(
        `Signed in as ${me.firstName}. Is this also the account you will use the app from?`,
      )
    ) {
      current.set('OWNER_TELEGRAM_ID', String(me.id));
    }
  }

  save({ OWNER_TELEGRAM_ID: await askOwnerId(token, username) });

  const appUrl = await ask(
    'APP_URL',
    'Address you will open the app at',
    (value) => URL.canParse(value) && /^https?:/.test(value),
    { fallback: 'http://localhost:3001' },
  );
  const domain = appUrl.startsWith('https:') ? new URL(appUrl).hostname : '';
  save({ APP_URL: appUrl, ...(domain && !current.get('DOMAIN') ? { DOMAIN: domain } : {}) });

  console.log(`
Saved to .env. Keep that file private.
Next: start the app, open ${appUrl} and send the shown /login code to @${username}.
`);
  process.exit(0);
}

main().catch((error: Error) => {
  console.error(`\n${error.message}\n`);
  process.exit(1);
});
