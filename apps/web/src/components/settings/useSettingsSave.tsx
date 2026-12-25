import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type Subscription, type SubscriptionPatch } from '../../api';
import { useText } from '../../i18n/locale';

const en = { saved: 'Saved' };
const ru: typeof en = { saved: 'Сохранено' };
export const savedText = { en, ru };

/** The field that was or wasn’t saved: the confirmation is shown next to it. */
type Field = 'enabled' | 'name' | 'delivery' | 'digest' | 'quiet' | 'poll' | 'dedup' | 'retention';

type Status = { field: Field; kind: 'saved' } | { field: Field; kind: 'error'; message: string };

type NumericSetting =
  'poll_interval_sec' | 'digest_interval_min' | 'dedup_window_hours' | 'retention_days';

const SAVED_FOR_MS = 2000;

export type SettingsSave = ReturnType<typeof useSettingsSave>;

/** Saving settings: one instance for the whole tab, so only one field shows “Saved” at a time. */
export function useSettingsSave(subscription: Subscription) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status | null>(null);
  const t = useText(savedText);

  // “Saved” stays for two seconds and then clears itself.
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

  /** A field’s hint, with “✓ Saved” appended after saving. The line is always there, so the layout doesn’t jump. */
  const hint = (field: Field, text: string): ReactNode => (
    <>
      {text}
      {status?.field === field && status.kind === 'saved' && (
        <span className="settings__saved"> ✓ {t.saved}</span>
      )}
    </>
  );
  const failure = (field: Field): string | null =>
    status?.field === field && status.kind === 'error' ? status.message : null;

  /** A number is saved on blur, and only if the value actually changed. */
  const saveNumber =
    (field: Field, current: number, key: NumericSetting) =>
    (event: { target: HTMLInputElement }) => {
      // An emptied field is not a zero, which would mean “never delete” or “no merging”.
      if (event.target.value.trim() === '') {
        event.target.value = String(current);
        return;
      }
      const value = Number(event.target.value);
      if (value !== current) update(field, { [key]: value });
    };

  return { status, saving: save.isPending, update, hint, failure, saveNumber };
}
