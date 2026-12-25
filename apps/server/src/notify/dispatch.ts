import { getDb } from '../db/index.js';
import { listMemberRows, type MemberRow } from '../db/members.js';
import { nowSec, type MatchRow, type SubscriptionRow } from '../db/types.js';
import { publish, publishMatch } from './feed.js';
import { isQuietNow, parseQuietHours } from './quietHours.js';

/**
 * Decides whether a new match raises a notification.
 *
 * The match always appears in the feed: it is just data. The notification
 * depends on the delivery mode: `instant` sends it at once, `digest` holds it
 * until the next digest, `silent` never notifies.
 */

/** Matches per hour above which a subscription is switched to digest automatically. */
export const THROTTLE_PER_HOUR = 50;

export function dispatchMatch(subscription: SubscriptionRow, match: MatchRow): void {
  dispatchToOwner(subscription, match);
  dispatchToMembers(subscription, match);
}

function dispatchToOwner(subscription: SubscriptionRow, match: MatchRow): void {
  const owner = subscription.user_id;

  const effective = applyThrottle(subscription);

  if (effective.delivery_mode === 'silent') {
    markNotified([match.id]);
    publishMatch(match, false, owner);
    return;
  }

  if (effective.delivery_mode === 'digest') {
    publishMatch(match, false, owner);
    return;
  }

  if (isQuietNow(parseQuietHours(effective.quiet_hours))) {
    // Left unnotified until quiet hours end: the next digest tick picks it up.
    publishMatch(match, false, owner);
    return;
  }

  markNotified([match.id]);
  publishMatch(match, true, owner);
}

/**
 * A fuse against overly broad keywords: a subscription with more than
 * THROTTLE_PER_HOUR matches an hour is switched to digest, and the interface
 * says so. Otherwise a dozen news channels would bury the user in notifications.
 */
function applyThrottle(subscription: SubscriptionRow): SubscriptionRow {
  if (subscription.delivery_mode !== 'instant') return subscription;
  if (recentMatchCount(subscription.id) <= THROTTLE_PER_HOUR) return subscription;

  getDb()
    .prepare("UPDATE subscriptions SET delivery_mode = 'digest' WHERE id = ?")
    .run(subscription.id);
  publish({ type: 'throttled', subscriptionId: subscription.id }, subscription.user_id);

  return { ...subscription, delivery_mode: 'digest' };
}

/**
 * New matches a subscription produced in the last hour. Cross-posts and loaded
 * history do not count: neither would have been sent.
 */
function recentMatchCount(subscriptionId: number): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM matches
        WHERE subscription_id = ? AND dup_of_match_id IS NULL AND origin <> 'backfill'
          AND created_at >= ?`,
    )
    .get(subscriptionId, nowSec() - 3600) as { n: number };
  return row.n;
}

export function markNotified(matchIds: number[]): void {
  if (matchIds.length === 0) return;
  const placeholders = matchIds.map(() => '?').join(',');
  getDb()
    .prepare(`UPDATE matches SET notified_at = ? WHERE id IN (${placeholders})`)
    .run(nowSec(), ...matchIds);
}

/**
 * Gives up on everything not yet sent to Telegram: the matches stay in the feed
 * and the archive but arrive neither as notifications nor in a digest. Needed on
 * the way back from `silent`: only new matches may arrive, not the backlog.
 */
export function skipPending(subscriptionId: number): number {
  const ids = pendingMatches(subscriptionId).map((match) => match.id);
  markNotified(ids);
  return ids.length;
}

/** Matches the owner has not been notified about. */
export function pendingMatches(subscriptionId: number): MatchRow[] {
  return getDb()
    .prepare(
      `SELECT * FROM matches
        WHERE subscription_id = ? AND notified_at IS NULL AND dup_of_match_id IS NULL
        ORDER BY created_at`,
    )
    .all(subscriptionId) as MatchRow[];
}

/**
 * Delivery to the members of a subscription.
 *
 * The match is shared, but whether to notify is decided per member: delivery
 * mode, quiet hours and mute belong to the member, as does the chat. The outcome
 * is recorded in `member_matches`, their personal “read” and “already sent”.
 */
function dispatchToMembers(subscription: SubscriptionRow, match: MatchRow): void {
  for (const member of listMemberRows(subscription.id)) {
    const effective = applyMemberThrottle(member, subscription);

    // A muted subscription piles up neither notifications nor unread matches: on
    // unmute the member starts clean, as the owner does after a pause.
    if (effective.enabled === 0) {
      recordForMember(member.id, match.id, { read: true, notified: true });
      publishMatch(match, false, member.user_id);
      continue;
    }

    if (effective.delivery_mode === 'silent') {
      recordForMember(member.id, match.id, { read: false, notified: true });
      publishMatch(match, false, member.user_id);
      continue;
    }

    if (
      effective.delivery_mode === 'digest' ||
      isQuietNow(parseQuietHours(effective.quiet_hours))
    ) {
      recordForMember(member.id, match.id, { read: false, notified: false });
      publishMatch(match, false, member.user_id);
      continue;
    }

    recordForMember(member.id, match.id, { read: false, notified: true });
    publishMatch(match, true, member.user_id);
  }
}

/** The owner’s flood protection, applied to the member’s own settings. */
function applyMemberThrottle(member: MemberRow, subscription: SubscriptionRow): MemberRow {
  if (member.delivery_mode !== 'instant') return member;
  if (recentMatchCount(subscription.id) <= THROTTLE_PER_HOUR) return member;

  getDb()
    .prepare("UPDATE subscription_members SET delivery_mode = 'digest' WHERE id = ?")
    .run(member.id);
  publish({ type: 'throttled', subscriptionId: subscription.id }, member.user_id);

  return { ...member, delivery_mode: 'digest' };
}

function recordForMember(
  memberId: number,
  matchId: number,
  state: { read: boolean; notified: boolean },
): void {
  getDb()
    .prepare(
      `INSERT INTO member_matches (member_id, match_id, is_read, notified_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (member_id, match_id) DO NOTHING`,
    )
    .run(memberId, matchId, state.read ? 1 : 0, state.notified ? nowSec() : null);
}

export function markMemberNotified(memberId: number, matchIds: number[]): void {
  if (matchIds.length === 0) return;
  const placeholders = matchIds.map(() => '?').join(',');
  getDb()
    .prepare(
      `UPDATE member_matches SET notified_at = ?
        WHERE member_id = ? AND match_id IN (${placeholders})`,
    )
    .run(nowSec(), memberId, ...matchIds);
}

/** Matches the member has not been notified about. */
export function pendingForMember(memberId: number): MatchRow[] {
  return getDb()
    .prepare(
      `SELECT m.* FROM member_matches mm
         JOIN matches m ON m.id = mm.match_id
        WHERE mm.member_id = ? AND mm.notified_at IS NULL AND m.dup_of_match_id IS NULL
        ORDER BY m.created_at`,
    )
    .all(memberId) as MatchRow[];
}

/** `skipPending` for a member: the backlog stays in the feed but is not sent to Telegram. */
export function skipPendingForMember(memberId: number): number {
  const ids = pendingForMember(memberId).map((match) => match.id);
  markMemberNotified(memberId, ids);
  return ids.length;
}
