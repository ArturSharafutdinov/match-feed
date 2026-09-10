import { useCallback, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Sidebar } from './components/Sidebar';
import { Banners } from './components/Banners';
import { MatchFeed } from './components/MatchFeed';
import { GroupPage } from './GroupPage';
import { useEvents, type FeedEvent } from './useEvents';
import type { SearchGroup } from './api';

export function App(): JSX.Element {
  const [throttled, setThrottled] = useState<string[]>([]);
  const queryClient = useQueryClient();

  const handleEvent = useCallback(
    (event: FeedEvent) => {
      if (event.type !== 'throttled') return;
      const groups = queryClient.getQueryData<SearchGroup[]>(['groups']) ?? [];
      const name = groups.find((group) => group.id === event.searchGroupId)?.name;
      if (name) setThrottled((current) => (current.includes(name) ? current : [...current, name]));
    },
    [queryClient],
  );

  useEvents(handleEvent);

  return (
    <div className="layout">
      <Sidebar />
      <main className="main">
        <Banners throttled={throttled} />
        <Routes>
          <Route path="/" element={<MatchFeed title="Все новые" />} />
          <Route path="/groups/:id" element={<GroupPage />} />
          <Route path="/groups/:id/:tab" element={<GroupPage />} />
        </Routes>
      </main>
    </div>
  );
}
