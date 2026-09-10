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
  const link = invite.link ?? invite.code;

  return (
    <div className="card">
      <div className="row">
        <code style={{ flex: 1, wordBreak: 'break-all' }}>{link}</code>
        <button onClick={() => void navigator.clipboard.writeText(link)}>Копировать</button>
        <button className="ghost" onClick={() => void api.revokeInvite(invite.code).then(onRevoke)}>
          Отозвать
        </button>
      </div>
      <p className="hint">
        Действует до {new Date(invite.expires_at * 1000).toLocaleString('ru-RU')}
        {!invite.link && ' · укажите TG_BOT_USERNAME, чтобы получать готовую ссылку'}
      </p>
    </div>
  );
}
