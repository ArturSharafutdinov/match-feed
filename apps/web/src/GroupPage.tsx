import { useQuery } from '@tanstack/react-query';
import { NavLink, useParams, Navigate } from 'react-router-dom';
import { api } from './api';
import { MatchFeed } from './components/MatchFeed';
import { SourcesTab } from './components/SourcesTab';
import { KeywordsTab } from './components/KeywordsTab';
import { SettingsTab } from './components/SettingsTab';

const TABS = [
  { key: '', label: 'Совпадения' },
  { key: 'sources', label: 'Источники' },
  { key: 'keywords', label: 'Ключевые слова' },
  { key: 'settings', label: 'Настройки' },
];

export function GroupPage(): JSX.Element {
  const { id, tab } = useParams<{ id: string; tab?: string }>();
  const groupId = Number(id);

  const { data: groups, isLoading } = useQuery({ queryKey: ['groups'], queryFn: api.groups });
  const group = groups?.find((candidate) => candidate.id === groupId);

  if (isLoading) return <p className="empty">Загрузка…</p>;
  if (!group) return <Navigate to="/" replace />;

  return (
    <>
      <div className="tabs">
        {TABS.map((item) => (
          <NavLink
            key={item.key}
            end
            to={`/groups/${groupId}${item.key ? `/${item.key}` : ''}`}
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            {item.label}
          </NavLink>
        ))}
      </div>

      {group.enabled === 0 && (
        <div className="banner">
          Подписка на паузе — источники не опрашиваются. Включить можно во вкладке «Настройки».
        </div>
      )}

      {!tab && <MatchFeed groupId={groupId} title={group.name} />}
      {tab === 'sources' && <SourcesTab groupId={groupId} />}
      {tab === 'keywords' && <KeywordsTab groupId={groupId} />}
      {tab === 'settings' && <SettingsTab group={group} />}
    </>
  );
}
