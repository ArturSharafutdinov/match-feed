import { createHash, randomBytes, randomInt } from 'node:crypto';
import { getDb } from '../db/index.js';
import { nowSec, type UserRow } from '../db/types.js';

/**
 * Сессии и одноразовые коды входа.
 *
 * Паролей нет: браузер показывает код, пользователь отправляет его боту и
 * подтверждает вход кнопкой.
 * Это заодно связывает веб-аккаунт с телеграм-чатом, так что уведомления
 * начинают работать без отдельного шага привязки.
 */

/** Три месяца: вход требует телефона под рукой, дёргать его часто незачем. */
export const SESSION_TTL_SEC = 90 * 24 * 3600;
/** Код живёт недолго — его успевают переписать в телеграм, но не подобрать. */
export const LOGIN_CODE_TTL_SEC = 5 * 60;
export const SESSION_COOKIE = 'tgw_session';
/** Upper bound on live login codes: creating them needs no authentication. */
export const MAX_PENDING_LOGIN_CODES = 500;

export interface LoginCode {
  code: string;
  expiresAt: number;
  /** Proof that a poll comes from the browser the code was issued to. */
  secret: string;
}

/** Шестизначный код, читаемый с экрана и набираемый в телеграме. */
export function createLoginCode(): LoginCode {
  const db = getDb();
  purgeExpired();

  const { pending } = db.prepare('SELECT COUNT(*) AS pending FROM login_codes').get() as {
    pending: number;
  };
  if (pending >= MAX_PENDING_LOGIN_CODES) {
    const error = new Error('Слишком много незавершённых входов, попробуйте через несколько минут');
    throw Object.assign(error, { statusCode: 429 });
  }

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
  const secret = randomBytes(32).toString('base64url');
  db.prepare(
    'INSERT INTO login_codes (code, browser_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(code, hash(secret), expiresAt, nowSec());
  return { code, expiresAt, secret };
}

/**
 * First step, on `/login <code>`: remembers who asked. It grants nothing until
 * that same user confirms. The first sender keeps the code.
 */
export function requestLogin(code: string, userId: number): boolean {
  const result = getDb()
    .prepare(
      `UPDATE login_codes SET requested_by = ?
        WHERE code = ? AND user_id IS NULL AND expires_at > ?
          AND (requested_by IS NULL OR requested_by = ?)`,
    )
    .run(userId, code, nowSec(), userId);
  return result.changes > 0;
}

/** Second step, on the confirm button: binds the code to the user who sent it. */
export function confirmLogin(code: string, userId: number): boolean {
  const result = getDb()
    .prepare(
      `UPDATE login_codes SET user_id = requested_by
        WHERE code = ? AND requested_by = ? AND user_id IS NULL AND expires_at > ?`,
    )
    .run(code, userId, nowSec());
  return result.changes > 0;
}

/** The reject button: the code is gone and can no longer be redeemed. */
export function rejectLogin(code: string, userId: number): boolean {
  const result = getDb()
    .prepare('DELETE FROM login_codes WHERE code = ? AND requested_by = ?')
    .run(code, userId);
  return result.changes > 0;
}

/**
 * Браузер обменивает подтверждённый код на сессию.
 * Код одноразовый — после обмена он удаляется.
 */
export function redeemLoginCode(code: string, secret: string): { token: string; user: UserRow } | null {
  const db = getDb();
  const row = db
    .prepare('SELECT user_id, browser_hash FROM login_codes WHERE code = ? AND expires_at > ?')
    .get(code, nowSec()) as { user_id: number | null; browser_hash: string | null } | undefined;

  if (!row?.user_id || row.browser_hash !== hash(secret)) return null;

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
