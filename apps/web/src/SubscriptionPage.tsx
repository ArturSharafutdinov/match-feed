import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, Navigate } from 'react-router-dom';
import { api } from './api';
import { useText } from './i18n/locale';
import { KeywordsTab } from './components/KeywordsTab';
import { MatchFeed } from './components/MatchFeed';
import { SettingsTab } from './components/SettingsTab';
import { SourcesTab } from './components/SourcesTab';
import { MenuButton } from './components/shell/MenuButton';
import { Avatar } from './components/ui/Avatar';
import { ErrorState } from './components/ui/ErrorState';
import { Note } from './components/ui/Note';
import { SkeletonRows } from './components/ui/Skeleton';
import { Switch } from './components/ui/Switch';
import { Tabs } from './components/ui/Tabs';
import { switchText } from './components/subscription/switchText';
import { subscriptionPageText } from './SubscriptionPage.text';
import './components/subscription/subscription-page.css';

/** Subscription page: a header with the pause switch, the tabs and the selected tab’s content. */
export function SubscriptionPage(): JSX.Element {
  const { id, tab } = useParams<{ id: string; tab?: string }>();
  const subscriptionId = Number(id);
  const t = useText(subscriptionPageText);
  const toggle = useText(switchText);

  const queryClient = useQueryClient();
  const {
    data: subscriptions,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({ queryKey: ['subscriptions'], queryFn: api.subscriptions });
  const subscription = subscriptions?.find((candidate) => candidate.id === subscriptionId);

  // Same query key as the Sources tab, so the cache is shared and nothing is requested twice.
  const { data: sources } = useQuery({
    queryKey: ['sources', subscriptionId],
    queryFn: () => api.sources(subscriptionId),
  });
  const { data: sets } = useQuery({
    queryKey: ['attached-sets', subscriptionId],
    queryFn: () => api.setsOfSubscription(subscriptionId),
  });

  const setEnabled = useMutation({
    mutationFn: (enabled: boolean) => api.updateSubscription(subscriptionId, { enabled }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['subscriptions'] }),
  });

  if (isLoading) {
    return (
      <div className="subscription">
        <div className="subscription__bar">
          <MenuButton />
        </div>
        <SkeletonRows label={t.loading} count={4} />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="subscription">
        <div className="subscription__bar">
          <MenuButton />
        </div>
        <ErrorState
          title={t.loadFailed}
          onRetry={() => void refetch()}
          retrying={isFetching}
          className="subscription__error"
        >
          {t.noResponse}
        </ErrorState>
      </div>
    );
  }

  if (!subscription) return <Navigate to="/" replace />;

  const active = subscription.enabled === 1;
  const own = subscription.is_own === 1;
  const base = `/subscriptions/${subscriptionId}`;

  // A member can only read someone else’s subscription and set their own notifications. This line
  // is the only “read-only” signal in the header; the tabs have no banner of their own.
  const parts: string[] = [];
  if (!own) parts.push(t.managedBy(subscription.owner_name));
  else if (subscription.member_count > 0) parts.push(t.sharedWith(subscription.member_count));
  if (sources) {
    parts.push(sources.length === 0 ? t.noSources : t.sources(sources.length));
    if (sets && sets.length > 0) parts.push(t.attachedSets(sets.length));
  }

  return (
    <div className="subscription">
      <header className="subscription__head">
        <MenuButton />
        <Avatar name={subscription.name} size="lg" muted={!active} />
        <div className="subscription__who">
          <h1 className="subscription__title">{subscription.name}</h1>
          {parts.length > 0 && <p className="subscription__sub">{parts.join(', ')}</p>}
        </div>
        <Switch
          className="subscription__switch"
          checked={active}
          busy={setEnabled.isPending}
          disabled={setEnabled.isPending}
          onChange={(next) => setEnabled.mutate(next)}
          label={
            own
              ? active
                ? toggle.ownActive
                : toggle.ownPaused
              : active
                ? toggle.memberActive
                : toggle.memberMuted
          }
        />
      </header>

      <Tabs
        className="subscription__tabs"
        label={t.tabsLabel}
        items={[
          { to: base, label: t.matches, end: true },
          { to: `${base}/sources`, label: t.sourcesTab },
          { to: `${base}/keywords`, label: t.keywords },
          { to: `${base}/settings`, label: t.settings },
        ]}
      />

      {own && !active && <Note className="subscription__paused">{t.pausedNote}</Note>}

      {!own && subscription.paused_by_owner === 1 && (
        <Note className="subscription__paused">{t.pausedByOwnerNote}</Note>
      )}

      {!own && !active && <Note className="subscription__paused">{t.mutedNote}</Note>}

      {!tab ? (
        <div className="subscription__body">
          <MatchFeed subscriptionId={subscriptionId} />
        </div>
      ) : (
        <div className="subscription__sheet">
          <div className="subscription__column">
            {tab === 'sources' && (
              <SourcesTab
                subscriptionId={subscriptionId}
                readOnlyFor={own ? undefined : (subscription.owner_name ?? t.owner)}
              />
            )}
            {tab === 'keywords' && (
              <KeywordsTab
                subscriptionId={subscriptionId}
                readOnlyFor={own ? undefined : (subscription.owner_name ?? t.owner)}
              />
            )}
            {tab === 'settings' && <SettingsTab subscription={subscription} />}
          </div>
        </div>
      )}
    </div>
  );
}
