import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type SourceSet } from '../api';
import { plural } from '../format';

/**
 * Наборы источников: именованные списки каналов, которые подключаются к
 * подпискам живой связью. Источник, добавленный в набор, сам появляется во
 * всех подписках, где набор используется.
 */
export function SourceSetsPage(): JSX.Element {
  const [name, setName] = useState('');
  const queryClient = useQueryClient();

  const { data: sets } = useQuery({ queryKey: ['source-sets'], queryFn: api.sourceSets });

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
    <>
      <header>
        <h2>Наборы источников</h2>
      </header>

      <p className="hint">
        Набор — список каналов, который подключается к подписке целиком. Связь живая: канал,
        добавленный в набор позже, сам появится во всех подписках, где этот набор используется.
      </p>

      <form
        className="row"
        style={{ margin: '16px 0' }}
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <input
          placeholder="Название набора, например «б/у товары»"
          value={name}
          onChange={(event) => setName(event.target.value)}
          style={{ flex: 1, minWidth: 240 }}
        />
        <button className="primary" type="submit" disabled={create.isPending}>
          Создать
        </button>
      </form>

      {(sets ?? []).length === 0 && <p className="empty">Наборов пока нет</p>}
      {(sets ?? []).map((set) => (
        <SetCard key={set.id} set={set} onChange={refresh} />
      ))}
    </>
  );
}

function SetCard({ set, onChange }: { set: SourceSet; onChange: () => void }): JSX.Element {
  const [open, setOpen] = useState(false);

  const { data: inSet } = useQuery({
    queryKey: ['set-sources', set.id],
    queryFn: () => api.sourcesInSet(set.id),
    enabled: open,
  });

  const { data: known } = useQuery({
    queryKey: ['all-sources'],
    queryFn: api.allSources,
    enabled: open,
  });

  const refreshAll = () => {
    void onChange();
    setOpen(true);
  };

  const inSetIds = new Set((inSet ?? []).map((source) => source.id));
  const available = (known ?? []).filter((source) => !inSetIds.has(source.id));

  return (
    <div className="card">
      <div className="row">
        <strong style={{ flex: 1 }}>{set.name}</strong>
        <span className="hint">
          {set.source_count} {plural(set.source_count, ['источник', 'источника', 'источников'])}
          {set.subscription_count > 0 &&
            ` · в ${set.subscription_count} ${plural(set.subscription_count, ['подписке', 'подписках', 'подписках'])}`}
        </span>
        <button onClick={() => setOpen(!open)}>{open ? 'Свернуть' : 'Состав'}</button>
        <button
          className="ghost"
          onClick={() => {
            const used = set.subscription_count > 0 ? ` Он используется в ${set.subscription_count}.` : '';
            if (!confirm(`Удалить набор «${set.name}»?${used} Сами источники останутся.`)) return;
            void api.deleteSourceSet(set.id).then(onChange);
          }}
        >
          Удалить
        </button>
      </div>

      {open && (
        <div style={{ marginTop: 12 }}>
          {(inSet ?? []).length === 0 && <p className="hint">Набор пуст</p>}
          {(inSet ?? []).map((source) => (
            <div className="row" key={source.id} style={{ marginTop: 6 }}>
              <span style={{ flex: 1 }}>{source.title ?? source.input}</span>
              <button
                className="ghost"
                onClick={() => void api.removeFromSet(set.id, source.id).then(refreshAll)}
              >
                Убрать
              </button>
            </div>
          ))}

          {available.length > 0 && (
            <>
              <p className="hint" style={{ marginTop: 14 }}>Добавить в набор:</p>
              {available.map((source) => (
                <div className="row" key={source.id} style={{ marginTop: 6 }}>
                  <span style={{ flex: 1 }}>{source.title ?? source.input}</span>
                  <button onClick={() => void api.addToSet(set.id, source.id).then(refreshAll)}>
                    Добавить
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
