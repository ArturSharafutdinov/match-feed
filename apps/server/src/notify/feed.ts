import type { MatchRow } from '../db/types.js';

/**
 * SSE-хаб: держит открытые подключения фронта и рассылает им события.
 * Никакой истории не хранит — источник правды всегда БД, события лишь
 * повод перезапросить данные.
 */

export type FeedEvent =
  /** `notify` отличает «просто обнови ленту» от «покажи уведомление». */
  | { type: 'new-match'; subscriptionId: number; matchId: number; notify: boolean }
  | { type: 'digest'; subscriptionId: number; count: number; matchIds: number[] }
  | { type: 'source-status'; sourceId: number; status: string }
  | { type: 'flood-wait'; until: number | null }
  | { type: 'throttled'; subscriptionId: number }
  /** Зритель отметил находку просмотренной (или вернул) вне веб-приложения. */
  | { type: 'read-changed'; subscriptionId: number }
  /** Подписку включили или выключили не из веб-приложения, например из бота. */
  | { type: 'subscription-changed'; subscriptionId: number };

/**
 * Кому адресовано событие. Подписка на ленту у каждого пользователя своя,
 * поэтому события про чужие группы поиска до неё доходить не должны.
 * `null` — общесистемное событие вроде паузы после FLOOD_WAIT.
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
      // Один отвалившийся подписчик не должен ронять рассылку остальным.
    }
  }
}

export function publishMatch(match: MatchRow, notify: boolean, userId: number): void {
  publish(
    { type: 'new-match', subscriptionId: match.subscription_id, matchId: match.id, notify },
    userId,
  );
}
