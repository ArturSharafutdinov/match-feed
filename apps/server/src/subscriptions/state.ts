import { getDb } from '../db/index.js';
import { getAccess, listMemberships, updateMember, type MemberRow } from '../db/members.js';
import { listSubscriptions } from '../db/subscriptions.js';
import { nowSec, type SubscriptionRow } from '../db/types.js';
import { skipPendingForMember } from '../notify/dispatch.js';
import { publish } from '../notify/feed.js';

/**
 * The state of subscriptions as a user sees it, and switching it.
 *
 * Shared by the web app and the bot: the rule “turning on after a pause catches
 * only what is new” must live in one place, or the two interfaces would come to
 * disagree on what “turn on” means.
 */

export interface SubscriptionStatus {
  id: number;
  name: string;
  /**
   * Whether new items reach the person: for their own subscription whether it is
   * on, for someone else’s whether they have it on and the owner has not stopped it.
   */
  active: boolean;
  own: boolean;
  /** Owner of someone else’s subscription; null for one’s own. */
  ownerName: string | null;
  /** The owner stopped it: a member cannot change anything. */
  pausedByOwner: boolean;
}

/**
 * The cutoff for a subscription turned on after a pause: older messages are not
 * matches. Returns `null` when the cutoff should not change, that is when the
 * subscription is not being turned on from off.
 */
export function resumedAtOnEnable(wasEnabled: number, enable: boolean): number | null {
  return enable && wasEnabled === 0 ? nowSec() : null;
}

/**
 * All subscriptions of a user with their status: own first, then other people’s,
 * active above stopped within each group. The order within is otherwise kept.
 */
export function listStatuses(userId: number): SubscriptionStatus[] {
  const own = listSubscriptions(userId).map((subscription): SubscriptionStatus => ({
    id: subscription.id,
    name: subscription.name,
    active: subscription.enabled === 1,
    own: true,
    ownerName: null,
    pausedByOwner: false,
  }));

  const shared = listMemberships(userId).map(
    ({ subscription, member, owner_name: ownerName }): SubscriptionStatus => {
      const pausedByOwner = subscription.enabled === 0;
      return {
        id: subscription.id,
        name: subscription.name,
        active: member.enabled === 1 && !pausedByOwner,
        own: false,
        ownerName,
        pausedByOwner,
      };
    },
  );

  const byActivity = (a: SubscriptionStatus, b: SubscriptionStatus): number =>
    Number(b.active) - Number(a.active);
  return [...own.sort(byActivity), ...shared.sort(byActivity)];
}

export type SetActiveResult =
  | { ok: true; status: SubscriptionStatus; changed: boolean }
  | { ok: false; reason: 'not_found' | 'paused_by_owner' };

/**
 * Turns a subscription on or off for a user.
 *
 * The request names the target state rather than “toggle”: a repeated press or a
 * stale button breaks nothing and does not switch it back. For one’s own
 * subscription the subscription itself changes, for someone else’s only the
 * personal “mute for me”, which affects neither the owner nor other members.
 */
export function setActive(
  userId: number,
  subscriptionId: number,
  active: boolean,
): SetActiveResult {
  const access = getAccess(subscriptionId, userId);
  if (!access) return { ok: false, reason: 'not_found' };

  let changed: boolean;
  if (access.role === 'owner') {
    changed = setOwnerEnabled(access.subscription, active);
  } else {
    // A member leaves a subscription stopped by its owner alone, or their choice
    // would be silently lost behind the owner’s pause.
    if (access.subscription.enabled === 0) return { ok: false, reason: 'paused_by_owner' };
    changed = setMemberEnabled(access.member, active);
  }

  if (changed) {
    // An open tab of the web app learns of the change without reloading.
    publish({ type: 'subscription-changed', subscriptionId }, userId);
  }

  const status = listStatuses(userId).find((candidate) => candidate.id === subscriptionId);
  // It can be gone between the check and the read only in a race with deletion.
  if (!status) return { ok: false, reason: 'not_found' };
  return { ok: true, status, changed };
}

function setOwnerEnabled(subscription: SubscriptionRow, active: boolean): boolean {
  if ((subscription.enabled === 1) === active) return false;

  getDb()
    .prepare(
      'UPDATE subscriptions SET enabled = ?, resumed_at = COALESCE(?, resumed_at) WHERE id = ?',
    )
    .run(active ? 1 : 0, resumedAtOnEnable(subscription.enabled, active), subscription.id);
  return true;
}

function setMemberEnabled(member: MemberRow, active: boolean): boolean {
  if ((member.enabled === 1) === active) return false;

  updateMember(member.id, { enabled: active });
  // What piled up before the member muted the subscription is no longer sent to
  // Telegram: turning it on brings only what is new, not the missed batch.
  if (!active) skipPendingForMember(member.id);
  return true;
}
