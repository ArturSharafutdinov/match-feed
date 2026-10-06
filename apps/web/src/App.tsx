import { useCallback, useState, type ReactNode } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Layout } from './components/Layout';
import { MenuButton } from './components/shell/MenuButton';
import { MatchFeed } from './components/MatchFeed';
import { GroupPage } from './GroupPage';
import { InvitesPage } from './components/InvitesPage';
import { SourceSetsPage } from './components/SourceSetsPage';
import { GuidePage } from './components/GuidePage';
import { LoginPage } from './LoginPage';
import { useEvents, type FeedEvent } from './useEvents';
import { api, UnauthorizedError, type Subscription } from './api';

export function App(): JSX.Element {
  const queryClient = useQueryClient();

  const { data: me, isLoading } = useQuery({
    queryKey: ['me'],
    queryFn: api.me,
    // Отсутствие сессии — обычное состояние, а не сбой: повторять запрос незачем.
    retry: (_count, error) => !(error instanceof UnauthorizedError),
  });

  if (isLoading) return <p className="empty">Загрузка…</p>;

  if (!me) {
    return <LoginPage onLoggedIn={() => void queryClient.invalidateQueries()} />;
  }

  return <Workspace isAdmin={me.isAdmin} />;
}

function Workspace({ isAdmin }: { isAdmin: boolean }): JSX.Element {
  const [throttled, setThrottled] = useState<string[]>([]);
  const queryClient = useQueryClient();

  const handleEvent = useCallback(
    (event: FeedEvent) => {
      if (event.type !== 'throttled') return;
      const groups = queryClient.getQueryData<Subscription[]>(['groups']) ?? [];
      const name = groups.find((group) => group.id === event.subscriptionId)?.name;
      if (name) setThrottled((current) => (current.includes(name) ? current : [...current, name]));
    },
    [queryClient],
  );

  useEvents(handleEvent);

  return (
    <Layout isAdmin={isAdmin} throttled={throttled}>
      <Routes>
        <Route path="/" element={<LegacyPage><MatchFeed title="Все новые" /></LegacyPage>} />
        <Route path="/groups/:id" element={<LegacyPage><GroupPage /></LegacyPage>} />
        <Route path="/groups/:id/:tab" element={<LegacyPage><GroupPage /></LegacyPage>} />
        <Route path="/source-sets" element={<LegacyPage><SourceSetsPage /></LegacyPage>} />
        <Route path="/access" element={<LegacyPage><InvitesPage /></LegacyPage>} />
        <Route path="/guide" element={<LegacyPage><GuidePage /></LegacyPage>} />
      </Routes>
    </Layout>
  );
}

/** ВРЕМЕННО: страницы, которые ещё не переведены на новый дизайн. Исчезнет вместе со старыми стилями. */
function LegacyPage({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="legacy-page main">
      <div className="legacy-page__bar">
        <MenuButton />
      </div>
      {children}
    </div>
  );
}
