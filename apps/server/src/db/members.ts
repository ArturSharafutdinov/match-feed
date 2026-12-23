import { getDb } from './index.js';
import { getSubscription } from './subscriptions.js';
import { nowSec, type DeliveryMode, type SubscriptionRow } from './types.js';

/**
 * Members of a subscription.
 *
 * The owner runs a subscription; a member gets it as theirs but read-only. The
 * matches are shared, while everything personal (read, sent to Telegram, delivery
 * mode, quiet hours, pause) is stored per member.
 */

export interface MemberRow {
  id: number;
  subscription_id: number;
  user_id: number;
  /** 0: the member muted the subscription for themselves; nobody else is affected. */
  enabled: number;
  delivery_mode: DeliveryMode;
  digest_interval_min: number;
  quiet_hours: string | null;
  created_at: number;
}

export interface MemberView extends MemberRow {
  name: string | null;
}

/** What a user may do with a subscription: the owner edits, a member only reads. */
export type Access =
  | { role: 'owner'; subscription: SubscriptionRow }
  | { role: 'member'; subscription: SubscriptionRow; member: MemberRow };

export function getMembership(subscriptionId: number, userId: number): MemberRow | undefined {
  return getDb()
    .prepare('SELECT * FROM subscription_members WHERE subscription_id = ? AND user_id = ?')
    .get(subscriptionId, userId) as MemberRow | undefined;
}

/**
 * The single point of the read access check. `undefined` means there is no such
 * subscription or it is someone else’s: deliberately indistinguishable.
 */
export function getAccess(subscriptionId: number, userId: number): Access | undefined {
  const subscription = getSubscription(subscriptionId);
  if (!subscription) return undefined;
  if (subscription.user_id === userId) return { role: 'owner', subscription };

  const member = getMembership(subscriptionId, userId);
  return member ? { role: 'member', subscription, member } : undefined;
}

export function listMembers(subscriptionId: number): MemberView[] {
  return getDb()
    .prepare(
      `SELECT sm.*, u.display_name AS name
         FROM subscription_members sm
         JOIN users u ON u.id = sm.user_id
        WHERE sm.subscription_id = ?
        ORDER BY sm.created_at`,
    )
    .all(subscriptionId) as MemberView[];
}

/** All members of all subscriptions, for building digests. */
export function listAllMembers(): MemberRow[] {
  return getDb().prepare('SELECT * FROM subscription_members').all() as MemberRow[];
}

/** Members of a subscription who should get what is new. */
export function listMemberRows(subscriptionId: number): MemberRow[] {
  return getDb()
    .prepare('SELECT * FROM subscription_members WHERE subscription_id = ? ORDER BY id')
    .all(subscriptionId) as MemberRow[];
}

/** How many people use each of the owner’s subscriptions. */
export function memberCounts(ownerId: number): Map<number, number> {
  const rows = getDb()
    .prepare(
      `SELECT sm.subscription_id AS id, COUNT(*) AS n
         FROM subscription_members sm
         JOIN subscriptions sub ON sub.id = sm.subscription_id
        WHERE sub.user_id = ?
        GROUP BY sm.subscription_id`,
    )
    .all(ownerId) as { id: number; n: number }[];
  return new Map(rows.map((row) => [row.id, row.n]));
}

export interface Membership {
  subscription: SubscriptionRow;
  member: MemberRow;
  owner_name: string | null;
}

/** Other people’s subscriptions this person uses. */
export function listMemberships(userId: number): Membership[] {
  const db = getDb();
  const members = db
    .prepare('SELECT * FROM subscription_members WHERE user_id = ? ORDER BY created_at')
    .all(userId) as MemberRow[];

  const result: Membership[] = [];
  for (const member of members) {
    const row = db
      .prepare(
        `SELECT sub.*, u.display_name AS owner_name
           FROM subscriptions sub
           JOIN users u ON u.id = sub.user_id
          WHERE sub.id = ?`,
      )
      .get(member.subscription_id) as (SubscriptionRow & { owner_name: string | null }) | undefined;
    if (!row) continue;

    const { owner_name: ownerName, ...subscription } = row;
    result.push({ subscription, member, owner_name: ownerName });
  }
  return result;
}

/**
 * Adds a member. Delivery mode and digest interval start as the owner’s, a
 * sensible default the member can change. What piled up before joining is not
 * new to them: there is no personal state for old matches, and a missing row
 * means “read”.
 */
export function addMember(
  subscription: SubscriptionRow,
  userId: number,
): { member: MemberRow; created: boolean } {
  const existing = getMembership(subscription.id, userId);
  if (existing) return { member: existing, created: false };

  getDb()
    .prepare(
      `INSERT INTO subscription_members
         (subscription_id, user_id, delivery_mode, digest_interval_min, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      subscription.id,
      userId,
      subscription.delivery_mode,
      subscription.digest_interval_min,
      nowSec(),
    );

  return { member: getMembership(subscription.id, userId) as MemberRow, created: true };
}

/** Removes a member; their personal state goes by cascade. */
export function removeMember(subscriptionId: number, userId: number): void {
  getDb()
    .prepare('DELETE FROM subscription_members WHERE subscription_id = ? AND user_id = ?')
    .run(subscriptionId, userId);
}

export interface MemberPatch {
  enabled?: boolean;
  delivery_mode?: DeliveryMode;
  digest_interval_min?: number;
  quiet_hours?: { from: number; to: number } | null;
}

export function updateMember(memberId: number, patch: MemberPatch): void {
  const fields: string[] = [];
  const values: unknown[] = [];

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    fields.push(`${key} = ?`);
    if (key === 'quiet_hours') values.push(value === null ? null : JSON.stringify(value));
    else if (typeof value === 'boolean') values.push(value ? 1 : 0);
    else values.push(value);
  }
  if (fields.length === 0) return;

  getDb()
    .prepare(`UPDATE subscription_members SET ${fields.join(', ')} WHERE id = ?`)
    .run(...values, memberId);
}

export function getMember(id: number): MemberRow | undefined {
  return getDb().prepare('SELECT * FROM subscription_members WHERE id = ?').get(id) as
    MemberRow | undefined;
}

/** People who can be added to a subscription: everyone signed in through the bot. */
export function listDirectory(exceptUserId: number): { id: number; name: string | null }[] {
  return getDb()
    .prepare(
      `SELECT id, display_name AS name FROM users
        WHERE telegram_user_id IS NOT NULL AND id <> ?
        ORDER BY display_name COLLATE NOCASE, id`,
    )
    .all(exceptUserId) as { id: number; name: string | null }[];
}
