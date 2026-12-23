import { useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useText } from '../i18n/locale';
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
import { sourcesTabText } from './SourcesTab.text';
import './sources/sources-tab.css';

/** A source addition held back until the user confirms it. */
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
  // A member only reads someone else’s subscription; naming the owner also tells them whom to ask.
  const readOnly = readOnlyFor !== undefined;
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAdd | null>(null);
  const queryClient = useQueryClient();
  const t = useText(sourcesTabText);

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

  // The API doesn’t say where a source came from, so it is derived from the contents of the
  // attached sets: a source from a set can’t be removed without detaching the set.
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

  // Empty “any of” and “required” lists mean “take everything”: every message of a source added
  // before the keywords are set will match. Stop words don’t help, they only subtract.
  const catchesEverything =
    keywords !== undefined &&
    !keywords.some((keyword) => keyword.kind === 'include' || keyword.kind === 'require');

  /** Asks for confirmation while the subscription still catches everything. */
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
      {readOnly && <p className="sources__hint sources__hint--lead">{t.managedBy(readOnlyFor)}</p>}

      {!readOnly && (
        <form
          className="sources__add"
          aria-label={t.formLabel}
          onSubmit={(event) => {
            event.preventDefault();
            const value = input.trim();
            if (value) guard(value, () => add.mutate(value));
          }}
        >
          <TextField
            className="sources__input"
            label={t.inputLabel}
            hideLabel
            size="lg"
            placeholder={t.placeholder}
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
            {add.isPending ? t.checking : t.add}
          </Button>
        </form>
      )}
      {!readOnly && <p className="sources__hint">{t.publicOnly}</p>}

      {error && (
        <Note tone="danger" className="sources__note">
          {error}
        </Note>
      )}

      {pending && (
        <Note
          className="sources__note"
          title={t.noKeywordsTitle}
          actions={
            <>
              <Button
                variant="accent"
                to={`/subscriptions/${subscriptionId}/keywords`}
                onClick={() => setPending(null)}
              >
                {t.setKeywordsFirst}
              </Button>
              <Button
                onClick={() => {
                  pending.run();
                  setPending(null);
                }}
              >
                {t.addAnyway}
              </Button>
              <Button variant="text" onClick={() => setPending(null)}>
                {t.cancel}
              </Button>
            </>
          }
        >
          {t.catchesEverything(pending.what)}
          <span className="sources__quiet">{t.intended}</span>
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
          {t.sources}
          <Count value={list.length} variant="soft" />
        </h2>

        {isLoading && <SkeletonRows className="sources__skeleton" label={t.loading} count={3} />}

        {isError && (
          <ErrorState title={t.loadFailed} onRetry={() => void refetch()} retrying={isFetching}>
            {t.noResponse}
          </ErrorState>
        )}

        {sources && list.length === 0 && (
          <EmptyState size="sm" headingLevel={3} title={t.emptyTitle}>
            {readOnly ? t.emptyReadOnly : t.empty}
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
