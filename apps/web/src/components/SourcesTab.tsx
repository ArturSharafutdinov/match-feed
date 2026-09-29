import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type KnownSource, type Source, type TestHit } from '../api';
import { AttachedSets } from './AttachedSets';
import { timeAgo } from '../format';

const STATUS_LABEL: Record<Source['status'], string> = {
  pending: 'проверяется',
  ok: 'работает',
  needs_join: 'нужно вступить',
  error: 'ошибка',
};

/** Отложенное добавление источника, ждущее подтверждения. */
interface PendingAdd {
  what: string;
  run: () => void;
}

export function SourcesTab({ groupId }: { groupId: number }): JSX.Element {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAdd | null>(null);
  const queryClient = useQueryClient();

  const { data: sources } = useQuery({
    queryKey: ['sources', groupId],
    queryFn: () => api.sources(groupId),
  });
  const { data: keywords } = useQuery({
    queryKey: ['keywords', groupId],
    queryFn: () => api.keywords(groupId),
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
  };

  const add = useMutation({
    mutationFn: (value: string) => api.addSource(groupId, value),
    onSuccess: () => {
      setInput('');
      setError(null);
      refresh();
    },
    onError: (cause: Error) => setError(cause.message),
  });

  return (
    <>
      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault();
          const value = input.trim();
          if (value) guard(value, () => add.mutate(value));
        }}
      >
        <input
          placeholder="https://t.me/имя_группы или @имя"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          style={{ flex: 1, minWidth: 260 }}
        />
        <button className="primary" type="submit" disabled={add.isPending}>
          {add.isPending ? 'Проверяю…' : 'Добавить'}
        </button>
      </form>
      <p className="hint">
        Только публичные группы и каналы. Приватные чаты и ссылки-приглашения читать нельзя.
      </p>
      {error && <p className="error">{error}</p>}

      {pending && (
        <div className="banner" style={{ display: 'block' }}>
          <p style={{ margin: '0 0 6px' }}>
            <b>У подписки пока нет ключевых слов.</b> Пустые списки «любое из» и «обязательные»
            означают «забирать всё»: сразу после добавления в ленту попадут последние 50 сообщений
            «{pending.what}», а дальше будут падать все новые подряд.
          </p>
          <p className="hint" style={{ margin: '0 0 10px' }}>
            Если вы собирались следить за источником целиком — так и задумано, продолжайте.
          </p>
          <div className="row">
            <Link
              className="button-link"
              to={`/groups/${groupId}/keywords`}
              onClick={() => setPending(null)}
            >
              Сначала задать слова
            </Link>
            <button
              onClick={() => {
                pending.run();
                setPending(null);
              }}
            >
              Всё равно добавить
            </button>
            <button className="ghost" onClick={() => setPending(null)}>
              Отмена
            </button>
          </div>
        </div>
      )}

      <AttachedSets subscriptionId={groupId} onChange={refresh} guard={guard} />

      <ReusePicker groupId={groupId} linked={sources ?? []} onChange={refresh} guard={guard} />

      <div style={{ marginTop: 20 }}>
        {(sources ?? []).length === 0 && <p className="empty">Источников пока нет</p>}
        {(sources ?? []).map((source) => (
          <SourceRow key={source.binding_id} source={source} onChange={refresh} />
        ))}
      </div>
    </>
  );
}

/**
 * Добавление источника, который уже заведён в другой подписке.
 * Запись остаётся одна, поэтому Telegram опрашивается один раз независимо от
 * того, в скольких группах источник используется.
 */
function ReusePicker({
  groupId,
  linked,
  onChange,
  guard,
}: {
  groupId: number;
  linked: Source[];
  onChange: () => void;
  guard: (what: string, run: () => void) => void;
}): JSX.Element | null {
  const [open, setOpen] = useState(false);

  const { data: known } = useQuery({
    queryKey: ['all-sources'],
    queryFn: api.allSources,
    enabled: open,
  });

  const link = useMutation({
    mutationFn: (sourceId: number) => api.linkSource(groupId, sourceId),
    onSuccess: onChange,
  });

  const alreadyHere = new Set(linked.map((source) => source.source_id));
  const available = (known ?? []).filter((source) => !alreadyHere.has(source.id));

  if (!open) {
    return (
      <button className="ghost" style={{ paddingLeft: 0 }} onClick={() => setOpen(true)}>
        Добавить источник из другой подписки
      </button>
    );
  }

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="row">
        <strong style={{ flex: 1 }}>Источники из других подписок</strong>
        <button className="ghost" onClick={() => setOpen(false)}>
          Свернуть
        </button>
      </div>

      {known && available.length === 0 && (
        <p className="hint">Все известные источники уже добавлены в эту группу</p>
      )}

      {available.map((source: KnownSource) => (
        <div className="row" key={source.id} style={{ marginTop: 8 }}>
          <span style={{ flex: 1 }}>
            {source.title ?? source.input}
            {source.group_names && <span className="hint"> — уже в: {source.group_names}</span>}
          </span>
          <button
            onClick={() => guard(source.title ?? source.input, () => link.mutate(source.id))}
            disabled={link.isPending}
          >
            Добавить сюда
          </button>
        </div>
      ))}
    </div>
  );
}

function SourceRow({ source, onChange }: { source: Source; onChange: () => void }): JSX.Element {
  const [hits, setHits] = useState<TestHit[] | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const test = useMutation({
    mutationFn: () => api.testSource(source.binding_id),
    onSuccess: (result) => {
      setHits(result.hits);
      setTestError(null);
    },
    onError: (cause: Error) => {
      setHits(null);
      setTestError(cause.message);
    },
  });

  const mutate = <T,>(fn: () => Promise<T>) => () => void fn().then(onChange);

  return (
    <div className="card">
      <div className="row">
        <strong>{source.title ?? source.input}</strong>
        <span className={`status ${source.status}`}>{STATUS_LABEL[source.status]}</span>
        {source.username && <span className="hint">@{source.username}</span>}
        <span className="hint" style={{ marginLeft: 'auto' }}>
          {source.last_checked_at ? `проверен ${timeAgo(source.last_checked_at)}` : 'ещё не проверялся'}
        </span>
      </div>

      {source.last_error && <p className="error">{source.last_error}</p>}
      {source.backfill_pending === 1 && (
        <p className="hint">Свежая история будет просмотрена при ближайшей проверке</p>
      )}

      <div className="card-actions">
        <button onClick={() => test.mutate()} disabled={test.isPending || source.status !== 'ok'}>
          {test.isPending ? 'Проверяю…' : 'Тест по последним 50'}
        </button>
        <button onClick={mutate(() => api.checkNow(source.source_id))} disabled={source.status !== 'ok'}>
          Проверить сейчас
        </button>
        {source.status !== 'ok' && (
          <button onClick={mutate(() => api.resolveSource(source.source_id))}>Повторить</button>
        )}
        <label className="row" style={{ gap: 4 }}>
          <input
            type="checkbox"
            checked={source.enabled === 1}
            onChange={(event) =>
              void api.updateBinding(source.binding_id, { enabled: event.target.checked }).then(onChange)
            }
          />
          включён
        </label>
        <label className="row" style={{ gap: 4 }}>
          <input
            type="checkbox"
            checked={source.use_own_keywords_only === 1}
            onChange={(event) =>
              void api
                .updateBinding(source.binding_id, { use_own_keywords_only: event.target.checked })
                .then(onChange)
            }
          />
          только свои слова
        </label>
        <button className="ghost" onClick={mutate(() => api.unlinkSource(source.binding_id))}>
          Убрать из группы
        </button>
      </div>

      {testError && <p className="error">{testError}</p>}

      {hits && (
        <div style={{ marginTop: 10 }}>
          <p className="hint">
            {hits.length === 0
              ? 'В последних 50 сообщениях ничего не нашлось — попробуйте другие ключевые слова'
              : `Нашлось бы ${hits.length}:`}
          </p>
          {hits.slice(0, 5).map((hit) => (
            <p key={hit.messageId} className="hint">
              <a href={hit.link} target="_blank" rel="noreferrer">
                {hit.text.slice(0, 120)}
              </a>{' '}
              — {hit.terms.join(', ')}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
