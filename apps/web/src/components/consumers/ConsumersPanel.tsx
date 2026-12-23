import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Consumer, type Subscription } from '../../api';
import { timeAgo } from '../../format';
import { getLocale, useText } from '../../i18n/locale';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Note } from '../ui/Note';
import { Select } from '../ui/Select';
import { SkeletonRows } from '../ui/Skeleton';
import { TextField } from '../ui/TextField';
import { consumersText } from './ConsumersPanel.text';
import { savedText } from '../settings/useSettingsSave';
import './consumers-panel.css';

const DEPTHS = [0, 7, 14, 30, 60, 90];
const COPIED_FOR_MS = 2000;

/** Token of a just-created service: once the note is closed it can’t be seen again. */
interface Issued {
  name: string;
  token: string;
}

/**
 * Other services of a subscription. A service with a token collects the found posts itself; it can
 * read the subscription but not change it. The token is shown once: the server keeps only its hash.
 */
export function ConsumersPanel({ subscription }: { subscription: Subscription }): JSX.Element {
  const queryClient = useQueryClient();
  const t = useText(consumersText);
  const saved = useText(savedText).saved;
  const [name, setName] = useState('');
  const [issued, setIssued] = useState<Issued | null>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'select'>('idle');
  const [revoking, setRevoking] = useState<Consumer | null>(null);
  const [depthSaved, setDepthSaved] = useState(false);
  const tokenRef = useRef<HTMLElement>(null);

  const consumers = useQuery({
    queryKey: ['consumers', subscription.id],
    queryFn: () => api.consumers(subscription.id),
    // The lag changes while the service runs; poll more often while history is being backfilled.
    refetchInterval: (query) => (query.state.data?.backfill.active ? 10_000 : 30_000),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['consumers', subscription.id] });
  };

  const create = useMutation({
    mutationFn: (title: string) => api.createConsumer(subscription.id, title),
    onSuccess: ({ token, consumer }) => {
      setIssued({ name: consumer.name, token });
      setCopy('idle');
      setName('');
      refresh();
    },
  });

  const revoke = useMutation({
    mutationFn: (id: number) => api.revokeConsumer(id),
    onSuccess: () => {
      setRevoking(null);
      refresh();
    },
    onError: () => setRevoking(null),
  });

  const forget = useMutation({
    mutationFn: (id: number) => api.deleteConsumer(id),
    onSuccess: refresh,
  });

  const retry = useMutation({
    mutationFn: () => api.retryBackfill(subscription.id),
    onSuccess: refresh,
  });

  const update = useMutation({
    mutationFn: (patch: { backfill_days: number } | { delivery_mode: 'silent' }) =>
      api.updateSubscription(subscription.id, patch),
    onSuccess: (_result, patch) => {
      if ('backfill_days' in patch) {
        setDepthSaved(true);
        window.setTimeout(() => setDepthSaved(false), COPIED_FOR_MS);
      }
      void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
      refresh();
    },
  });

  // Revoked ones go to the bottom: working services matter more.
  const list = [...(consumers.data?.consumers ?? [])].sort(
    (a, b) => Number(a.revoked_at !== null) - Number(b.revoked_at !== null),
  );
  const live = list.filter((consumer) => consumer.revoked_at === null);
  const progress = consumers.data?.backfill;
  const depths = DEPTHS.includes(subscription.backfill_days)
    ? DEPTHS
    : [...DEPTHS, subscription.backfill_days].sort((a, b) => a - b);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const title = name.trim();
    if (title) create.mutate(title);
  };

  const copyToken = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.token);
      setCopy('copied');
      window.setTimeout(() => setCopy('idle'), COPIED_FOR_MS);
    } catch {
      // Without clipboard access (e.g. over plain http) select the token, ready for Ctrl+C.
      const node = tokenRef.current;
      if (node) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setCopy('select');
    }
  };

  const failure = create.error ?? revoke.error ?? forget.error ?? retry.error ?? update.error;

  return (
    <section className="settings__section consumers" aria-labelledby="settings-consumers">
      <h2 className="settings__heading" id="settings-consumers">
        {t.heading}
      </h2>
      <p className="settings__hint">{t.hint}</p>

      <Select
        className="settings__field consumers__depth"
        label={t.depthLabel}
        value={subscription.backfill_days}
        disabled={update.isPending}
        hint={
          <>
            {t.depthHint}
            {depthSaved && <span className="settings__saved"> ✓ {saved}</span>}
          </>
        }
        onChange={(event) => update.mutate({ backfill_days: Number(event.target.value) })}
      >
        {depths.map((days) => (
          <option key={days} value={days}>
            {days === 0 ? t.noDepth : t.depthDays(days)}
          </option>
        ))}
      </Select>

      {progress && progress.total > 0 && (
        <p className="consumers__progress" role="status">
          {progress.active > 0
            ? t.loadingHistory(progress.done, progress.total)
            : progress.failed > 0
              ? t.historyFailed(progress.failed)
              : t.historyLoaded}
          {progress.failed > 0 && progress.active === 0 && (
            <>
              {' '}
              <Button
                size="sm"
                variant="text"
                onClick={() => retry.mutate()}
                disabled={retry.isPending}
              >
                {t.retry}
              </Button>
            </>
          )}
        </p>
      )}

      {consumers.isLoading && (
        <SkeletonRows className="consumers__skeleton" label={t.loading} count={2} />
      )}

      {consumers.isError && (
        <Note
          tone="danger"
          className="consumers__note"
          title={t.loadFailed}
          actions={
            <Button
              variant="accent"
              onClick={() => void consumers.refetch()}
              disabled={consumers.isFetching}
            >
              {t.retry}
            </Button>
          }
        >
          {t.noResponse}
        </Note>
      )}

      {consumers.data && list.length === 0 && <p className="consumers__none">{t.none}</p>}

      {list.length > 0 && (
        <ul className="consumers__list">
          {list.map((consumer) => (
            <li
              key={consumer.id}
              className={`consumers__item${consumer.revoked_at !== null ? ' consumers__item--revoked' : ''}`}
            >
              <Avatar name={consumer.name} muted={consumer.revoked_at !== null} />
              <span className="consumers__text">
                <b className="consumers__name">{consumer.name}</b>
                <span className="consumers__meta">{describe(consumer)}</span>
              </span>
              {consumer.revoked_at === null ? (
                <Button
                  size="sm"
                  variant="text"
                  aria-label={t.revokeFor(consumer.name)}
                  onClick={() => setRevoking(consumer)}
                >
                  {t.revoke}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="text"
                  aria-label={t.forgetFor(consumer.name)}
                  disabled={forget.isPending}
                  onClick={() => forget.mutate(consumer.id)}
                >
                  {t.forget}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {live.length > 0 && subscription.delivery_mode !== 'silent' && (
        <Note
          className="consumers__note"
          actions={
            <Button
              variant="accent"
              onClick={() => update.mutate({ delivery_mode: 'silent' })}
              disabled={update.isPending}
            >
              {t.goSilent}
            </Button>
          }
        >
          {t.notSilentNote}
        </Note>
      )}

      {issued && (
        <div className="consumers__issued" role="status">
          <p className="consumers__issued-title">{t.tokenFor(issued.name)}</p>
          <code className="consumers__token" ref={tokenRef}>
            {issued.token}
          </code>
          <div className="consumers__issued-actions">
            <Button variant="accent" onClick={() => void copyToken()}>
              {copy === 'copied' ? t.copied : t.copy}
            </Button>
            <Button variant="text" onClick={() => setIssued(null)}>
              {t.done}
            </Button>
          </div>
          <p className="settings__hint">
            {copy === 'select' && t.selected}
            {t.tokenHint}
          </p>
        </div>
      )}

      <form className="consumers__add" onSubmit={submit} aria-label={t.addForm}>
        <TextField
          className="consumers__name-field"
          label={t.nameLabel}
          placeholder={t.namePlaceholder}
          maxLength={60}
          value={name}
          disabled={create.isPending}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          type="submit"
          variant="accent"
          disabled={!name.trim() || create.isPending}
          aria-busy={create.isPending || undefined}
        >
          {t.create}
        </Button>
      </form>

      {failure && (
        <Note tone="danger" className="consumers__note">
          {failure.message}
        </Note>
      )}

      <ConfirmDialog
        open={revoking !== null}
        tone="danger"
        title={t.revokeTitle}
        confirmLabel={t.revoke}
        busy={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
        onCancel={() => setRevoking(null)}
      >
        {t.revokeBody(revoking?.name ?? '')}
      </ConfirmDialog>
    </section>
  );
}

/** A service’s state: how many posts wait and when it last connected. A stale token is named. */
function describe(consumer: Consumer): string {
  const t = consumersText[getLocale()];
  if (consumer.revoked_at !== null) return t.revokedOn(new Date(consumer.revoked_at * 1000));

  const seen = consumer.last_seen_at === null ? null : timeAgo(consumer.last_seen_at);
  return t.status(consumer.lag, seen, !consumer.active);
}
