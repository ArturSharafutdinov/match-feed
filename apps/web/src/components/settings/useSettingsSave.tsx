import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type Subscription, type SubscriptionPatch } from '../../api';

/** Поле, которое сохранилось или не сохранилось: подтверждение показывается рядом с ним. */
type Field = 'enabled' | 'name' | 'delivery' | 'digest' | 'quiet' | 'poll' | 'dedup' | 'retention';

type Status = { field: Field; kind: 'saved' } | { field: Field; kind: 'error'; message: string };

type NumericSetting =
  'poll_interval_sec' | 'digest_interval_min' | 'dedup_window_hours' | 'retention_days';

const SAVED_FOR_MS = 2000;

export type SettingsSave = ReturnType<typeof useSettingsSave>;

/** Сохранение настроек: одно на всю вкладку, поэтому «Сохранено» горит только у одного поля. */
export function useSettingsSave(subscription: Subscription) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status | null>(null);

  // «Сохранено» держится две секунды и гаснет само.
  useEffect(() => {
    if (status?.kind !== 'saved') return;
    const timer = window.setTimeout(() => setStatus(null), SAVED_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [status]);

  const save = useMutation({
    mutationFn: ({ patch }: { field: Field; patch: SubscriptionPatch }) =>
      api.updateSubscription(subscription.id, patch),
    onSuccess: (_result, { field }) => {
      setStatus({ field, kind: 'saved' });
      void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    },
    onError: (cause: Error, { field }) =>
      setStatus({ field, kind: 'error', message: cause.message }),
  });

  const update = (field: Field, patch: SubscriptionPatch) => save.mutate({ field, patch });

  /** Подсказка поля; после сохранения в её конце появляется «✓ Сохранено». Строка есть всегда, поэтому вёрстка не прыгает. */
  const hint = (field: Field, text: string): ReactNode => (
    <>
      {text}
      {status?.field === field && status.kind === 'saved' && (
        <span className="settings__saved"> ✓ Сохранено</span>
      )}
    </>
  );
  const failure = (field: Field): string | null =>
    status?.field === field && status.kind === 'error' ? status.message : null;

  /** Число сохраняется, когда поле потеряло фокус и значение действительно изменилось. */
  const saveNumber =
    (field: Field, current: number, key: NumericSetting) =>
    (event: { target: HTMLInputElement }) => {
      const value = Number(event.target.value);
      if (value !== current) update(field, { [key]: value });
    };

  return { status, saving: save.isPending, update, hint, failure, saveNumber };
}
