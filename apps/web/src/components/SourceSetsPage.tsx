import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useText } from '../i18n/locale';
import { SetRow } from './sets/SetRow';
import { Page } from './shell/Page';
import { Button } from './ui/Button';
import { Count } from './ui/Count';
import { EmptyState } from './ui/EmptyState';
import { ErrorState } from './ui/ErrorState';
import { Note } from './ui/Note';
import { SkeletonRows } from './ui/Skeleton';
import { TextField } from './ui/TextField';
import './sets/source-sets-page.css';

const en = {
  title: 'Source sets',
  lead: 'A set is a list of channels that you attach to a subscription as a whole.',
  hint: 'The link stays live: a channel you add to a set later shows up in every subscription that uses the set. You can share your own set so that other members see it.',
  newSet: 'New set',
  nameLabel: 'Set name',
  namePlaceholder: 'Set name, e.g. “second-hand deals”',
  create: 'Create set',
  loading: 'Loading sets…',
  errorTitle: 'Couldn’t load the sets.',
  errorText: 'The server didn’t respond. Check your connection and try again.',
  ownTitle: 'My sets',
  emptyTitle: 'No sets of your own yet',
  emptyText: 'Create a set to attach many channels to your subscriptions at once.',
  sharedTitle: 'Sets shared by members',
  sharedHint:
    'Their authors manage what is in them. Attach them to subscriptions like your own, on the “Sources” tab.',
};
const ru: typeof en = {
  title: 'Наборы источников',
  lead: 'Набор — список каналов, который подключается к подписке целиком.',
  hint: 'Связь живая: канал, добавленный в набор позже, сам появится во всех подписках, где этот набор используется. Свой набор можно сделать общим — тогда его увидят остальные участники.',
  newSet: 'Новый набор',
  nameLabel: 'Название набора',
  namePlaceholder: 'Название набора, например «б/у товары»',
  create: 'Создать набор',
  loading: 'Загружаю наборы…',
  errorTitle: 'Не удалось загрузить наборы.',
  errorText: 'Сервер не ответил. Проверьте соединение и повторите попытку.',
  ownTitle: 'Мои наборы',
  emptyTitle: 'Своих наборов пока нет',
  emptyText: 'Создайте набор, чтобы подключать сразу много каналов к подпискам.',
  sharedTitle: 'Общие наборы участников',
  sharedHint:
    'Их состав правит автор. Подключаются к подпискам так же, как свои — на вкладке «Источники».',
};
const sourceSetsText = { en, ru };

/**
 * Source sets: named lists of channels attached to subscriptions by a live link.
 * A source added to a set appears in every subscription that uses the set.
 */
export function SourceSetsPage(): JSX.Element {
  const [name, setName] = useState('');
  const t = useText(sourceSetsText);
  const queryClient = useQueryClient();

  const {
    data: sets,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({ queryKey: ['source-sets'], queryFn: api.sourceSets });

  const own = (sets ?? []).filter((set) => set.is_own === 1);
  const shared = (sets ?? []).filter((set) => set.is_own === 0);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['source-sets'] });
    void queryClient.invalidateQueries({ queryKey: ['sources'] });
  };

  const create = useMutation({
    mutationFn: (value: string) => api.createSourceSet(value),
    onSuccess: () => {
      setName('');
      refresh();
    },
  });

  return (
    <Page title={t.title} lead={t.lead}>
      <p className="sets__hint">{t.hint}</p>

      <form
        className="sets__create"
        aria-label={t.newSet}
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <TextField
          className="sets__input"
          label={t.nameLabel}
          hideLabel
          size="lg"
          placeholder={t.namePlaceholder}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          type="submit"
          variant="accent"
          className="sets__submit"
          disabled={create.isPending || !name.trim()}
          aria-busy={create.isPending || undefined}
        >
          {t.create}
        </Button>
      </form>

      {create.error && (
        <Note tone="danger" className="sets__note">
          {create.error.message}
        </Note>
      )}

      {isLoading && <SkeletonRows className="sets__skeleton" label={t.loading} count={3} />}

      {isError && (
        <ErrorState title={t.errorTitle} onRetry={() => void refetch()} retrying={isFetching}>
          {t.errorText}
        </ErrorState>
      )}

      {sets && (
        <section className="sets__section" aria-labelledby="sets-own">
          <h2 className="sets__heading" id="sets-own">
            {t.ownTitle}
            <Count value={own.length} variant="soft" />
          </h2>
          {own.length === 0 ? (
            <EmptyState size="sm" headingLevel={3} title={t.emptyTitle}>
              {t.emptyText}
            </EmptyState>
          ) : (
            <ul className="ui-disclosure-list">
              {own.map((set) => (
                <li key={set.id}>
                  <SetRow set={set} onChange={refresh} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {shared.length > 0 && (
        <section className="sets__section" aria-labelledby="sets-shared">
          <h2 className="sets__heading" id="sets-shared">
            {t.sharedTitle}
            <Count value={shared.length} variant="soft" />
          </h2>
          <p className="sets__hint sets__hint--section">{t.sharedHint}</p>
          <ul className="ui-disclosure-list">
            {shared.map((set) => (
              <li key={set.id}>
                <SetRow set={set} onChange={refresh} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
