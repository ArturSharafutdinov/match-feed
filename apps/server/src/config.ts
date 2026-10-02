import { z } from 'zod';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '../../..');

// Минимальный .env-лоадер: не тянем dotenv ради пятнадцати строк.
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
  /** Внешний адрес приложения: от протокола зависит флаг Secure у куки. */
  APP_URL: z.string().default('http://localhost:3001'),
  /**
   * Имя бота, из которого собираются ссылки-приглашения. Хранится без «@» и без
   * адреса: вписать «@bot» или «https://t.me/bot» — естественная ошибка, а в
   * ссылке она даёт неработающий `t.me/@bot`, причём молча.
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
});

export type Config = z.infer<typeof schema>;

let cached: Config | null = null;

export function getConfig(): Config {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(
      `Некорректная конфигурация (${missing}). Скопируйте .env.example в .env и заполните ` +
        `TG_API_ID / TG_API_HASH с https://my.telegram.org`,
    );
  }
  cached = parsed.data;
  return cached;
}

export function dbPath(): string {
  return resolve(repoRoot, getConfig().DB_PATH);
}
