import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Member } from '../../api';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Note } from '../ui/Note';
import { Select } from '../ui/Select';
import { SkeletonRows } from '../ui/Skeleton';
import './members-panel.css';

const JOINED = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });

/**
 * Участники своей подписки. Владелец решает, кто получает её как свою:
 * человек читает ленту, видит источники и слова, настраивает свои уведомления,
 * но ничего общего менять не может.
 */
export function MembersPanel({
  subscriptionId,
  subscriptionName,
}: {
  subscriptionId: number;
  subscriptionName: string;
}): JSX.Element {
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState('');
  const [removing, setRemoving] = useState<Member | null>(null);

  const members = useQuery({
    queryKey: ['members', subscriptionId],
    queryFn: () => api.members(subscriptionId),
  });
  const directory = useQuery({ queryKey: ['users'], queryFn: api.users });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['members', subscriptionId] });
    // Число участников показывается в шапке подписки и в предупреждении при удалении.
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
        Участники
      </h2>
      <p className="settings__hint">
        Участник получает подписку как свою: читает ленту, видит источники и слова, сам выбирает,
        как и когда получать уведомления. Менять подписку он не может.
      </p>

      {members.isLoading && (
        <SkeletonRows className="members__skeleton" label="Загружаю участников…" count={2} />
      )}

      {members.isError && (
        <Note
          tone="danger"
          className="members__note"
          title="Не удалось загрузить участников."
          actions={
            <Button
              variant="accent"
              onClick={() => void members.refetch()}
              disabled={members.isFetching}
            >
              Повторить
            </Button>
          }
        >
          Сервер не ответил. Проверьте соединение и повторите попытку.
        </Note>
      )}

      {members.data && list.length === 0 && (
        <p className="members__none">Пока подпиской пользуетесь только вы.</p>
      )}

      {list.length > 0 && (
        <ul className="members__list">
          {list.map((member) => {
            const name = member.name ?? `Пользователь ${member.user_id}`;
            return (
              <li key={member.user_id} className="members__item">
                <Avatar name={name} />
                <span className="members__text">
                  <b className="members__name">{name}</b>
                  <span className="members__since">
                    с {JOINED.format(new Date(member.joined_at * 1000))}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="text"
                  aria-label={`Убрать доступ: ${name}`}
                  onClick={() => setRemoving(member)}
                >
                  Убрать доступ
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {candidates.length > 0 ? (
        <form className="members__add" onSubmit={submit} aria-label="Добавить участника">
          <Select
            className="members__pick"
            label="Кого добавить"
            hideLabel
            value={chosen}
            disabled={add.isPending}
            onChange={(event) => setChosen(event.target.value)}
          >
            <option value="">Выберите человека…</option>
            {candidates.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name ?? `Пользователь ${user.id}`}
              </option>
            ))}
          </Select>
          <Button
            type="submit"
            variant="accent"
            disabled={!chosen || add.isPending}
            aria-busy={add.isPending || undefined}
          >
            Добавить
          </Button>
        </form>
      ) : (
        directory.data && (
          <p className="members__none">
            {list.length > 0
              ? 'Все, кто вошёл в приложение, уже добавлены.'
              : 'Других пользователей пока нет. Позвать человека можно на странице «Доступ».'}
          </p>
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
        title="Убрать доступ?"
        confirmLabel="Убрать доступ"
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.user_id)}
        onCancel={() => setRemoving(null)}
      >
        {removing?.name ?? 'Участник'} перестанет получать подписку «{subscriptionName}»: пропадут
        лента и уведомления. Вернуть доступ можно, добавив человека снова, но непрочитанное для него
        начнётся с чистого листа.
      </ConfirmDialog>
    </section>
  );
}
