import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { getSubscription, listSubscriptions } from '../db/subscriptions.js';
import { queueBackfill } from '../db/backfill.js';
import {
  getAccess,
  getMember,
  listMemberships,
  memberCounts,
  updateMember,
  type MemberRow,
  type Membership,
} from '../db/members.js';
import { currentUser } from '../auth/plugin.js';
import { ApiError } from '../i18n/api.js';
import { nowSec, type SubscriptionRow } from '../db/types.js';
import { unreadStats } from '../db/matchesQuery.js';
import { skipPending, skipPendingForMember } from '../notify/dispatch.js';
import { resumedAtOnEnable } from '../subscriptions/state.js';

const quietHours = z.object({
  from: z.number().int().min(0).max(23),
  to: z.number().int().min(0).max(23),
});

const createBody = z.object({
  name: z.string().trim().min(1).max(100),
});

const updateBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  enabled: z.boolean().optional(),
  poll_interval_sec: z.number().int().min(60).max(86400).optional(),
  delivery_mode: z.enum(['instant', 'digest', 'silent']).optional(),
  digest_interval_min: z.number().int().min(1).max(1440).optional(),
  quiet_hours: quietHours.nullable().optional(),
  dedup_window_hours: z.number().int().min(0).max(168).optional(),
  retention_days: z.number().int().min(0).max(3650).optional(),
  /** How far back to load history for data consumers, in days; 0 turns it off. */
  backfill_days: z.number().int().min(0).max(90).optional(),
});

/**
 * What a member may change. Everything else (name, polling, merging of
 * duplicates, retention) is shared and belongs to the owner.
 */
const MEMBER_FIELDS = new Set(['enabled', 'delivery_mode', 'digest_interval_min', 'quiet_hours']);

/**
 * A subscription as a member sees it: delivery settings and pause are their own,
 * so the web app treats it like any other. `paused_by_owner` says separately
 * that it was not the member who stopped it.
 */
function sharedView(subscription: SubscriptionRow, member: MemberRow, ownerName: string | null) {
  return {
    ...subscription,
    enabled: member.enabled,
    delivery_mode: member.delivery_mode,
    digest_interval_min: member.digest_interval_min,
    quiet_hours: member.quiet_hours,
    is_own: 0,
    owner_name: ownerName,
    paused_by_owner: subscription.enabled === 0 ? 1 : 0,
    member_count: 0,
  };
}

function ownView(subscription: SubscriptionRow, members: number) {
  return {
    ...subscription,
    is_own: 1,
    owner_name: null,
    paused_by_owner: 0,
    member_count: members,
  };
}

export async function subscriptionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/subscriptions', async (request) => {
    const user = currentUser(request);
    const stats = unreadStats(user.id);
    const counts = memberCounts(user.id);

    const own = listSubscriptions(user.id).map((subscription) => ({
      ...ownView(subscription, counts.get(subscription.id) ?? 0),
      unread: stats.unreadBySubscription[subscription.id] ?? 0,
    }));
    const shared = listMemberships(user.id).map(
      ({ subscription, member, owner_name }: Membership) => ({
        ...sharedView(subscription, member, owner_name),
        unread: stats.unreadBySubscription[subscription.id] ?? 0,
      }),
    );
    return [...own, ...shared];
  });

  app.post('/api/subscriptions', async (request, reply) => {
    const body = createBody.parse(request.body);
    const info = getDb()
      .prepare('INSERT INTO subscriptions (user_id, name, created_at) VALUES (?, ?, ?)')
      .run(currentUser(request).id, body.name, nowSec());
    reply.code(201);
    return getSubscription(Number(info.lastInsertRowid));
  });

  app.patch<{ Params: { id: string } }>('/api/subscriptions/:id', async (request) => {
    const id = Number(request.params.id);
    const user = currentUser(request);
    const access = getAccess(id, user.id);
    if (!access) {
      throw new ApiError(404, (t) => t.subscriptionNotFound);
    }

    const body = updateBody.parse(request.body);

    if (access.role === 'member') {
      return patchAsMember(access.subscription, access.member, body);
    }

    const existing = access.subscription;
    const fields: string[] = [];
    const values: unknown[] = [];

    // Turning on after a pause means “catch what is new”, not “work through the
    // backlog”: messages older than this cutoff are not matches.
    const resumedAt = resumedAtOnEnable(existing.enabled, body.enabled === true);
    if (resumedAt !== null) {
      fields.push('resumed_at = ?');
      values.push(resumedAt);
    }

    for (const [key, value] of Object.entries(body)) {
      if (value === undefined) continue;
      fields.push(`${key} = ?`);
      if (key === 'quiet_hours') values.push(value === null ? null : JSON.stringify(value));
      else if (typeof value === 'boolean') values.push(value ? 1 : 0);
      else values.push(value);
    }

    if (fields.length > 0) {
      getDb()
        .prepare(`UPDATE subscriptions SET ${fields.join(', ')} WHERE id = ?`)
        .run(...values, id);
    }

    // Backfill depth set after the sources were added: queue the ones not loaded
    // yet, but only if there is a consumer to take the posts.
    if (body.backfill_days !== undefined && body.backfill_days > 0 && hasLiveConsumer(id)) {
      queueBackfill(id);
    }

    // Leaving silent mode follows the same principle: matches held back before it
    // (digest, quiet hours) are not sent to Telegram; they stay in the feed.
    if (
      existing.delivery_mode === 'silent' &&
      body.delivery_mode !== undefined &&
      body.delivery_mode !== 'silent'
    ) {
      skipPending(id);
    }
    return getSubscription(id);
  });

  app.delete<{ Params: { id: string } }>('/api/subscriptions/:id', async (request, reply) => {
    const id = Number(request.params.id);
    const user = currentUser(request);
    const access = getAccess(id, user.id);

    // A member does not own the subscription and cannot delete it. Leaving is a
    // separate request; deleting is refused with an explanation.
    if (access?.role === 'member') {
      throw new ApiError(403, (t) => t.readOnly);
    }

    // Anyone else gets a “success” that does nothing: the response does not tell
    // whether the subscription exists.
    if (access) {
      getDb().prepare('DELETE FROM subscriptions WHERE id = ? AND user_id = ?').run(id, user.id);
    }
    reply.code(204);
  });
}

function hasLiveConsumer(subscriptionId: number): boolean {
  return (
    getDb()
      .prepare('SELECT 1 FROM consumers WHERE subscription_id = ? AND revoked_at IS NULL LIMIT 1')
      .get(subscriptionId) !== undefined
  );
}

/**
 * A member changes only what is theirs: muting the subscription for themselves
 * and how and when they are notified. Changing anything shared is refused.
 */
function patchAsMember(
  subscription: SubscriptionRow,
  member: MemberRow,
  body: z.infer<typeof updateBody>,
) {
  const foreign = Object.entries(body).filter(
    ([key, value]) => value !== undefined && !MEMBER_FIELDS.has(key),
  );
  if (foreign.length > 0) {
    throw new ApiError(403, (t) => t.readOnly);
  }

  updateMember(member.id, {
    enabled: body.enabled,
    delivery_mode: body.delivery_mode,
    digest_interval_min: body.digest_interval_min,
    quiet_hours: body.quiet_hours,
  });

  // What piled up before the member muted the subscription or left silent mode is
  // not sent to Telegram, the same as for the owner.
  const leavesSilent =
    member.delivery_mode === 'silent' &&
    body.delivery_mode !== undefined &&
    body.delivery_mode !== 'silent';
  if (leavesSilent || (body.enabled === false && member.enabled === 1)) {
    skipPendingForMember(member.id);
  }

  const fresh = getMember(member.id) ?? member;
  const owner = getDb()
    .prepare('SELECT display_name FROM users WHERE id = ?')
    .get(subscription.user_id) as { display_name: string | null } | undefined;
  return sharedView(subscription, fresh, owner?.display_name ?? null);
}
