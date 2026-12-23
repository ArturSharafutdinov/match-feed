import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Consumer, type Subscription } from '../../api';
import { timeAgo } from '../../format';
import { pluralRu } from '../../i18n/plural';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Note } from '../ui/Note';
import { Select } from '../ui/Select';
import { SkeletonRows } from '../ui/Skeleton';
import { TextField } from '../ui/TextField';
import './consumers-panel.css';

const DEPTHS = [0, 7, 14, 30, 60, 90];
const POST_FORMS: [string, string, string] = ['пост', 'поста', 'постов'];
/** После «из» и «у» нужен родительный падеж: «из 1 источника», «из 3 источников». */
const SOURCE_OF_FORMS: [string, string, string] = ['источника', 'источников', 'источников'];
const COPIED_FOR_MS = 2000;
const DATE = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });

const depthLabel = (days: number): string =>
  days === 0 ? 'Не подтягивать' : `За ${days} ${pluralRu(days, ['день', 'дня', 'дней'])}`;

/** Токен только что созданного сервиса: после закрытия плашки увидеть его снова нельзя. */
interface Issued {
  name: string;
  token: string;
}

/**
 * Другие сервисы подписки. Сервис с токеном сам забирает найденные посты и
 * работает с ними у себя; читать подписку он может, менять — нет. Токен
 * показывается один раз: на сервере хранится только его хэш.
 */
export function ConsumersPanel({ subscription }: { subscription: Subscription }): JSX.Element {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [issued, setIssued] = useState<Issued | null>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'select'>('idle');
  const [revoking, setRevoking] = useState<Consumer | null>(null);
  const [depthSaved, setDepthSaved] = useState(false);
  const tokenRef = useRef<HTMLElement>(null);

  const consumers = useQuery({
    queryKey: ['consumers', subscription.id],
    queryFn: () => api.consumers(subscription.id),
    // Отставание меняется, пока сервис работает; пока идёт подтягивание истории, смотрим чаще.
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

  // Отозванные уходят вниз: работающие сервисы важнее.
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
      // Без разрешения на буфер (например, по http) выделяем токен: остаётся нажать Ctrl+C.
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
        Другие сервисы
      </h2>
      <p className="settings__hint">
        Сервис с токеном сам забирает найденные посты и работает с ними у себя, например разбирает
        вакансии. Читать подписку он может, менять — нет.
      </p>

      <Select
        className="settings__field consumers__depth"
        label="Подтянуть историю"
        value={subscription.backfill_days}
        disabled={update.isPending}
        hint={
          <>
            Для источников, которые ещё не подтягивались: при подключении сервиса они отдадут посты
            за этот срок, дальше придёт только новое. В ленте и в Telegram эта история не отмечается
            как новая.
            {depthSaved && <span className="settings__saved"> ✓ Сохранено</span>}
          </>
        }
        onChange={(event) => update.mutate({ backfill_days: Number(event.target.value) })}
      >
        {depths.map((days) => (
          <option key={days} value={days}>
            {depthLabel(days)}
          </option>
        ))}
      </Select>

      {progress && progress.total > 0 && (
        <p className="consumers__progress" role="status">
          {progress.active > 0
            ? `Подтягиваю историю: готово ${progress.done} из ${progress.total} ${pluralRu(progress.total, SOURCE_OF_FORMS)}.`
            : progress.failed > 0
              ? `Не удалось подтянуть историю у ${progress.failed} ${pluralRu(progress.failed, SOURCE_OF_FORMS)}.`
              : 'История подтянута.'}
          {progress.failed > 0 && progress.active === 0 && (
            <>
              {' '}
              <Button
                size="sm"
                variant="text"
                onClick={() => retry.mutate()}
                disabled={retry.isPending}
              >
                Повторить
              </Button>
            </>
          )}
        </p>
      )}

      {consumers.isLoading && (
        <SkeletonRows className="consumers__skeleton" label="Загружаю сервисы…" count={2} />
      )}

      {consumers.isError && (
        <Note
          tone="danger"
          className="consumers__note"
          title="Не удалось загрузить сервисы."
          actions={
            <Button
              variant="accent"
              onClick={() => void consumers.refetch()}
              disabled={consumers.isFetching}
            >
              Повторить
            </Button>
          }
        >
          Сервер не ответил. Проверьте соединение и повторите попытку.
        </Note>
      )}

      {consumers.data && list.length === 0 && <p className="consumers__none">Сервисов пока нет.</p>}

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
                  aria-label={`Отозвать токен: ${consumer.name}`}
                  onClick={() => setRevoking(consumer)}
                >
                  Отозвать
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="text"
                  aria-label={`Удалить из списка: ${consumer.name}`}
                  disabled={forget.isPending}
                  onClick={() => forget.mutate(consumer.id)}
                >
                  Удалить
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
              Включить «Тихо»
            </Button>
          }
        >
          Подписка присылает уведомления в Telegram. Сервису они не нужны: в режиме «Тихо» посты
          копятся в ленте и сервис их забирает, а вам ничего не приходит.
        </Note>
      )}

      {issued && (
        <div className="consumers__issued" role="status">
          <p className="consumers__issued-title">Токен для «{issued.name}»</p>
          <code className="consumers__token" ref={tokenRef}>
            {issued.token}
          </code>
          <div className="consumers__issued-actions">
            <Button variant="accent" onClick={() => void copyToken()}>
              {copy === 'copied' ? 'Скопировано ✓' : 'Скопировать'}
            </Button>
            <Button variant="text" onClick={() => setIssued(null)}>
              Готово
            </Button>
          </div>
          <p className="settings__hint">
            {copy === 'select' && 'Токен выделен, скопируйте его сочетанием клавиш. '}
            Токен показывается один раз. Если потеряете, отзовите его и создайте новый. Сервис
            передаёт токен в заголовке Authorization: Bearer, а запросы шлёт на /api/export/v1/.
          </p>
        </div>
      )}

      <form className="consumers__add" onSubmit={submit} aria-label="Добавить сервис">
        <TextField
          className="consumers__name-field"
          label="Название сервиса"
          placeholder="Например, разбор вакансий"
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
          Создать токен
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
        title="Отозвать токен?"
        confirmLabel="Отозвать"
        busy={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
        onCancel={() => setRevoking(null)}
      >
        Сервис «{revoking?.name}» перестанет получать посты: токен сразу перестанет работать. Что он
        уже забрал, останется у него. Вернуть доступ нельзя, понадобится новый токен.
      </ConfirmDialog>
    </section>
  );
}

/** Что с сервисом: сколько постов ждёт и когда заходил. Забытый токен называется прямо. */
function describe(consumer: Consumer): string {
  if (consumer.revoked_at !== null)
    return `Отозван ${DATE.format(new Date(consumer.revoked_at * 1000))}`;

  const waiting =
    consumer.lag === 0
      ? 'Всё забрано'
      : `Ждёт ${consumer.lag} ${pluralRu(consumer.lag, POST_FORMS)}`;
  const seen =
    consumer.last_seen_at === null ? 'ещё не заходил' : `заходил ${timeAgo(consumer.last_seen_at)}`;
  const stale = consumer.active ? '' : '. Не заходит больше месяца, поэтому архив его не ждёт';
  return `${waiting}, ${seen}${stale}`;
}
