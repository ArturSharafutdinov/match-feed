import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, type Source, type TestHit } from '../../api';
import { highlight, timeAgo } from '../../format';
import { useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Disclosure } from '../ui/Disclosure';
import { Pill } from '../ui/Pill';
import { StatusPill } from '../ui/StatusPill';
import { Switch } from '../ui/Switch';
import { sourceRowText } from './SourceRow.text';
import './source-row.css';

export interface SourceRowProps {
  source: Source;
  /** Name of the attached set the source came from. */
  setName?: string;
  onChange: () => void;
  /** Someone else’s subscription: the state is visible, the source can’t be managed. */
  readOnly?: boolean;
}

const HITS_SHOWN = 5;
const SNIPPET = 120;

const snippet = (text: string): string =>
  text.length > SNIPPET ? `${text.slice(0, SNIPPET)}…` : text;

/** A source row: status and switch are always visible, actions and test results are inside. */
export function SourceRow({
  source,
  setName,
  onChange,
  readOnly = false,
}: SourceRowProps): JSX.Element {
  const t = useText(sourceRowText);
  const name = source.title ?? source.input;
  const enabled = source.enabled === 1;
  const broken = source.status !== 'ok';

  // A source with a problem starts expanded: the reason and the retry button are needed first.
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

  // The other actions work alike: run the request, refresh the list, show a failure as a line.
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
                  ? t.checked(timeAgo(source.last_checked_at))
                  : t.neverChecked}
              </span>
              {setName && <Pill>{t.fromSetPill(setName)}</Pill>}
              {readOnly && !enabled && <Pill variant="outline">{t.offPill}</Pill>}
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
            label={t.switchLabel(enabled)}
            accessibleName={t.switchName(name, enabled)}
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
        <p className="source-row__line source-row__line--quiet">{t.backfillPending}</p>
      )}

      {readOnly ? (
        <>
          <p className="source-row__line source-row__line--quiet">
            {source.use_own_keywords_only === 1 ? t.ownKeywordsOnlyFact : t.commonKeywordsFact}
          </p>
          {setName && (
            <p className="source-row__line source-row__line--quiet">{t.fromSet(setName)}</p>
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
              {test.isPending ? t.checking : t.test}
            </Button>
            <Button
              size="sm"
              disabled={busy || broken}
              onClick={() => act.mutate(() => api.checkNow(source.source_id))}
            >
              {t.checkNow}
            </Button>
            {broken && (
              <Button
                size="sm"
                variant="accent"
                disabled={busy}
                onClick={() => act.mutate(() => api.resolveSource(source.source_id))}
              >
                {t.retry}
              </Button>
            )}
          </div>

          <Checkbox
            label={t.ownWordsOnly}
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
              {t.fromSetRemoveHint(setName)}
            </p>
          ) : (
            <button
              type="button"
              className="source-row__remove"
              disabled={act.isPending}
              onClick={() => act.mutate(() => api.unlinkSource(source.binding_id))}
            >
              {t.remove}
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
                  {hits.length === 0 ? t.noHits : t.wouldMatch(hits.length)}
                </p>
                {hits.length === 0 && (
                  <p className="source-row__line source-row__line--quiet">{t.tryOtherWords}</p>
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
                            {t.foundTerms(hit.terms.join(', '))}
                          </span>
                          <span className="sr-only">{t.opensInNewTab}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {hits.length > HITS_SHOWN && (
                  <p className="source-row__line source-row__line--quiet">
                    {t.shownFirst(HITS_SHOWN, hits.length)}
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
