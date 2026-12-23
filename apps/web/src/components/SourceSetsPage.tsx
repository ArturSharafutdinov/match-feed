import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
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

/**
 * Наборы источников: именованные списки каналов, которые подключаются к
 * подпискам живой связью. Источник, добавленный в набор, сам появляется во
 * всех подписках, где набор используется.
 */
export function SourceSetsPage(): JSX.Element {
  const [name, setName] = useState('');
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
    <Page
      title="Наборы источников"
      lead="Набор — список каналов, который подключается к подписке целиком."
    >
      <p className="sets__hint">
        Связь живая: канал, добавленный в набор позже, сам появится во всех подписках, где этот
        набор используется. Свой набор можно сделать общим — тогда его увидят остальные участники.
      </p>

      <form
        className="sets__create"
        aria-label="Новый набор"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <TextField
          className="sets__input"
          label="Название набора"
          hideLabel
          size="lg"
          placeholder="Название набора, например «б/у товары»"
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
          Создать набор
        </Button>
      </form>

      {create.error && (
        <Note tone="danger" className="sets__note">
          {create.error.message}
        </Note>
      )}

      {isLoading && <SkeletonRows className="sets__skeleton" label="Загружаю наборы…" count={3} />}

      {isError && (
        <ErrorState
          title="Не удалось загрузить наборы."
          onRetry={() => void refetch()}
          retrying={isFetching}
        >
          Сервер не ответил. Проверьте соединение и повторите попытку.
        </ErrorState>
      )}

      {sets && (
        <section className="sets__section" aria-labelledby="sets-own">
          <h2 className="sets__heading" id="sets-own">
            Мои наборы
            <Count value={own.length} variant="soft" />
          </h2>
          {own.length === 0 ? (
            <EmptyState size="sm" headingLevel={3} title="Своих наборов пока нет">
              Создайте набор, чтобы подключать сразу много каналов к подпискам.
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
            Общие наборы участников
            <Count value={shared.length} variant="soft" />
          </h2>
          <p className="sets__hint sets__hint--section">
            Их состав правит автор. Подключаются к подпискам так же, как свои — на вкладке
            «Источники».
          </p>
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
