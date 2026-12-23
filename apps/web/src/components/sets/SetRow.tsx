import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type SourceSet } from '../../api';
import { useText } from '../../i18n/locale';
import { pluralEn, pluralRu } from '../../i18n/plural';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Disclosure } from '../ui/Disclosure';
import { Note } from '../ui/Note';
import { Pill } from '../ui/Pill';
import { Switch } from '../ui/Switch';
import './set-row.css';

const en = {
  sources: (count: number) => `${count} ${pluralEn(count, 'source', 'sources')}`,
  sourcesInSubscriptions: (sources: number, subscriptions: number) =>
    `${sources} ${pluralEn(sources, 'source', 'sources')}, in ${subscriptions} ${pluralEn(subscriptions, 'subscription', 'subscriptions')}`,
  by: (owner: string | null) => `by ${owner ?? 'another member'}`,
  shared: 'shared',
  sharedName: (name: string) => `Set “${name}”: shared`,
  sharedNote:
    'Every member can see this set. They can attach it to their subscriptions, but only you can change what is in it, and your changes reach them automatically.',
  usedByNow: (count: number) => `Currently attached by others: ${count}.`,
  contents: 'Sources in this set',
  loading: 'Loading sources…',
  empty: 'This set is empty.',
  remove: 'Remove',
  removeName: (name: string) => `Remove “${name}” from the set`,
  addTitle: 'Add to the set',
  add: 'Add',
  addName: (name: string) => `Add “${name}” to the set`,
  deleteSet: 'Delete set',
  unpublishTitle: 'Stop sharing this set?',
  unpublishConfirm: 'Stop sharing',
  unpublishText: (name: string, count: number) =>
    `Other members have attached the set “${name}” (${count}). If you stop sharing it, the link breaks: they won’t get new sources, but the ones already added stay in their subscriptions.`,
  deleteTitle: 'Delete the set?',
  willDelete: (name: string) => `The set “${name}” will be deleted.`,
  attachedTo: (count: number) => `Subscriptions it is attached to: ${count}.`,
  attachedByOthers: (count: number) => `Other members have attached it too (${count}).`,
  sourcesStay: 'The sources themselves stay.',
};
const ru: typeof en = {
  sources: (count) => `${count} ${pluralRu(count, ['источник', 'источника', 'источников'])}`,
  sourcesInSubscriptions: (sources, subscriptions) =>
    `${sources} ${pluralRu(sources, ['источник', 'источника', 'источников'])}, в ${subscriptions} ${pluralRu(subscriptions, ['подписке', 'подписках', 'подписках'])}`,
  by: (owner) => `от ${owner ?? 'другого участника'}`,
  shared: 'общий',
  sharedName: (name) => `Набор «${name}»: общий`,
  sharedNote:
    'Набор виден всем участникам. Они могут подключить его к своим подпискам, но менять состав можете только вы — ваши изменения доезжают до них сами.',
  usedByNow: (count) => `Сейчас подключён у других: ${count}.`,
  contents: 'Состав',
  loading: 'Загружаю состав…',
  empty: 'Набор пуст.',
  remove: 'Убрать',
  removeName: (name) => `Убрать «${name}» из набора`,
  addTitle: 'Добавить в набор',
  add: 'Добавить',
  addName: (name) => `Добавить «${name}» в набор`,
  deleteSet: 'Удалить набор',
  unpublishTitle: 'Снять публикацию с набора?',
  unpublishConfirm: 'Снять публикацию',
  unpublishText: (name, count) =>
    `Набор «${name}» подключён у других участников (${count}). Снятие публикации разорвёт связь: новые источники им больше не прилетят, но уже добавленные останутся в их подписках.`,
  deleteTitle: 'Удалить набор?',
  willDelete: (name) => `Набор «${name}» удалится.`,
  attachedTo: (count) => `Он подключён к подпискам: ${count}.`,
  attachedByOthers: (count) => `Его также подключили другие участники (${count}).`,
  sourcesStay: 'Сами источники останутся.',
};
const setRowText = { en, ru };

type Dialog = 'unpublish' | 'delete';

/** Set row: counts and sharing in sight, contents and deletion inside. */
export function SetRow({ set, onChange }: { set: SourceSet; onChange: () => void }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const queryClient = useQueryClient();
  const t = useText(setRowText);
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

  // Every action works alike: run the request, refresh the lists, show a failure in a note.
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
    t.willDelete(set.name),
    set.subscription_count > 0 ? t.attachedTo(set.subscription_count) : '',
    set.used_by_others > 0 ? t.attachedByOthers(set.used_by_others) : '',
    t.sourcesStay,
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
                {set.subscription_count > 0
                  ? t.sourcesInSubscriptions(set.source_count, set.subscription_count)
                  : t.sources(set.source_count)}
              </span>
              {!mine && <Pill>{t.by(set.owner_name)}</Pill>}
              {mine && set.is_shared === 1 && <Pill variant="soft">{t.shared}</Pill>}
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
            label={t.shared}
            accessibleName={t.sharedName(set.name)}
            onChange={(next) =>
              !next && set.used_by_others > 0 ? setDialog('unpublish') : publish(next)
            }
          />
        )
      }
    >
      {mine && set.is_shared === 1 && (
        <p className="set-row__line">
          {t.sharedNote}
          {set.used_by_others > 0 && ` ${t.usedByNow(set.used_by_others)}`}
        </p>
      )}

      {act.error && (
        <Note tone="danger" className="set-row__note">
          {act.error.message}
        </Note>
      )}

      <h3 className="set-row__title">{t.contents}</h3>
      <div aria-live="polite">{isLoading && <p className="set-row__status">{t.loading}</p>}</div>
      {inSet && members.length === 0 && <p className="set-row__status">{t.empty}</p>}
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
                    aria-label={t.removeName(name)}
                    onClick={() => act.mutate(() => api.removeFromSet(set.id, source.id))}
                  >
                    {t.remove}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {available.length > 0 && (
        <>
          <h3 className="set-row__title set-row__title--next">{t.addTitle}</h3>
          <ul className="set-row__list">
            {available.map((source) => {
              const name = source.title ?? source.input;
              return (
                <li key={source.id} className="set-row__item">
                  <span className="set-row__source">{name}</span>
                  <Button
                    size="sm"
                    disabled={act.isPending}
                    aria-label={t.addName(name)}
                    onClick={() => act.mutate(() => api.addToSet(set.id, source.id))}
                  >
                    {t.add}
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
          {t.deleteSet}
        </button>
      )}

      <ConfirmDialog
        open={dialog === 'unpublish'}
        title={t.unpublishTitle}
        confirmLabel={t.unpublishConfirm}
        busy={act.isPending}
        onConfirm={() => publish(false)}
        onCancel={() => setDialog(null)}
      >
        {t.unpublishText(set.name, set.used_by_others)}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'delete'}
        tone="danger"
        title={t.deleteTitle}
        confirmLabel={t.deleteSet}
        busy={act.isPending}
        onConfirm={() => act.mutate(() => api.deleteSourceSet(set.id))}
        onCancel={() => setDialog(null)}
      >
        {deleteText}
      </ConfirmDialog>
    </Disclosure>
  );
}
