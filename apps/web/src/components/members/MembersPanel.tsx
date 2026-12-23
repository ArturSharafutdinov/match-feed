import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Member } from '../../api';
import { useText } from '../../i18n/locale';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Note } from '../ui/Note';
import { Select } from '../ui/Select';
import { SkeletonRows } from '../ui/Skeleton';
import { membersText } from './MembersPanel.text';
import './members-panel.css';

/**
 * Members of your own subscription. The owner decides who gets it as their own: a member reads the
 * feed, sees sources and keywords and sets their own notifications, but changes nothing shared.
 */
export function MembersPanel({
  subscriptionId,
  subscriptionName,
}: {
  subscriptionId: number;
  subscriptionName: string;
}): JSX.Element {
  const queryClient = useQueryClient();
  const t = useText(membersText);
  const [chosen, setChosen] = useState('');
  const [removing, setRemoving] = useState<Member | null>(null);

  const members = useQuery({
    queryKey: ['members', subscriptionId],
    queryFn: () => api.members(subscriptionId),
  });
  const directory = useQuery({ queryKey: ['users'], queryFn: api.users });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['members', subscriptionId] });
    // The member count is shown in the subscription header and in the deletion warning.
    void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
  };

  const add = useMutation({
    mutationFn: (userId: number) => api.addMember(subscriptionId, userId),
    onSuccess: () => {
      setChosen('');
      refresh();
    },
  });

  const remove = useMutation({
    mutationFn: (userId: number) => api.removeMember(subscriptionId, userId),
    onSuccess: () => {
      setRemoving(null);
      refresh();
    },
    onError: () => setRemoving(null),
  });

  const list = members.data ?? [];
  const taken = new Set(list.map((member) => member.user_id));
  const candidates = (directory.data ?? []).filter((user) => !taken.has(user.id));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (chosen) add.mutate(Number(chosen));
  };

  const failure = add.error ?? remove.error;

  return (
    <section className="settings__section members" aria-labelledby="settings-members">
      <h2 className="settings__heading" id="settings-members">
        {t.heading}
      </h2>
      <p className="settings__hint">{t.hint}</p>

      {members.isLoading && (
        <SkeletonRows className="members__skeleton" label={t.loading} count={2} />
      )}

      {members.isError && (
        <Note
          tone="danger"
          className="members__note"
          title={t.loadFailed}
          actions={
            <Button
              variant="accent"
              onClick={() => void members.refetch()}
              disabled={members.isFetching}
            >
              {t.retry}
            </Button>
          }
        >
          {t.noResponse}
        </Note>
      )}

      {members.data && list.length === 0 && <p className="members__none">{t.onlyYou}</p>}

      {list.length > 0 && (
        <ul className="members__list">
          {list.map((member) => {
            const name = member.name ?? t.unnamed(member.user_id);
            return (
              <li key={member.user_id} className="members__item">
                <Avatar name={name} />
                <span className="members__text">
                  <b className="members__name">{name}</b>
                  <span className="members__since">
                    {t.since(new Date(member.joined_at * 1000))}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="text"
                  aria-label={t.removeAccessFor(name)}
                  onClick={() => setRemoving(member)}
                >
                  {t.removeAccess}
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {candidates.length > 0 ? (
        <form className="members__add" onSubmit={submit} aria-label={t.addForm}>
          <Select
            className="members__pick"
            label={t.pickLabel}
            hideLabel
            value={chosen}
            disabled={add.isPending}
            onChange={(event) => setChosen(event.target.value)}
          >
            <option value="">{t.pickOption}</option>
            {candidates.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name ?? t.unnamed(user.id)}
              </option>
            ))}
          </Select>
          <Button
            type="submit"
            variant="accent"
            disabled={!chosen || add.isPending}
            aria-busy={add.isPending || undefined}
          >
            {t.add}
          </Button>
        </form>
      ) : (
        directory.data && (
          <p className="members__none">{list.length > 0 ? t.allAdded : t.noUsers}</p>
        )
      )}

      {failure && (
        <Note tone="danger" className="members__note">
          {failure.message}
        </Note>
      )}

      <ConfirmDialog
        open={removing !== null}
        tone="danger"
        title={t.confirmTitle}
        confirmLabel={t.removeAccess}
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.user_id)}
        onCancel={() => setRemoving(null)}
      >
        {t.confirmBody(removing?.name ?? null, subscriptionName)}
      </ConfirmDialog>
    </section>
  );
}
