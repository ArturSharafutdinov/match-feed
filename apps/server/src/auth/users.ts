import { randomBytes } from 'node:crypto';
import { getConfig } from '../config.js';
import { getDb } from '../db/index.js';
import { nowSec, type InviteRow, type UserRow } from '../db/types.js';
import { localeFromTag, parseLocale, type Locale } from '../i18n/locale.js';

/** An invite lasts a week, which is enough to pass the link on. */
const INVITE_TTL_SEC = 7 * 24 * 3600;

export function getUser(id: number): UserRow | undefined {
  return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export function findByTelegramId(telegramUserId: string): UserRow | undefined {
  return getDb().prepare('SELECT * FROM users WHERE telegram_user_id = ?').get(telegramUserId) as
    UserRow | undefined;
}

export function listUsers(): UserRow[] {
  return getDb().prepare('SELECT * FROM users ORDER BY created_at').all() as UserRow[];
}

/**
 * The placeholder record created by a migration. It owns the subscriptions that
 * existed before there were users; the first person to sign in claims it, so
 * that nothing already set up is orphaned.
 */
function unclaimedOwner(): UserRow | undefined {
  return getDb()
    .prepare('SELECT * FROM users WHERE telegram_user_id IS NULL ORDER BY id LIMIT 1')
    .get() as UserRow | undefined;
}

export interface Identity {
  telegramUserId: string;
  telegramChatId: string;
  displayName: string | null;
  /** The language of the user's Telegram client, e.g. `ru`. */
  languageCode?: string;
}

/**
 * The startup warning for an install that anyone could take over: nobody owns it
 * yet and OWNER_TELEGRAM_ID does not say who may.
 */
export function ownershipWarning(): string | null {
  if (getConfig().OWNER_TELEGRAM_ID || !unclaimedOwner()) return null;
  return (
    'WARNING: this install has no owner yet. The first person to send /start to the bot ' +
    'becomes administrator. Set OWNER_TELEGRAM_ID in .env to restrict this.'
  );
}

/**
 * Finds the user behind a Telegram account.
 *
 * The first person to arrive claims the owner record and becomes administrator.
 * Everyone else needs an invite: there is deliberately no open registration,
 * because all users share one reader account and its rate limits.
 *
 * With OWNER_TELEGRAM_ID set, only that account can claim the owner record.
 */
export function resolveUser(identity: Identity): UserRow | null {
  const existing = findByTelegramId(identity.telegramUserId);
  if (existing) {
    touch(existing.id, identity);
    adoptLocale(existing.id, identity);
    return getUser(existing.id) ?? null;
  }

  const owner = unclaimedOwner();
  if (!owner) return null;

  const allowed = getConfig().OWNER_TELEGRAM_ID;
  if (allowed && allowed !== identity.telegramUserId) return null;

  getDb()
    .prepare(
      `UPDATE users
          SET telegram_user_id = ?, telegram_chat_id = ?, display_name = ?, is_admin = 1
        WHERE id = ?`,
    )
    .run(identity.telegramUserId, identity.telegramChatId, identity.displayName, owner.id);

  adoptLocale(owner.id, identity);
  return getUser(owner.id) ?? null;
}

/** Registration with a one-time invite. */
export function registerWithInvite(code: string, identity: Identity): UserRow | null {
  const db = getDb();
  const invite = db
    .prepare('SELECT * FROM invites WHERE code = ? AND used_by IS NULL AND expires_at > ?')
    .get(code.trim(), nowSec()) as InviteRow | undefined;
  if (!invite) return null;

  const create = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO users (telegram_user_id, telegram_chat_id, display_name, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(identity.telegramUserId, identity.telegramChatId, identity.displayName, nowSec());

    const userId = Number(info.lastInsertRowid);
    db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?').run(
      userId,
      nowSec(),
      invite.code,
    );
    return userId;
  });

  const userId = create();
  adoptLocale(userId, identity);
  return getUser(userId) ?? null;
}

export function createInvite(createdBy: number): InviteRow {
  const db = getDb();
  const code = randomBytes(9).toString('base64url');
  db.prepare(
    'INSERT INTO invites (code, created_by, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(code, createdBy, nowSec() + INVITE_TTL_SEC, nowSec());
  return db.prepare('SELECT * FROM invites WHERE code = ?').get(code) as InviteRow;
}

export function listInvites(): InviteRow[] {
  return getDb()
    .prepare('SELECT * FROM invites ORDER BY created_at DESC LIMIT 50')
    .all() as InviteRow[];
}

export function revokeInvite(code: string): void {
  getDb().prepare('DELETE FROM invites WHERE code = ? AND used_by IS NULL').run(code);
}

/**
 * The chat this user’s notifications go to. It is taken from the recipient, not
 * from the owner of the subscription: members are notified in their own chats.
 */
export function chatIdForUser(userId: number): string | null {
  const row = getDb()
    .prepare('SELECT telegram_chat_id AS chat FROM users WHERE id = ?')
    .get(userId) as { chat: string | null } | undefined;
  return row?.chat ?? null;
}

function touch(userId: number, identity: Identity): void {
  getDb()
    .prepare(
      'UPDATE users SET telegram_chat_id = ?, display_name = ?, last_seen_at = ? WHERE id = ?',
    )
    .run(identity.telegramChatId, identity.displayName, nowSec(), userId);
}

export function setUserLocale(userId: number, locale: Locale): void {
  getDb().prepare('UPDATE users SET locale = ? WHERE id = ?').run(locale, userId);
}

/** The language to write to this user in. */
export function localeOfUser(userId: number): Locale {
  return localeFromTag(getUser(userId)?.locale);
}

/** Takes the language from Telegram the first time; a choice made later is not overwritten. */
function adoptLocale(userId: number, identity: Identity): void {
  const locale = parseLocale(identity.languageCode) ?? (identity.languageCode ? 'en' : null);
  if (!locale) return;
  getDb()
    .prepare('UPDATE users SET locale = ? WHERE id = ? AND locale IS NULL')
    .run(locale, userId);
}
