import type { MatchRow } from '../db/types.js';

/**
 * In-process event hub between the producers of changes and their consumers: the
 * web app’s live streams and the bot. It keeps no history: the database is the
 * source of truth, and an event is only a reason to query it again.
 */

export type FeedEvent =
  /** `notify` tells “just refresh the feed” from “show a notification”. */
  | { type: 'new-match'; subscriptionId: number; matchId: number; notify: boolean }
  | { type: 'digest'; subscriptionId: number; count: number; matchIds: number[] }
  | { type: 'source-status'; sourceId: number; status: string }
  | { type: 'flood-wait'; until: number | null }
  | { type: 'throttled'; subscriptionId: number }
  /** The viewer marked a match as read (or unread) outside the web app. */
  | { type: 'read-changed'; subscriptionId: number }
  /** A subscription was turned on or off outside the web app, e.g. in the bot. */
  | { type: 'subscription-changed'; subscriptionId: number };

/**
 * Whom an event is addressed to. A consumer serving one user must not pass on
 * events about other users’ subscriptions. `null` marks a system-wide event,
 * such as a pause after FLOOD_WAIT.
 */
export interface AddressedEvent {
  userId: number | null;
  event: FeedEvent;
}

type Subscriber = (message: AddressedEvent) => void;

const subscribers = new Set<Subscriber>();

export function subscribe(handler: Subscriber): () => void {
  subscribers.add(handler);
  return () => subscribers.delete(handler);
}

export function publish(event: FeedEvent, userId: number | null = null): void {
  for (const handler of subscribers) {
    try {
      handler({ userId, event });
    } catch {
      // One broken subscriber must not stop delivery to the rest.
    }
  }
}

export function publishMatch(match: MatchRow, notify: boolean, userId: number): void {
  publish(
    { type: 'new-match', subscriptionId: match.subscription_id, matchId: match.id, notify },
    userId,
  );
}
