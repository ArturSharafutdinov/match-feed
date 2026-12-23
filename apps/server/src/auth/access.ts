import { ApiError, type ApiMessage } from '../i18n/api.js';
import { getAccess } from '../db/members.js';
import { getBoundSource } from '../db/sources.js';
import type { BoundSource, SubscriptionRow } from '../db/types.js';

/**
 * Only the owner may change a subscription. A member is refused with an
 * explanation rather than “not found”: they can see the subscription and should
 * know why a button did not work. Anyone else gets a 404, so that someone else’s
 * subscription cannot be told apart from one that does not exist.
 */

const subscriptionNotFound: ApiMessage = (t) => t.subscriptionNotFound;
const sourceNotFound: ApiMessage = (t) => t.sourceNotFound;

/** A subscription to read: the user’s own or one they are a member of. */
export function readableSubscription(subscriptionId: number, userId: number): SubscriptionRow {
  const access = getAccess(subscriptionId, userId);
  if (!access) throw new ApiError(404, subscriptionNotFound);
  return access.subscription;
}

/** A subscription to change: the user’s own. A member gets a 403, anyone else a 404. */
export function ownedSubscription(
  subscriptionId: number,
  userId: number,
  notFound: ApiMessage = subscriptionNotFound,
): SubscriptionRow {
  const access = getAccess(subscriptionId, userId);
  if (!access) throw new ApiError(404, notFound);
  if (access.role !== 'owner') throw new ApiError(403, (t) => t.readOnly);
  return access.subscription;
}

/** A source of a subscription to change, under the same rules as the subscription itself. */
export function ownedBinding(bindingId: number, userId: number): BoundSource {
  const binding = getBoundSource(bindingId);
  if (!binding) throw new ApiError(404, sourceNotFound);
  ownedSubscription(binding.subscription_id, userId, sourceNotFound);
  return binding;
}
