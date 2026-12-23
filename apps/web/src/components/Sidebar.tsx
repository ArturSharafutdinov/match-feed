import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Subscription } from '../api';
import { cx } from '../lib/cx';
import { Avatar } from './ui/Avatar';
import { Button } from './ui/Button';
import { Count } from './ui/Count';
import { IconInbox, IconPlus } from './ui/icons';
import { Pill } from './ui/Pill';
import { TextField } from './ui/TextField';
import { useShell } from './shell/ShellContext';
import './sidebar.css';

const itemClass = ({ isActive }: { isActive: boolean }): string =>
  cx('sidebar__item', isActive && 'is-active');
const quietClass = (state: { isActive: boolean }): string =>
  cx(itemClass(state), 'sidebar__item--quiet');

export function Sidebar({ isAdmin }: { isAdmin: boolean }): JSX.Element {
  const [name, setName] = useState('');
  const queryClient = useQueryClient();
  const { sideOpen, setSideOpen, composing: adding, setComposing: setAdding } = useShell();
  const location = useLocation();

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

  // Переход по ссылке закрывает ящик на телефоне.
  useEffect(() => setSideOpen(false), [location.pathname, setSideOpen]);

  // Esc закрывает ящик и возвращает фокус на кнопку меню.
  useEffect(() => {
    if (!sideOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSideOpen(false);
      document.querySelector<HTMLElement>('[data-menu-button]')?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sideOpen, setSideOpen]);

  // Приостановленные уезжают вниз: нового они не приносят и в повседневном списке мешают.
  // Сортировка стабильная, порядок активных сохраняется. Для чужой подписки «не приносит нового»
  // значит и заглушенную мной, и остановленную владельцем.
  const flowing = (group: Subscription): number =>
    group.enabled === 1 && group.paused_by_owner === 0 ? 1 : 0;
  const byActivity = (a: Subscription, b: Subscription): number => flowing(b) - flowing(a);
  const own = (groups ?? []).filter((group) => group.is_own === 1).sort(byActivity);
  const shared = (groups ?? []).filter((group) => group.is_own === 0).sort(byActivity);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = name.trim();
    if (value) create.mutate(value);
  };

  return (
    <>
      <nav className={cx('sidebar', sideOpen && 'is-open')} id="sidebar" aria-label="Разделы">
        <p className="sidebar__logo">
          <NavLink to="/">Match Feed</NavLink>
        </p>

        <Button
          variant="accent"
          className="sidebar__new"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <IconPlus />
          Новая подписка
        </Button>

        {adding && (
          <form
            className="sidebar__form"
            onSubmit={submit}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setName('');
                setAdding(false);
              }
            }}
          >
            <TextField
              label="Название подписки"
              hideLabel
              autoFocus
              placeholder="Название подписки"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={!name.trim() || create.isPending}
            >
              Создать
            </Button>
          </form>
        )}

        <ul className="sidebar__list">
          <li>
            <NavLink to="/" end className={itemClass}>
              <span className="sidebar__icon" aria-hidden="true">
                <IconInbox />
              </span>
              <span className="sidebar__name">Все новые</span>
              <Count value={stats?.unreadTotal ?? 0} srSuffix="непрочитанных" />
            </NavLink>
          </li>
        </ul>

        <p className="sidebar__heading">Подписки</p>
        <ul className="sidebar__list">
          {own.map((group) => (
            <li key={group.id}>
              <NavLink to={`/groups/${group.id}`} className={itemClass}>
                <Avatar name={group.name} size="sm" muted={group.enabled === 0} />
                <span className={cx('sidebar__name', group.enabled === 0 && 'is-muted')}>
                  {group.name}
                </span>
                {group.enabled === 0 ? (
                  <Pill variant="outline">пауза</Pill>
                ) : (
                  <Count value={group.unread} srSuffix="непрочитанных" />
                )}
              </NavLink>
            </li>
          ))}
          {own.length === 0 && <li className="sidebar__empty">Пока ни одной</li>}
        </ul>

        {shared.length > 0 && (
          <>
            <p className="sidebar__heading">Общие со мной</p>
            <ul className="sidebar__list">
              {shared.map((group) => {
                const idle = flowing(group) === 0;
                return (
                  <li key={group.id}>
                    <NavLink to={`/groups/${group.id}`} className={itemClass}>
                      <Avatar name={group.name} size="sm" muted={idle} />
                      <span className="sidebar__text">
                        <span className={cx('sidebar__name', idle && 'is-muted')}>
                          {group.name}
                        </span>
                        <span className="sidebar__caption">
                          {group.owner_name ?? 'другой участник'}
                        </span>
                      </span>
                      {group.enabled === 0 ? (
                        <Pill variant="outline">заглушена</Pill>
                      ) : group.paused_by_owner === 1 ? (
                        <Pill variant="outline">пауза</Pill>
                      ) : (
                        <Count value={group.unread} srSuffix="непрочитанных" />
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <hr className="sidebar__sep" />

        <ul className="sidebar__list">
          <li>
            <NavLink to="/source-sets" className={quietClass}>
              <span className="sidebar__name">Наборы источников</span>
            </NavLink>
          </li>
          {isAdmin && (
            <li>
              <NavLink to="/access" className={quietClass}>
                <span className="sidebar__name">Доступ</span>
              </NavLink>
            </li>
          )}
        </ul>

        <ul className="sidebar__list sidebar__foot">
          <li>
            <NavLink to="/guide" className={quietClass}>
              <span className="sidebar__name">Как это работает</span>
            </NavLink>
          </li>
          <li>
            <button
              type="button"
              className="sidebar__item sidebar__item--quiet"
              onClick={() => void api.logout().then(() => window.location.reload())}
            >
              <span className="sidebar__name">Выйти</span>
            </button>
          </li>
        </ul>
      </nav>
      <div
        className={cx('sidebar__scrim', sideOpen && 'is-open')}
        onClick={() => setSideOpen(false)}
        aria-hidden="true"
      />
    </>
  );
}
