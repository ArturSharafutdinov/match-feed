import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type SourceSet } from '../../api';
import { pluralRu } from '../../i18n/plural';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Disclosure } from '../ui/Disclosure';
import { Note } from '../ui/Note';
import { Pill } from '../ui/Pill';
import { Switch } from '../ui/Switch';
import './set-row.css';

const SOURCE_FORMS: [string, string, string] = ['источник', 'источника', 'источников'];
const SUBSCRIPTION_FORMS: [string, string, string] = ['подписке', 'подписках', 'подписках'];

type Dialog = 'unpublish' | 'delete';

/** Ряд набора: счётчики и публикация на виду, состав и удаление внутри. */
export function SetRow({ set, onChange }: { set: SourceSet; onChange: () => void }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const queryClient = useQueryClient();
  const mine = set.is_own === 1;

  const { data: inSet, isLoading } = useQuery({
    queryKey: ['set-sources', set.id],
    queryFn: () => api.sourcesInSet(set.id),
    enabled: open,
  });

  const { data: known } = useQuery({
    queryKey: ['all-sources'],
    queryFn: api.allSources,
    enabled: open && mine,
  });

  // Все действия устроены одинаково: выполнить запрос, обновить списки, показать сбой плашкой.
  const act = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => {
      setDialog(null);
      void queryClient.invalidateQueries({ queryKey: ['set-sources', set.id] });
      onChange();
    },
    onError: () => setDialog(null),
  });

  const members = inSet ?? [];
  const inSetIds = new Set(members.map((source) => source.id));
  const available = mine ? (known ?? []).filter((source) => !inSetIds.has(source.id)) : [];

  const publish = (next: boolean) =>
    act.mutate(() => api.updateSourceSet(set.id, { is_shared: next }));

  const deleteText = [
    `Набор «${set.name}» удалится.`,
    set.subscription_count > 0 ? `Он подключён к подпискам: ${set.subscription_count}.` : '',
    set.used_by_others > 0 ? `Его также подключили другие участники (${set.used_by_others}).` : '',
    'Сами источники останутся.',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Disclosure
      className="set-row"
      open={open}
      onOpenChange={setOpen}
      header={
        <span className="set-row__id">
          <Avatar name={set.name} />
          <span className="set-row__text">
            <b className="set-row__name">{set.name}</b>
            <span className="set-row__meta">
              <span>
                {set.source_count} {pluralRu(set.source_count, SOURCE_FORMS)}
                {set.subscription_count > 0 &&
                  `, в ${set.subscription_count} ${pluralRu(set.subscription_count, SUBSCRIPTION_FORMS)}`}
              </span>
              {!mine && <Pill>от {set.owner_name ?? 'другого участника'}</Pill>}
              {mine && set.is_shared === 1 && <Pill variant="soft">общий</Pill>}
            </span>
          </span>
        </span>
      }
      aside={
        mine && (
          <Switch
            checked={set.is_shared === 1}
            busy={act.isPending}
            disabled={act.isPending}
            label="общий"
            accessibleName={`Набор «${set.name}»: общий`}
            onChange={(next) =>
              !next && set.used_by_others > 0 ? setDialog('unpublish') : publish(next)
            }
          />
        )
      }
    >
      {mine && set.is_shared === 1 && (
        <p className="set-row__line">
          Набор виден всем участникам. Они могут подключить его к своим подпискам, но менять состав
          можете только вы — ваши изменения доезжают до них сами.
          {set.used_by_others > 0 && ` Сейчас подключён у других: ${set.used_by_others}.`}
        </p>
      )}

      {act.error && (
        <Note tone="danger" className="set-row__note">
          {act.error.message}
        </Note>
      )}

      <h3 className="set-row__title">Состав</h3>
      <div aria-live="polite">
        {isLoading && <p className="set-row__status">Загружаю состав…</p>}
      </div>
      {inSet && members.length === 0 && <p className="set-row__status">Набор пуст.</p>}
      {members.length > 0 && (
        <ul className="set-row__list">
          {members.map((source) => {
            const name = source.title ?? source.input;
            return (
              <li key={source.id} className="set-row__item">
                <span className="set-row__source">{name}</span>
                {mine && (
                  <Button
                    variant="text"
                    size="sm"
                    disabled={act.isPending}
                    aria-label={`Убрать «${name}» из набора`}
                    onClick={() => act.mutate(() => api.removeFromSet(set.id, source.id))}
                  >
                    Убрать
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {available.length > 0 && (
        <>
          <h3 className="set-row__title set-row__title--next">Добавить в набор</h3>
          <ul className="set-row__list">
            {available.map((source) => {
              const name = source.title ?? source.input;
              return (
                <li key={source.id} className="set-row__item">
                  <span className="set-row__source">{name}</span>
                  <Button
                    size="sm"
                    disabled={act.isPending}
                    aria-label={`Добавить «${name}» в набор`}
                    onClick={() => act.mutate(() => api.addToSet(set.id, source.id))}
                  >
                    Добавить
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {mine && (
        <button
          type="button"
          className="set-row__delete"
          disabled={act.isPending}
          onClick={() => setDialog('delete')}
        >
          Удалить набор
        </button>
      )}

      <ConfirmDialog
        open={dialog === 'unpublish'}
        title="Снять публикацию с набора?"
        confirmLabel="Снять публикацию"
        busy={act.isPending}
        onConfirm={() => publish(false)}
        onCancel={() => setDialog(null)}
      >
        Набор «{set.name}» подключён у других участников ({set.used_by_others}). Снятие публикации
        разорвёт связь: новые источники им больше не прилетят, но уже добавленные останутся в их
        подписках.
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'delete'}
        tone="danger"
        title="Удалить набор?"
        confirmLabel="Удалить набор"
        busy={act.isPending}
        onConfirm={() => act.mutate(() => api.deleteSourceSet(set.id))}
        onCancel={() => setDialog(null)}
      >
        {deleteText}
      </ConfirmDialog>
    </Disclosure>
  );
}
