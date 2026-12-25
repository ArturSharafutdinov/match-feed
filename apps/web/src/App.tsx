import { useCallback, useEffect, useState } from 'react';
import { hasStoredLocale, setLocale, useText } from './i18n/locale';
import { LocaleRoot } from './i18n/LocaleRoot';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Layout } from './components/Layout';
import { BootScreen } from './components/shell/BootScreen';
import { MatchFeed } from './components/MatchFeed';
import { SubscriptionPage } from './SubscriptionPage';
import { InvitesPage } from './components/InvitesPage';
import { SourceSetsPage } from './components/SourceSetsPage';
import { GuidePage } from './components/GuidePage';
import { LoginPage } from './LoginPage';
import { useEvents, type FeedEvent } from './useEvents';
import { api, UnauthorizedError, type Subscription } from './api';

const en = { allNew: 'All new' };
const ru: typeof en = { allNew: 'Все новые' };
const appText = { en, ru };

export function App(): JSX.Element {
  const queryClient = useQueryClient();

  const { data: me, isLoading } = useQuery({
    queryKey: ['me'],
    queryFn: api.me,
    // Having no session is a normal state, not a failure, so there is nothing to retry.
    retry: (_count, error) => !(error instanceof UnauthorizedError),
  });

  // The account's language wins over the browser's: it may have been chosen in the bot.
  useEffect(() => {
    // A demo account is everyone’s, so there the visitor’s own choice stays.
    if (me?.readOnly) {
      // One shared account, so its setting says nothing about this visitor.
      if (!hasStoredLocale()) setLocale('en');
    } else if (me?.locale) {
      setLocale(me.locale);
    }
  }, [me?.locale, me?.readOnly]);

  if (isLoading) return <BootScreen />;

  if (!me) {
    return <LoginPage onLoggedIn={() => void queryClient.invalidateQueries()} />;
  }

  // Only the signed-in app is rebuilt on a language switch: the sign-in page
  // would lose the code the user has just sent to the bot.
  return (
    <LocaleRoot>
      <Workspace isAdmin={me.isAdmin} />
    </LocaleRoot>
  );
}

function Workspace({ isAdmin }: { isAdmin: boolean }): JSX.Element {
  const [throttled, setThrottled] = useState<string[]>([]);
  const queryClient = useQueryClient();
  const t = useText(appText);

  const handleEvent = useCallback(
    (event: FeedEvent) => {
      if (event.type !== 'throttled') return;
      const subscriptions = queryClient.getQueryData<Subscription[]>(['subscriptions']) ?? [];
      const name = subscriptions.find(
        (subscription) => subscription.id === event.subscriptionId,
      )?.name;
      if (name) setThrottled((current) => (current.includes(name) ? current : [...current, name]));
    },
    [queryClient],
  );

  useEvents(handleEvent);

  return (
    <Layout isAdmin={isAdmin} throttled={throttled}>
      <Routes>
        <Route path="/" element={<MatchFeed title={t.allNew} />} />
        <Route path="/subscriptions/:id" element={<SubscriptionPage />} />
        <Route path="/subscriptions/:id/:tab" element={<SubscriptionPage />} />
        <Route path="/source-sets" element={<SourceSetsPage />} />
        <Route path="/access" element={<InvitesPage />} />
        <Route path="/guide" element={<GuidePage />} />
        {/* Old bookmarks and typos land in the feed, not on an empty screen. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
