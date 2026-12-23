import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, type Source, type TestHit } from '../../api';
import { highlight, timeAgo } from '../../format';
import { cx } from '../../lib/cx';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Disclosure } from '../ui/Disclosure';
import { Pill } from '../ui/Pill';
import { StatusPill } from '../ui/StatusPill';
import { Switch } from '../ui/Switch';
import './source-row.css';

export interface SourceRowProps {
  source: Source;
  /** Название подключённого набора, из которого пришёл источник. */
  setName?: string;
  onChange: () => void;
  /** Чужая подписка: состояние видно, управлять источником нельзя. */
  readOnly?: boolean;
}

const HITS_SHOWN = 5;
const SNIPPET = 120;

const snippet = (text: string): string =>
  text.length > SNIPPET ? `${text.slice(0, SNIPPET)}…` : text;

/** Ряд источника: статус и переключатель на виду, действия и результат теста внутри. */
export function SourceRow({
  source,
  setName,
  onChange,
  readOnly = false,
}: SourceRowProps): JSX.Element {
  const name = source.title ?? source.input;
  const enabled = source.enabled === 1;
  const broken = source.status !== 'ok';

  // Источник с проблемой раскрыт сразу: причина и кнопка «Повторить» нужны первыми.
  const [open, setOpen] = useState(broken);
  const [hits, setHits] = useState<TestHit[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const test = useMutation({
    mutationFn: () => api.testSource(source.binding_id),
    onSuccess: (result) => {
      setHits(result.hits);
      setProblem(null);
    },
    onError: (cause: Error) => {
      setHits(null);
      setProblem(cause.message);
    },
  });

  // Остальные действия устроены одинаково: выполнить запрос, обновить список, показать сбой строкой.
  const act = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => {
      setProblem(null);
      onChange();
    },
    onError: (cause: Error) => setProblem(cause.message),
  });

  const busy = test.isPending || act.isPending;

  return (
    <Disclosure
      className={cx('source-row', !enabled && 'is-off')}
      open={open}
      onOpenChange={setOpen}
      header={
        <span className="source-row__id">
          <Avatar name={name} />
          <span className="source-row__text">
            <b className="source-row__name">{name}</b>
            {source.username && <span className="source-row__handle">@{source.username}</span>}
            <span className="source-row__meta">
              <span>
                {source.last_checked_at
                  ? `проверен ${timeAgo(source.last_checked_at)}`
                  : 'ещё не проверялся'}
              </span>
              {setName && <Pill>из набора «{setName}»</Pill>}
              {readOnly && !enabled && <Pill variant="outline">выключен</Pill>}
            </span>
          </span>
          <StatusPill status={source.status} className="source-row__status" />
        </span>
      }
      aside={
        readOnly ? undefined : (
          <Switch
            checked={enabled}
            busy={act.isPending}
            disabled={act.isPending}
            label={enabled ? 'включён' : 'выключен'}
            accessibleName={`Источник «${name}»: ${enabled ? 'включён' : 'выключен'}`}
            onChange={(next) =>
              act.mutate(() => api.updateBinding(source.binding_id, { enabled: next }))
            }
          />
        )
      }
    >
      {source.last_error && (
        <p className="source-row__line source-row__line--error">{source.last_error}</p>
      )}
      {source.backfill_pending === 1 && (
        <p className="source-row__line source-row__line--quiet">
          Свежая история будет просмотрена при ближайшей проверке.
        </p>
      )}

      {readOnly ? (
        <>
          <p className="source-row__line source-row__line--quiet">
            {source.use_own_keywords_only === 1
              ? 'Для этого источника действуют только его собственные слова.'
              : 'Для этого источника действуют общие слова подписки и его собственные.'}
          </p>
          {setName && (
            <p className="source-row__line source-row__line--quiet">
              Источник пришёл из набора «{setName}».
            </p>
          )}
        </>
      ) : (
        <>
          <div className="source-row__actions">
            <Button
              size="sm"
              disabled={busy || broken}
              aria-busy={test.isPending || undefined}
              onClick={() => test.mutate()}
            >
              {test.isPending ? 'Проверяю…' : 'Тест по последним 50'}
            </Button>
            <Button
              size="sm"
              disabled={busy || broken}
              onClick={() => act.mutate(() => api.checkNow(source.source_id))}
            >
              Проверить сейчас
            </Button>
            {broken && (
              <Button
                size="sm"
                variant="accent"
                disabled={busy}
                onClick={() => act.mutate(() => api.resolveSource(source.source_id))}
              >
                Повторить
              </Button>
            )}
          </div>

          <Checkbox
            label="Только свои слова"
            checked={source.use_own_keywords_only === 1}
            disabled={act.isPending}
            onChange={(event) => {
              const next = event.target.checked;
              act.mutate(() =>
                api.updateBinding(source.binding_id, { use_own_keywords_only: next }),
              );
            }}
          />

          {setName ? (
            <p className="source-row__line source-row__line--quiet">
              Источник пришёл из набора «{setName}». Чтобы убрать его, отключите набор.
            </p>
          ) : (
            <button
              type="button"
              className="source-row__remove"
              disabled={act.isPending}
              onClick={() => act.mutate(() => api.unlinkSource(source.binding_id))}
            >
              Убрать из подписки
            </button>
          )}
        </>
      )}

      {!readOnly && (
        <>
          {problem && <p className="source-row__line source-row__line--error">{problem}</p>}

          <div className="source-row__result" aria-live="polite">
            {hits && (
              <>
                <p className="source-row__result-title">
                  {hits.length === 0
                    ? 'В последних 50 сообщениях ничего не нашлось.'
                    : `Нашлось бы ${hits.length}:`}
                </p>
                {hits.length === 0 && (
                  <p className="source-row__line source-row__line--quiet">
                    Попробуйте другие ключевые слова.
                  </p>
                )}
                {hits.length > 0 && (
                  <ul className="source-row__hits">
                    {hits.slice(0, HITS_SHOWN).map((hit) => (
                      <li key={hit.messageId}>
                        <a
                          className="source-row__hit"
                          href={hit.link}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <span className="source-row__hit-text">
                            {highlight(snippet(hit.text), hit.terms).map((part, index) =>
                              part.hit ? (
                                <mark key={index}>{part.text}</mark>
                              ) : (
                                <span key={index}>{part.text}</span>
                              ),
                            )}
                          </span>
                          <span className="source-row__hit-terms">
                            найдено: {hit.terms.join(', ')}
                          </span>
                          <span className="sr-only">Откроется в новой вкладке</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {hits.length > HITS_SHOWN && (
                  <p className="source-row__line source-row__line--quiet">
                    Показаны первые {HITS_SHOWN} из {hits.length}.
                  </p>
                )}
              </>
            )}
          </div>
        </>
      )}
    </Disclosure>
  );
}
