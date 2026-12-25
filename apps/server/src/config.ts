import { z } from 'zod';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '../../..');

// A minimal .env loader: fifteen lines do not justify a dependency.
function loadEnvFile(): void {
  const path = resolve(repoRoot, '.env');
  if (!existsSync(path)) return;
  for (const rawLine of readFileSync(path, 'utf8').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile();

const schema = z.object({
  TG_API_ID: z.coerce.number().int().positive(),
  TG_API_HASH: z.string().min(1),
  TG_SESSION: z.string().default(''),
  TG_BOT_TOKEN: z.string().default(''),
  PORT: z.coerce.number().int().positive().default(3001),
  HOST: z.string().default('127.0.0.1'),
  /** Public address of the app: its protocol decides the Secure flag of cookies. */
  APP_URL: z.string().default('http://localhost:3001'),
  /**
   * The bot’s name, used to build invite links. Stored without “@” or the address:
   * typing “@bot” or “https://t.me/bot” is a natural mistake, and in a link it
   * silently yields a broken `t.me/@bot`.
   */
  TG_BOT_USERNAME: z
    .string()
    .default('')
    .transform((value) =>
      value
        .trim()
        .replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '')
        .replace(/^@/, ''),
    ),
  DB_PATH: z.string().default('./data/app.db'),
  /** A public demo: every change through the web API is refused. */
  READ_ONLY: z
    .string()
    .default('')
    .transform((value) => value === 'true'),
  /**
   * The export API for consumer services and the history backfill that feeds it.
   * Experimental, so off unless asked for.
   */
  EXPORT_API: z
    .string()
    .default('')
    .transform((value) => ['1', 'true', 'on'].includes(value.trim().toLowerCase())),
  /**
   * Numeric Telegram user ID of the only account allowed to claim ownership of a
   * fresh install. Empty means the first person to message the bot becomes owner.
   */
  OWNER_TELEGRAM_ID: z.string().trim().regex(/^\d*$/).default(''),
  /**
   * Which peers may set X-Forwarded-For. Empty picks a default from APP_URL (see
   * `trustedProxies`), `off` trusts nobody, anything else is a list of IPs/CIDRs.
   */
  TRUST_PROXY: z.string().trim().default(''),
});

export type Config = z.infer<typeof schema>;

let cached: Config | null = null;

export function getConfig(): Config {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(
      `Invalid configuration (${missing}). Copy .env.example to .env and fill in ` +
        `TG_API_ID and TG_API_HASH from https://my.telegram.org`,
    );
  }
  cached = parsed.data;
  return cached;
}

/** The app itself only speaks HTTP, so an https APP_URL means TLS ends at a proxy. */
export function isHttps(): boolean {
  return getConfig().APP_URL.startsWith('https://');
}

/**
 * The `trustProxy` setting for Fastify: it decides whose X-Forwarded-For defines
 * the client IP that rate limits are keyed on.
 *
 * By default the header is honoured only behind a reverse proxy (https APP_URL)
 * and only when the direct peer is on a private network, as Coolify, Caddy or
 * Traefik in front of a container are. A client connecting from a public address
 * cannot choose its own IP.
 */
export function trustedProxies(): false | string {
  const value = getConfig().TRUST_PROXY;
  if (value === 'off' || value === 'false') return false;
  if (value) return value;
  return isHttps() ? 'loopback, linklocal, uniquelocal' : false;
}

export function exportEnabled(): boolean {
  return getConfig().EXPORT_API;
}

export function dbPath(): string {
  return resolve(repoRoot, getConfig().DB_PATH);
}
