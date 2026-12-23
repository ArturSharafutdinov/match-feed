import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useText } from '../i18n/locale';
import { Chip } from './ui/Chip';
import { Note } from './ui/Note';
import { Select } from './ui/Select';
import './sources/attached-sets.css';

const en = {
  heading: 'Source sets',
  hintReadOnly:
    'Sources from an attached set join the subscription automatically and follow its changes.',
  hint: 'Sources from an attached set are added here automatically and follow its changes. The list also includes other members’ shared sets.',
  detach: (name: string) => `Detach the “${name}” set`,
  none: 'No sets attached yet.',
  attachLabel: 'Attach a set',
  attachOption: 'Attach a set…',
  byOwner: (owner: string | null) => ` — by ${owner ?? 'another member'}`,
};

const ru: typeof en = {
  heading: 'Наборы источников',
  hintReadOnly:
    'Источники из подключённого набора попадают в подписку сами и обновляются вслед за ним.',
  hint: 'Источники из подключённого набора добавляются сюда сами и обновляются вслед за ним. В списке есть и общие наборы других участников.',
  detach: (name) => `Отключить набор «${name}»`,
  none: 'Пока ни один набор не подключён.',
  attachLabel: 'Подключить набор',
  attachOption: 'Подключить набор…',
  byOwner: (owner) => ` — от ${owner ?? 'участника'}`,
};

const attachedSetsText = { en, ru };

/**
 * Source sets attached to a subscription. The link is live, so this lists sets rather than sources:
 * their contents are edited on the source sets page.
 */
export function AttachedSets({
  subscriptionId,
  onChange,
  guard,
  readOnly = false,
}: {
  subscriptionId: number;
  onChange: () => void;
  /** Confirms an addition while the subscription has no keywords yet. */
  guard: (what: string, run: () => void) => void;
  /** Someone else’s subscription: sets are visible but can’t be attached or detached. */
  readOnly?: boolean;
}): JSX.Element | null {
  const queryClient = useQueryClient();
  const t = useText(attachedSetsText);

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

  // Someone else’s subscription shows only what is attached; with no sets at all, no section.
  if (readOnly ? attachedList.length === 0 : (all ?? []).length === 0) return null;

  const failure = attach.error ?? detach.error;

  return (
    <section className="attached-sets" aria-labelledby="attached-sets-heading">
      <h2 className="attached-sets__heading" id="attached-sets-heading">
        {t.heading}
      </h2>
      <p className="attached-sets__hint">{readOnly ? t.hintReadOnly : t.hint}</p>

      <ul className="attached-sets__list">
        {attachedList.map((set) => (
          <li key={set.id}>
            {readOnly ? (
              <Chip>{set.name}</Chip>
            ) : (
              <Chip onRemove={() => detach.mutate(set.id)} removeLabel={t.detach(set.name)}>
                {set.name}
              </Chip>
            )}
          </li>
        ))}
        {attachedList.length === 0 && <li className="attached-sets__none">{t.none}</li>}
        {!readOnly && available.length > 0 && (
          <li className="attached-sets__pick">
            <Select
              size="sm"
              hideLabel
              label={t.attachLabel}
              value=""
              disabled={attach.isPending}
              onChange={(event) => {
                const value = Number(event.target.value);
                const chosen = available.find((set) => set.id === value);
                if (chosen) guard(chosen.name, () => attach.mutate(value));
              }}
            >
              <option value="">{t.attachOption}</option>
              {available.map((set) => (
                <option key={set.id} value={set.id}>
                  {set.name} ({set.source_count}){set.is_own === 0 && t.byOwner(set.owner_name)}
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
