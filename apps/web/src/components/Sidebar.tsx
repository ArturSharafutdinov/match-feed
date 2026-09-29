import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';

export function Sidebar({ isAdmin }: { isAdmin: boolean }): JSX.Element {
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const queryClient = useQueryClient();

  const { data: groups } = useQuery({ queryKey: ['groups'], queryFn: api.groups });
  const { data: stats } = useQuery({ queryKey: ['stats'], queryFn: api.stats });

  const create = useMutation({
    mutationFn: (value: string) => api.createGroup(value),
    onSuccess: () => {
      setName('');
      setAdding(false);
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
  });

  // Приостановленные уезжают вниз: они не приносят нового и в повседневном
  // списке только мешают. Сортировка стабильная, порядок активных сохраняется.
  const ordered = [...(groups ?? [])].sort((a, b) => b.enabled - a.enabled);

  return (
    <nav className="sidebar">
      <h1>Match Feed</h1>

      <NavLink to="/" end className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
        <span>Все новые</span>
        {stats && stats.unreadTotal > 0 && <span className="badge">{stats.unreadTotal}</span>}
      </NavLink>

      <div className="section-head">
        <span className="section">Подписки</span>
        <button
          className="icon-button"
          title="Новая подписка"
          aria-label="Новая подписка"
          onClick={() => setAdding((current) => !current)}
        >
          ＋
        </button>
      </div>

      {adding && (
        <form
          style={{ padding: '0 6px 8px' }}
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) create.mutate(name.trim());
          }}
        >
          <input
            autoFocus
            placeholder="Название"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setName('');
                setAdding(false);
              }
            }}
            onBlur={() => !name && setAdding(false)}
            style={{ width: '100%' }}
          />
        </form>
      )}

      {ordered.map((group) => (
        <NavLink
          key={group.id}
          to={`/groups/${group.id}`}
          className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
        >
          <span className={group.enabled === 0 ? 'paused-name' : undefined}>{group.name}</span>
          {group.enabled === 0 && <span className="paused-tag">пауза</span>}
          {group.unread > 0 && <span className="badge">{group.unread}</span>}
        </NavLink>
      ))}

      {ordered.length === 0 && !adding && (
        <p className="hint" style={{ padding: '0 10px' }}>Пока ни одной</p>
      )}

      <hr className="sidebar-sep" />

      <NavLink
        to="/source-sets"
        className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
      >
        <span>Наборы источников</span>
      </NavLink>

      {isAdmin && (
        <NavLink to="/access" className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
          <span>Доступ</span>
        </NavLink>
      )}

      <NavLink
        to="/guide"
        className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
        style={{ marginTop: 'auto' }}
      >
        <span>Как это работает</span>
      </NavLink>

      <button
        className="ghost"
        style={{ textAlign: 'left' }}
        onClick={() => void api.logout().then(() => window.location.reload())}
      >
        Выйти
      </button>
    </nav>
  );
}
