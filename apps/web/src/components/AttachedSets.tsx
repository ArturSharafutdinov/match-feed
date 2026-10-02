import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';

/**
 * Наборы, подключённые к подписке. Связь живая, поэтому здесь не список
 * источников, а список наборов: их состав меняется в разделе «Наборы».
 */
export function AttachedSets({
  subscriptionId,
  onChange,
  guard,
}: {
  subscriptionId: number;
  onChange: () => void;
  /** Подтверждение перед добавлением, когда у подписки ещё нет ключевых слов. */
  guard: (what: string, run: () => void) => void;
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

  const attachedIds = new Set((attached ?? []).map((set) => set.id));
  const available = (all ?? []).filter((set) => !attachedIds.has(set.id));

  if ((all ?? []).length === 0) return null;

  return (
    <div style={{ marginTop: 18 }}>
      <h4 style={{ margin: '0 0 6px' }}>Наборы источников</h4>
      <p className="hint" style={{ marginTop: 0 }}>
        Источники из подключённого набора добавляются сюда сами и обновляются вслед за ним.
        В списке есть и общие наборы других участников.
      </p>

      <div className="chips">
        {(attached ?? []).map((set) => (
          <span className="chip" key={set.id}>
            {set.name}
            <button
              title="Отключить"
              onClick={() => void api.detachSet(subscriptionId, set.id).then(refresh)}
            >
              ×
            </button>
          </span>
        ))}
        {(attached ?? []).length === 0 && <span className="hint">не подключено</span>}
      </div>

      {available.length > 0 && (
        <div className="row">
          <select
            defaultValue=""
            onChange={(event) => {
              const value = Number(event.target.value);
              const chosen = available.find((set) => set.id === value);
              if (chosen) guard(chosen.name, () => attach.mutate(value));
              event.target.value = '';
            }}
          >
            <option value="">Подключить набор…</option>
            {available.map((set) => (
              <option key={set.id} value={set.id}>
                {set.name} ({set.source_count})
                {set.is_own === 0 && ` — от ${set.owner_name ?? 'участника'}`}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
