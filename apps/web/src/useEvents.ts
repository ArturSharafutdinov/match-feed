import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export type FeedEvent =
  | { type: 'new-match'; subscriptionId: number; matchId: number; notify: boolean }
  | { type: 'digest'; subscriptionId: number; count: number }
  | { type: 'source-status'; sourceId: number; status: string }
  | { type: 'flood-wait'; until: number | null }
  | { type: 'throttled'; subscriptionId: number }
  | { type: 'read-changed'; subscriptionId: number }
  | { type: 'subscription-changed'; subscriptionId: number };

/**
 * Живое обновление: сервер шлёт событие, мы просто инвалидируем кэш.
 * Данные всегда приходят обычным REST-запросом, событие — только сигнал.
 */
export function useEvents(onNotify: (event: FeedEvent) => void): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const source = new EventSource('/api/events');

    source.onmessage = (message) => {
      const event = JSON.parse(message.data) as FeedEvent;

      void queryClient.invalidateQueries({ queryKey: ['stats'] });
      void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
      if (event.type === 'new-match' || event.type === 'digest' || event.type === 'read-changed') {
        void queryClient.invalidateQueries({ queryKey: ['matches'] });
      }
      if (event.type === 'source-status') {
        void queryClient.invalidateQueries({ queryKey: ['sources'] });
      }

      onNotify(event);
    };

    // EventSource переподключается сам, шуметь в консоль на каждый разрыв не нужно.
    source.onerror = () => undefined;

    return () => source.close();
  }, [queryClient, onNotify]);
}
