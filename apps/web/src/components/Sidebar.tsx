import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Subscription } from '../api';
import { LanguageSwitcher } from '../i18n/LanguageSwitcher';
import { useText } from '../i18n/locale';
import { cx } from '../lib/cx';
import { Avatar } from './ui/Avatar';
import { Button } from './ui/Button';
import { Count } from './ui/Count';
import { IconInbox, IconPlus } from './ui/icons';
import { Pill } from './ui/Pill';
import { TextField } from './ui/TextField';
import { useShell } from './shell/ShellContext';
import './sidebar.css';

const en = {
  sections: 'Sections',
  newSubscription: 'New subscription',
  subscriptionName: 'Subscription name',
  create: 'Create',
  allNew: 'All new',
  unread: 'unread',
  subscriptions: 'Subscriptions',
  paused: 'paused',
  none: 'None yet',
  sharedWithMe: 'Shared with me',
  otherMember: 'another member',
  muted: 'muted',
  sourceSets: 'Source sets',
  access: 'Access',
  guide: 'How it works',
  signOut: 'Sign out',
};
const ru: typeof en = {
  sections: 'Разделы',
  newSubscription: 'Новая подписка',
  subscriptionName: 'Название подписки',
  create: 'Создать',
  allNew: 'Все новые',
  unread: 'непрочитанных',
  subscriptions: 'Подписки',
  paused: 'пауза',
  none: 'Пока ни одной',
  sharedWithMe: 'Общие со мной',
  otherMember: 'другой участник',
  muted: 'заглушена',
  sourceSets: 'Наборы источников',
  access: 'Доступ',
  guide: 'Как это работает',
  signOut: 'Выйти',
};
const sidebarText = { en, ru };

const itemClass = ({ isActive }: { isActive: boolean }): string =>
  cx('sidebar__item', isActive && 'is-active');
const quietClass = (state: { isActive: boolean }): string =>
  cx(itemClass(state), 'sidebar__item--quiet');

export function Sidebar({ isAdmin }: { isAdmin: boolean }): JSX.Element {
  const [name, setName] = useState('');
  const queryClient = useQueryClient();
  const { sideOpen, setSideOpen, composing: adding, setComposing: setAdding } = useShell();
  const location = useLocation();
  const t = useText(sidebarText);

  const { data: subscriptions } = useQuery({
    queryKey: ['subscriptions'],
    queryFn: api.subscriptions,
  });
  const { data: stats } = useQuery({ queryKey: ['stats'], queryFn: api.stats });

  const create = useMutation({
    mutationFn: (value: string) => api.createSubscription(value),
    onSuccess: () => {
      setName('');
      setAdding(false);
      void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    },
  });

  // Following a link closes the drawer on a phone.
  useEffect(() => setSideOpen(false), [location.pathname, setSideOpen]);

  // Esc closes the drawer and returns focus to the menu button.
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

  // Paused subscriptions sink to the bottom: they bring nothing new and clutter the everyday
  // list. The sort is stable, so active ones keep their order. A shared subscription counts as
  // paused both when I muted it and when its owner stopped it.
  const flowing = (subscription: Subscription): number =>
    subscription.enabled === 1 && subscription.paused_by_owner === 0 ? 1 : 0;
  const byActivity = (a: Subscription, b: Subscription): number => flowing(b) - flowing(a);
  const own = (subscriptions ?? [])
    .filter((subscription) => subscription.is_own === 1)
    .sort(byActivity);
  const shared = (subscriptions ?? [])
    .filter((subscription) => subscription.is_own === 0)
    .sort(byActivity);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = name.trim();
    if (value) create.mutate(value);
  };

  return (
    <>
      <nav className={cx('sidebar', sideOpen && 'is-open')} id="sidebar" aria-label={t.sections}>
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
          {t.newSubscription}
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
              label={t.subscriptionName}
              hideLabel
              autoFocus
              placeholder={t.subscriptionName}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={!name.trim() || create.isPending}
            >
              {t.create}
            </Button>
          </form>
        )}

        <ul className="sidebar__list">
          <li>
            <NavLink to="/" end className={itemClass}>
              <span className="sidebar__icon" aria-hidden="true">
                <IconInbox />
              </span>
              <span className="sidebar__name">{t.allNew}</span>
              <Count value={stats?.unreadTotal ?? 0} srSuffix={t.unread} />
            </NavLink>
          </li>
        </ul>

        <p className="sidebar__heading">{t.subscriptions}</p>
        <ul className="sidebar__list">
          {own.map((subscription) => (
            <li key={subscription.id}>
              <NavLink to={`/subscriptions/${subscription.id}`} className={itemClass}>
                <Avatar name={subscription.name} size="sm" muted={subscription.enabled === 0} />
                <span className={cx('sidebar__name', subscription.enabled === 0 && 'is-muted')}>
                  {subscription.name}
                </span>
                {subscription.enabled === 0 ? (
                  <Pill variant="outline">{t.paused}</Pill>
                ) : (
                  <Count value={subscription.unread} srSuffix={t.unread} />
                )}
              </NavLink>
            </li>
          ))}
          {own.length === 0 && <li className="sidebar__empty">{t.none}</li>}
        </ul>

        {shared.length > 0 && (
          <>
            <p className="sidebar__heading">{t.sharedWithMe}</p>
            <ul className="sidebar__list">
              {shared.map((subscription) => {
                const idle = flowing(subscription) === 0;
                return (
                  <li key={subscription.id}>
                    <NavLink to={`/subscriptions/${subscription.id}`} className={itemClass}>
                      <Avatar name={subscription.name} size="sm" muted={idle} />
                      <span className="sidebar__text">
                        <span className={cx('sidebar__name', idle && 'is-muted')}>
                          {subscription.name}
                        </span>
                        <span className="sidebar__caption">
                          {subscription.owner_name ?? t.otherMember}
                        </span>
                      </span>
                      {subscription.enabled === 0 ? (
                        <Pill variant="outline">{t.muted}</Pill>
                      ) : subscription.paused_by_owner === 1 ? (
                        <Pill variant="outline">{t.paused}</Pill>
                      ) : (
                        <Count value={subscription.unread} srSuffix={t.unread} />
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
              <span className="sidebar__name">{t.sourceSets}</span>
            </NavLink>
          </li>
          {isAdmin && (
            <li>
              <NavLink to="/access" className={quietClass}>
                <span className="sidebar__name">{t.access}</span>
              </NavLink>
            </li>
          )}
        </ul>

        <div className="sidebar__foot">
          <LanguageSwitcher signedIn className="sidebar__language" />
        </div>

        <ul className="sidebar__list">
          <li>
            <NavLink to="/guide" className={quietClass}>
              <span className="sidebar__name">{t.guide}</span>
            </NavLink>
          </li>
          <li>
            <button
              type="button"
              className="sidebar__item sidebar__item--quiet"
              onClick={() => void api.logout().then(() => window.location.reload())}
            >
              <span className="sidebar__name">{t.signOut}</span>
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
