import type { MatchRow } from '../db/types.js';

/**
 * SSE-хаб: держит открытые подключения фронта и рассылает им события.
 * Никакой истории не хранит — источник правды всегда БД, события лишь
 * повод перезапросить данные.
 */

export type FeedEvent =
  /** `notify` отличает «просто обнови ленту» от «покажи уведомление». */
  | { type: 'new-match'; searchGroupId: number; matchId: number; notify: boolean }
  | { type: 'digest'; searchGroupId: number; count: number; matchIds: number[] }
  | { type: 'source-status'; sourceId: number; status: string }
  | { type: 'flood-wait'; until: number | null }
  | { type: 'throttled'; searchGroupId: number };

type Subscriber = (event: FeedEvent) => void;

const subscribers = new Set<Subscriber>();

export function subscribe(handler: Subscriber): () => void {
  subscribers.add(handler);
  return () => subscribers.delete(handler);
}

export function publish(event: FeedEvent): void {
  for (const handler of subscribers) {
    try {
      handler(event);
    } catch {
      // Один отвалившийся подписчик не должен ронять рассылку остальным.
    }
  }
}

export function publishMatch(match: MatchRow, notify: boolean): void {
  publish({ type: 'new-match', searchGroupId: match.search_group_id, matchId: match.id, notify });
}
