import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Chip } from './ui/Chip';
import { Note } from './ui/Note';
import { Select } from './ui/Select';
import './sources/attached-sets.css';

/**
 * Наборы, подключённые к подписке. Связь живая, поэтому здесь не список
 * источников, а список наборов: их состав меняется в разделе «Наборы».
 */
export function AttachedSets({
  subscriptionId,
  onChange,
  guard,
  readOnly = false,
}: {
  subscriptionId: number;
  onChange: () => void;
  /** Подтверждение перед добавлением, когда у подписки ещё нет ключевых слов. */
  guard: (what: string, run: () => void) => void;
  /** Чужая подписка: наборы видны, но подключать и отключать их нельзя. */
  readOnly?: boolean;
}): JSX.Element | null {
  const queryClient = useQueryClient();

  const { data: attached } = useQuery({
    queryKey: ['attached-sets', subscriptionId],
    queryFn: () => api.setsOfSubscription(subscriptionId),
  });
  const { data: all } = useQuery({ queryKey: ['source-sets'], queryFn: api.sourceSets });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['attached-sets', subscriptionId] });
    void queryClient.invalidateQueries({ queryKey: ['source-sets'] });
    onChange();
  };

  const attach = useMutation({
    mutationFn: (setId: number) => api.attachSet(subscriptionId, setId),
    onSuccess: refresh,
  });
  const detach = useMutation({
    mutationFn: (setId: number) => api.detachSet(subscriptionId, setId),
    onSuccess: refresh,
  });

  const attachedList = attached ?? [];
  const attachedIds = new Set(attachedList.map((set) => set.id));
  const available = (all ?? []).filter((set) => !attachedIds.has(set.id));

  // У чужой подписки показываем только то, что уже подключено; без наборов раздел не нужен вовсе.
  if (readOnly ? attachedList.length === 0 : (all ?? []).length === 0) return null;

  const failure = attach.error ?? detach.error;

  return (
    <section className="attached-sets" aria-labelledby="attached-sets-heading">
      <h2 className="attached-sets__heading" id="attached-sets-heading">
        Наборы источников
      </h2>
      <p className="attached-sets__hint">
        {readOnly
          ? 'Источники из подключённого набора попадают в подписку сами и обновляются вслед за ним.'
          : 'Источники из подключённого набора добавляются сюда сами и обновляются вслед за ним. В списке есть и общие наборы других участников.'}
      </p>

      <ul className="attached-sets__list">
        {attachedList.map((set) => (
          <li key={set.id}>
            {readOnly ? (
              <Chip>{set.name}</Chip>
            ) : (
              <Chip
                onRemove={() => detach.mutate(set.id)}
                removeLabel={`Отключить набор «${set.name}»`}
              >
                {set.name}
              </Chip>
            )}
          </li>
        ))}
        {attachedList.length === 0 && (
          <li className="attached-sets__none">Пока ни один набор не подключён.</li>
        )}
        {!readOnly && available.length > 0 && (
          <li className="attached-sets__pick">
            <Select
              size="sm"
              hideLabel
              label="Подключить набор"
              value=""
              disabled={attach.isPending}
              onChange={(event) => {
                const value = Number(event.target.value);
                const chosen = available.find((set) => set.id === value);
                if (chosen) guard(chosen.name, () => attach.mutate(value));
              }}
            >
              <option value="">Подключить набор…</option>
              {available.map((set) => (
                <option key={set.id} value={set.id}>
                  {set.name} ({set.source_count})
                  {set.is_own === 0 && ` — от ${set.owner_name ?? 'участника'}`}
                </option>
              ))}
            </Select>
          </li>
        )}
      </ul>

      {failure && (
        <Note tone="danger" className="attached-sets__error">
          {failure.message}
        </Note>
      )}
    </section>
  );
}
