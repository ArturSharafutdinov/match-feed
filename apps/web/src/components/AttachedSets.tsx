import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';

/**
 * Наборы, подключённые к подписке. Связь живая, поэтому здесь не список
 * источников, а список наборов: их состав меняется в разделе «Наборы».
 */
export function AttachedSets({
  subscriptionId,
  onChange,
}: {
  subscriptionId: number;
  onChange: () => void;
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
              if (value) attach.mutate(value);
              event.target.value = '';
            }}
          >
            <option value="">Подключить набор…</option>
            {available.map((set) => (
              <option key={set.id} value={set.id}>
                {set.name} ({set.source_count})
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
