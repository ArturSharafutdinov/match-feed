import { createHash, randomBytes, randomInt } from 'node:crypto';
import { getDb } from '../db/index.js';
import { nowSec, type UserRow } from '../db/types.js';

/**
 * Сессии и одноразовые коды входа.
 *
 * Паролей нет: браузер показывает код, пользователь подтверждает его в боте.
 * Это заодно связывает веб-аккаунт с телеграм-чатом, так что уведомления
 * начинают работать без отдельного шага привязки.
 */

/** Три месяца: вход требует телефона под рукой, дёргать его часто незачем. */
export const SESSION_TTL_SEC = 90 * 24 * 3600;
/** Код живёт недолго — его успевают переписать в телеграм, но не подобрать. */
export const LOGIN_CODE_TTL_SEC = 5 * 60;
export const SESSION_COOKIE = 'tgw_session';

export interface LoginCode {
  code: string;
  expiresAt: number;
}

/** Шестизначный код, читаемый с экрана и набираемый в телеграме. */
export function createLoginCode(): LoginCode {
  const db = getDb();
  purgeExpired();

  let code = '';
  // Коллизия маловероятна, но проверить дешевле, чем разбирать чужой вход.
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = String(randomInt(100_000, 1_000_000));
    const taken = db.prepare('SELECT 1 FROM login_codes WHERE code = ?').get(candidate);
    if (!taken) {
      code = candidate;
      break;
    }
  }
  if (!code) throw new Error('Не удалось выделить код входа, попробуйте ещё раз');

  const expiresAt = nowSec() + LOGIN_CODE_TTL_SEC;
  db.prepare('INSERT INTO login_codes (code, expires_at, created_at) VALUES (?, ?, ?)').run(
    code,
    expiresAt,
    nowSec(),
  );
  return { code, expiresAt };
}

/** Бот подтверждает код: связывает его с пользователем. */
export function claimLoginCode(code: string, userId: number): boolean {
  const result = getDb()
    .prepare(
      'UPDATE login_codes SET user_id = ? WHERE code = ? AND user_id IS NULL AND expires_at > ?',
    )
    .run(userId, code.trim(), nowSec());
  return result.changes > 0;
}

/**
 * Браузер обменивает подтверждённый код на сессию.
 * Код одноразовый — после обмена он удаляется.
 */
export function redeemLoginCode(code: string): { token: string; user: UserRow } | null {
  const db = getDb();
  const row = db
    .prepare('SELECT user_id FROM login_codes WHERE code = ? AND expires_at > ?')
    .get(code, nowSec()) as { user_id: number | null } | undefined;

  if (!row?.user_id) return null;

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id) as
    | UserRow
    | undefined;
  if (!user) return null;

  db.prepare('DELETE FROM login_codes WHERE code = ?').run(code);
  return { token: createSession(user.id), user };
}

export function createSession(userId: number): string {
  // В базе только хэш: утечка таблицы не позволит войти под чужим именем.
  const token = randomBytes(32).toString('base64url');
  getDb()
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    )
    .run(hash(token), userId, nowSec(), nowSec() + SESSION_TTL_SEC);
  return token;
}

export function userForToken(token: string | undefined): UserRow | null {
  if (!token) return null;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hash(token), nowSec()) as UserRow | undefined;

  if (!row) return null;
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowSec(), row.id);
  return row;
}

export function destroySession(token: string | undefined): void {
  if (!token) return;
  getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash(token));
}

export function purgeExpired(): void {
  const db = getDb();
  db.prepare('DELETE FROM login_codes WHERE expires_at <= ?').run(nowSec());
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowSec());
}

function hash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
