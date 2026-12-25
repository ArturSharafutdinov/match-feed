import { listAllSubscriptions } from '../db/subscriptions.js';
import { listAllMembers, type MemberRow } from '../db/members.js';
import { nowSec, type SubscriptionRow } from '../db/types.js';
import { getState, setState } from '../db/index.js';
import {
  markMemberNotified,
  markNotified,
  pendingForMember,
  pendingMatches,
} from '../db/delivery.js';
import { publish } from './feed.js';
import { isQuietNow, parseQuietHours } from './quietHours.js';

/**
 * Digests. Once per interval of a subscription, everything pending goes out as
 * one event instead of a stream of separate notifications.
 *
 * Matches that `instant` subscriptions held back during quiet hours go out here
 * too: with the first digest after the quiet window ends.
 */

const TICK_MS = 60_000;
let timer: NodeJS.Timeout | null = null;

export function startDigestLoop(): void {
  if (timer) return;
  timer = setInterval(() => {
    try {
      runDigestTick();
    } catch (error) {
      console.error('[digest] tick failed:', (error as Error).message);
    }
  }, TICK_MS);
  timer.unref();
}

export function stopDigestLoop(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

export function runDigestTick(): void {
  runOwnerDigests();
  runMemberDigests();
}

function runOwnerDigests(): void {
  for (const subscription of listAllSubscriptions()) {
    if (subscription.delivery_mode === 'silent') continue;
    if (isQuietNow(parseQuietHours(subscription.quiet_hours))) continue;
    if (!isDue(subscription)) continue;

    const pending = pendingMatches(subscription.id);
    if (pending.length === 0) {
      // Record the time anyway, so an empty subscription is not checked every minute.
      setLastDigestAt(subscription.id);
      continue;
    }

    const matchIds = pending.map((match) => match.id);
    markNotified(matchIds);
    setLastDigestAt(subscription.id);
    publish(
      { type: 'digest', subscriptionId: subscription.id, count: matchIds.length, matchIds },
      subscription.user_id,
    );
  }
}

/**
 * Members’ digests: the same rules on each member’s own settings. Every member
 * gets an event of their own, delivered to their chat rather than the owner’s.
 */
function runMemberDigests(): void {
  for (const member of listAllMembers()) {
    if (member.enabled === 0 || member.delivery_mode === 'silent') continue;
    if (isQuietNow(parseQuietHours(member.quiet_hours))) continue;
    if (!isMemberDue(member)) continue;

    const pending = pendingForMember(member.id);
    setMemberLastDigestAt(member.id);
    if (pending.length === 0) continue;

    const matchIds = pending.map((match) => match.id);
    markMemberNotified(member.id, matchIds);
    publish(
      { type: 'digest', subscriptionId: member.subscription_id, count: matchIds.length, matchIds },
      member.user_id,
    );
  }
}

function isMemberDue(member: MemberRow): boolean {
  if (member.delivery_mode === 'instant') return true;
  const last = Number(getState(memberDigestKey(member.id)) ?? 0);
  return nowSec() - last >= member.digest_interval_min * 60;
}

function setMemberLastDigestAt(memberId: number): void {
  setState(memberDigestKey(memberId), String(nowSec()));
}

function memberDigestKey(memberId: number): string {
  return `digest_last_at:m${memberId}`;
}

/**
 * An `instant` subscription does not wait for an interval: its queue can only
 * hold what piled up during quiet hours, and that has to go out at once.
 */
function isDue(subscription: SubscriptionRow): boolean {
  if (subscription.delivery_mode === 'instant') return true;
  const last = Number(getState(lastDigestKey(subscription.id)) ?? 0);
  return nowSec() - last >= subscription.digest_interval_min * 60;
}

function setLastDigestAt(subscriptionId: number): void {
  setState(lastDigestKey(subscriptionId), String(nowSec()));
}

function lastDigestKey(subscriptionId: number): string {
  return `digest_last_at:${subscriptionId}`;
}
