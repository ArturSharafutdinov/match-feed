import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useText } from '../i18n/locale';
import { InviteRow } from './access/InviteRow';
import { Page } from './shell/Page';
import { Avatar } from './ui/Avatar';
import { Button } from './ui/Button';
import { Count } from './ui/Count';
import { Note } from './ui/Note';
import { Pill } from './ui/Pill';
import { SkeletonRows } from './ui/Skeleton';
import './access/access-page.css';

const en = {
  title: 'Access',
  lead: 'Who can use the app.',
  create: 'Create invite',
  loading: 'Loading access…',
  adminOnly: 'Only an administrator can open this section.',
  hint: 'An invite lasts a week and works once. Everyone shares one reader account, so there is no open sign-up.',
  stepCreate: 'Create an invite and send the link to the person.',
  stepOpen: 'They open it, and the bot creates their account.',
  stepSignIn: (command: ReactNode) => (
    <>Then they open the app and send the code on the screen to the bot: {command}.</>
  ),
  command: '/login code',
  activeTitle: 'Active invites',
  noneActive: 'No active invites.',
  usersTitle: 'Users',
  userName: (id: number) => `User ${id}`,
  admin: 'admin',
  noTelegram: 'no Telegram',
};
const ru: typeof en = {
  title: 'Доступ',
  lead: 'Кто может пользоваться приложением.',
  create: 'Создать приглашение',
  loading: 'Загружаю доступ…',
  adminOnly: 'Раздел доступен только администратору.',
  hint: 'Приглашение действует неделю и срабатывает один раз. Все пользователи делят один аккаунт-парсер, поэтому открытой регистрации нет.',
  stepCreate: 'Создайте приглашение и передайте человеку ссылку.',
  stepOpen: 'Он открывает её — бот заводит аккаунт.',
  stepSignIn: (command) => (
    <>Дальше вход в приложение: код со страницы входа он отправляет боту командой {command}.</>
  ),
  command: '/login код',
  activeTitle: 'Активные приглашения',
  noneActive: 'Активных приглашений нет.',
  usersTitle: 'Пользователи',
  userName: (id) => `Пользователь ${id}`,
  admin: 'администратор',
  noTelegram: 'без телеграма',
};
const invitesText = { en, ru };

/** Access management: invites and the user list. Admin only. */
export function InvitesPage(): JSX.Element {
  const t = useText(invitesText);
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['invites'], queryFn: api.invites });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['invites'] });
  const create = useMutation({ mutationFn: api.createInvite, onSuccess: refresh });

  const active = (data?.invites ?? []).filter((invite) => !invite.used_by);
  const users = data?.users ?? [];

  return (
    <Page
      title={t.title}
      lead={t.lead}
      actions={
        !error && (
          <Button
            variant="accent"
            onClick={() => create.mutate()}
            disabled={create.isPending}
            aria-busy={create.isPending || undefined}
          >
            {t.create}
          </Button>
        )
      }
    >
      {isLoading && <SkeletonRows className="access__skeleton" label={t.loading} count={3} />}

      {error && <Note>{t.adminOnly}</Note>}

      {data && (
        <>
          <p className="access__hint">{t.hint}</p>

          <ol className="access__steps">
            <li>
              <span>{t.stepCreate}</span>
            </li>
            <li>
              <span>{t.stepOpen}</span>
            </li>
            <li>
              <span>{t.stepSignIn(<code>{t.command}</code>)}</span>
            </li>
          </ol>

          {create.error && (
            <Note tone="danger" className="access__note">
              {create.error.message}
            </Note>
          )}

          <section className="access__section" aria-labelledby="access-invites">
            <h2 className="access__heading" id="access-invites">
              {t.activeTitle}
              <Count value={active.length} variant="soft" />
            </h2>
            {active.length === 0 ? (
              <p className="access__none">{t.noneActive}</p>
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
              {t.usersTitle}
              <Count value={users.length} variant="soft" />
            </h2>
            <ul className="access__list">
              {users.map((user) => {
                const name = user.name ?? t.userName(user.id);
                return (
                  <li key={user.id} className="access__user">
                    <Avatar name={name} size="sm" />
                    <span className="access__user-name">{name}</span>
                    {user.isAdmin && <Pill variant="soft">{t.admin}</Pill>}
                    {!user.telegramLinked && <Pill variant="outline">{t.noTelegram}</Pill>}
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
