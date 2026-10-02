import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Invite } from '../api';

/** Управление доступом: приглашения и список пользователей. Только для админа. */
export function InvitesPage(): JSX.Element {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['invites'], queryFn: api.invites });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['invites'] });
  const create = useMutation({ mutationFn: api.createInvite, onSuccess: refresh });

  if (isLoading) return <p className="empty">Загрузка…</p>;
  if (error) return <p className="empty">Раздел доступен только администратору</p>;

  const active = (data?.invites ?? []).filter((invite) => !invite.used_by);

  return (
    <>
      <header>
        <h2>Доступ</h2>
        <button className="primary" onClick={() => create.mutate()} disabled={create.isPending}>
          Создать приглашение
        </button>
      </header>

      <p className="hint">
        Приглашение действует неделю и срабатывает один раз. Все пользователи делят один
        аккаунт-парсер, поэтому открытой регистрации нет.
      </p>

      <ol className="hint" style={{ paddingLeft: 18, marginTop: 4 }}>
        <li>Создайте приглашение и передайте человеку ссылку.</li>
        <li>Он открывает её — бот заводит аккаунт.</li>
        <li>
          Дальше вход в приложение: кнопка «Войти», а показанный код он отправляет боту
          командой <code>/login код</code>.
        </li>
      </ol>

      <h3>Активные приглашения</h3>
      {active.length === 0 && <p className="hint">Нет ни одного</p>}
      {active.map((invite) => (
        <InviteRow key={invite.code} invite={invite} onRevoke={refresh} />
      ))}

      <h3 style={{ marginTop: 28 }}>Пользователи</h3>
      {(data?.users ?? []).map((user) => (
        <div className="card" key={user.id}>
          <div className="row">
            <strong>{user.name ?? `Пользователь ${user.id}`}</strong>
            {user.isAdmin && <span className="status ok">администратор</span>}
            {!user.telegramLinked && <span className="status pending">без телеграма</span>}
          </div>
        </div>
      ))}
    </>
  );
}

function InviteRow({ invite, onRevoke }: { invite: Invite; onRevoke: () => void }): JSX.Element {
  // Без имени бота готовой ссылки не собрать, поэтому копируем команду:
  // её можно просто переслать, и она сработает в любом чате с ботом.
  const copyable = invite.link ?? `/start ${invite.code}`;

  return (
    <div className="card">
      <div className="row">
        <code style={{ flex: 1, wordBreak: 'break-all' }}>{copyable}</code>
        <button onClick={() => void navigator.clipboard.writeText(copyable)}>Копировать</button>
        <button className="ghost" onClick={() => void api.revokeInvite(invite.code).then(onRevoke)}>
          Отозвать
        </button>
      </div>

      <p className="hint">
        {invite.link
          ? 'Отправьте эту ссылку человеку — при открытии бот создаст ему аккаунт.'
          : 'Имя бота не задано, поэтому готовой ссылки нет. Попросите человека открыть вашего бота в Telegram и отправить ему эту команду.'}
      </p>

      {!invite.link && (
        <p className="hint">
          Чтобы вместо команды выдавалась ссылка, задайте переменную окружения{' '}
          <code>TG_BOT_USERNAME</code> — имя бота без «@» — и перезапустите приложение.
        </p>
      )}

      <p className="hint">
        Действует до {new Date(invite.expires_at * 1000).toLocaleString('ru-RU')}
      </p>
    </div>
  );
}
