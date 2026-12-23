import { useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { AttachedSets } from './AttachedSets';
import { ReusePicker } from './sources/ReusePicker';
import { SourceRow } from './sources/SourceRow';
import { Button } from './ui/Button';
import { Count } from './ui/Count';
import { EmptyState } from './ui/EmptyState';
import { ErrorState } from './ui/ErrorState';
import { Note } from './ui/Note';
import { SkeletonRows } from './ui/Skeleton';
import { TextField } from './ui/TextField';
import './sources/sources-tab.css';

/** Отложенное добавление источника, ждущее подтверждения. */
interface PendingAdd {
  what: string;
  run: () => void;
}

export function SourcesTab({
  subscriptionId,
  readOnlyFor,
}: {
  subscriptionId: number;
  readOnlyFor?: string;
}): JSX.Element {
  // Чужую подписку участник только читает: имя владельца в подсказке заодно говорит, к кому идти с просьбой.
  const readOnly = readOnlyFor !== undefined;
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAdd | null>(null);
  const queryClient = useQueryClient();

  const {
    data: sources,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['sources', subscriptionId],
    queryFn: () => api.sources(subscriptionId),
  });
  const { data: keywords } = useQuery({
    queryKey: ['keywords', subscriptionId],
    queryFn: () => api.keywords(subscriptionId),
  });
  const { data: attached } = useQuery({
    queryKey: ['attached-sets', subscriptionId],
    queryFn: () => api.setsOfSubscription(subscriptionId),
  });

  // API не говорит, откуда пришёл источник, поэтому происхождение выводим по составу
  // подключённых наборов: источник из набора нельзя убрать, не отключив набор.
  const attachedSets = attached ?? [];
  const members = useQueries({
    queries: attachedSets.map((set) => ({
      queryKey: ['set-sources', set.id],
      queryFn: () => api.sourcesInSet(set.id),
    })),
  });
  const setNameBySource = new Map<number, string>();
  attachedSets.forEach((set, index) => {
    for (const member of members[index]?.data ?? []) {
      if (!setNameBySource.has(member.id)) setNameBySource.set(member.id, set.name);
    }
  });

  // Пустые «любое из» и «обязательные» означают «забирать всё»: у источника,
  // добавленного до настройки слов, совпадёт каждое сообщение. Стоп-слова от
  // этого не спасают — они только вычитают.
  const catchesEverything =
    keywords !== undefined &&
    !keywords.some((keyword) => keyword.kind === 'include' || keyword.kind === 'require');

  /** Спросить подтверждение, если подписка пока ловит всё подряд. */
  const guard = (what: string, run: () => void) => {
    if (catchesEverything) setPending({ what, run });
    else run();
  };

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['sources'] });
    void queryClient.invalidateQueries({ queryKey: ['all-sources'] });
    void queryClient.invalidateQueries({ queryKey: ['set-sources'] });
  };

  const add = useMutation({
    mutationFn: (value: string) => api.addSource(subscriptionId, value),
    onSuccess: () => {
      setInput('');
      setError(null);
      refresh();
    },
    onError: (cause: Error) => setError(cause.message),
  });

  const list = sources ?? [];

  return (
    <div className="sources">
      {readOnly && (
        <p className="sources__hint sources__hint--lead">
          Источники ведёт {readOnlyFor}. Здесь они только для чтения.
        </p>
      )}

      {!readOnly && (
        <form
          className="sources__add"
          aria-label="Добавить источник"
          onSubmit={(event) => {
            event.preventDefault();
            const value = input.trim();
            if (value) guard(value, () => add.mutate(value));
          }}
        >
          <TextField
            className="sources__input"
            label="Ссылка на группу или канал"
            hideLabel
            size="lg"
            placeholder="https://t.me/имя_группы или @имя"
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
          <Button
            type="submit"
            variant="accent"
            className="sources__submit"
            disabled={add.isPending}
            aria-busy={add.isPending || undefined}
          >
            {add.isPending ? 'Проверяю…' : 'Добавить'}
          </Button>
        </form>
      )}
      {!readOnly && (
        <p className="sources__hint">
          Только публичные группы и каналы. Приватные чаты и ссылки-приглашения читать нельзя.
        </p>
      )}

      {error && (
        <Note tone="danger" className="sources__note">
          {error}
        </Note>
      )}

      {pending && (
        <Note
          className="sources__note"
          title="У подписки пока нет ключевых слов."
          actions={
            <>
              <Button
                variant="accent"
                to={`/subscriptions/${subscriptionId}/keywords`}
                onClick={() => setPending(null)}
              >
                Сначала задать слова
              </Button>
              <Button
                onClick={() => {
                  pending.run();
                  setPending(null);
                }}
              >
                Всё равно добавить
              </Button>
              <Button variant="text" onClick={() => setPending(null)}>
                Отмена
              </Button>
            </>
          }
        >
          Пустые списки «любое из» и «обязательные» означают «забирать всё»: сразу после добавления
          в ленту попадут последние 50 сообщений <mark>{pending.what}</mark>, а дальше будут падать
          все новые подряд.
          <span className="sources__quiet">
            Если вы собирались следить за источником целиком — так и задумано, продолжайте.
          </span>
        </Note>
      )}

      {!readOnly && (
        <ReusePicker
          subscriptionId={subscriptionId}
          linked={list}
          onChange={refresh}
          guard={guard}
        />
      )}

      <AttachedSets
        subscriptionId={subscriptionId}
        onChange={refresh}
        guard={guard}
        readOnly={readOnly}
      />

      <section className="sources__section" aria-labelledby="sources-heading">
        <h2 className="sources__heading" id="sources-heading">
          Источники
          <Count value={list.length} variant="soft" />
        </h2>

        {isLoading && (
          <SkeletonRows className="sources__skeleton" label="Загружаю источники…" count={3} />
        )}

        {isError && (
          <ErrorState
            title="Не удалось загрузить источники."
            onRetry={() => void refetch()}
            retrying={isFetching}
          >
            Сервер не ответил. Проверьте соединение и повторите попытку.
          </ErrorState>
        )}

        {sources && list.length === 0 && (
          <EmptyState size="sm" headingLevel={3} title="Источников пока нет">
            {readOnly
              ? 'Владелец пока ничего не добавил.'
              : 'Вставьте ссылку на публичный канал или группу в поле выше либо подключите набор источников.'}
          </EmptyState>
        )}

        {list.length > 0 && (
          <ul className="ui-disclosure-list">
            {list.map((source) => (
              <li key={source.binding_id}>
                <SourceRow
                  source={source}
                  setName={setNameBySource.get(source.source_id)}
                  onChange={refresh}
                  readOnly={readOnly}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
