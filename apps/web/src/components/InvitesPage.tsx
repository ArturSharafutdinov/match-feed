import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { InviteRow } from './access/InviteRow';
import { Page } from './shell/Page';
import { Avatar } from './ui/Avatar';
import { Button } from './ui/Button';
import { Count } from './ui/Count';
import { Note } from './ui/Note';
import { Pill } from './ui/Pill';
import { SkeletonRows } from './ui/Skeleton';
import './access/access-page.css';

/** Управление доступом: приглашения и список пользователей. Только для админа. */
export function InvitesPage(): JSX.Element {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['invites'], queryFn: api.invites });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['invites'] });
  const create = useMutation({ mutationFn: api.createInvite, onSuccess: refresh });

  const active = (data?.invites ?? []).filter((invite) => !invite.used_by);
  const users = data?.users ?? [];

  return (
    <Page
      title="Доступ"
      lead="Кто может пользоваться приложением."
      actions={
        !error && (
          <Button
            variant="accent"
            onClick={() => create.mutate()}
            disabled={create.isPending}
            aria-busy={create.isPending || undefined}
          >
            Создать приглашение
          </Button>
        )
      }
    >
      {isLoading && (
        <SkeletonRows className="access__skeleton" label="Загружаю доступ…" count={3} />
      )}

      {error && <Note>Раздел доступен только администратору.</Note>}

      {data && (
        <>
          <p className="access__hint">
            Приглашение действует неделю и срабатывает один раз. Все пользователи делят один
            аккаунт-парсер, поэтому открытой регистрации нет.
          </p>

          <ol className="access__steps">
            <li>
              <span>Создайте приглашение и передайте человеку ссылку.</span>
            </li>
            <li>
              <span>Он открывает её — бот заводит аккаунт.</span>
            </li>
            <li>
              <span>
                Дальше вход в приложение: кнопка «Войти», а показанный код он отправляет боту
                командой <code>/login код</code>.
              </span>
            </li>
          </ol>

          {create.error && (
            <Note tone="danger" className="access__note">
              {create.error.message}
            </Note>
          )}

          <section className="access__section" aria-labelledby="access-invites">
            <h2 className="access__heading" id="access-invites">
              Активные приглашения
              <Count value={active.length} variant="soft" />
            </h2>
            {active.length === 0 ? (
              <p className="access__none">Активных приглашений нет.</p>
            ) : (
              <ul className="access__list">
                {active.map((invite) => (
                  <li key={invite.code}>
                    <InviteRow invite={invite} onRevoke={refresh} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="access__section" aria-labelledby="access-users">
            <h2 className="access__heading" id="access-users">
              Пользователи
              <Count value={users.length} variant="soft" />
            </h2>
            <ul className="access__list">
              {users.map((user) => {
                const name = user.name ?? `Пользователь ${user.id}`;
                return (
                  <li key={user.id} className="access__user">
                    <Avatar name={name} size="sm" />
                    <span className="access__user-name">{name}</span>
                    {user.isAdmin && <Pill variant="soft">администратор</Pill>}
                    {!user.telegramLinked && <Pill variant="outline">без телеграма</Pill>}
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </Page>
  );
}
