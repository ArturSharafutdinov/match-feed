import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useHotkeys } from '../hooks/useHotkeys';
import { useText } from '../i18n/locale';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { dateRange, groupByDay } from '../lib/days';
import { FeedEmpty } from './feed/FeedEmpty';
import { FeedToolbar } from './feed/FeedToolbar';
import { KeysDialog } from './feed/KeysDialog';
import { MatchRow } from './feed/MatchRow';
import { ReadingSheet } from './feed/ReadingSheet';
import { Button } from './ui/Button';
import { ErrorState } from './ui/ErrorState';
import { SkeletonRows } from './ui/Skeleton';
import './feed/feed.css';

const en = {
  loadFailed: 'Couldn’t load the feed.',
  loadFailedHint: 'The server didn’t respond. Check your connection and try again.',
  older: 'Show older matches',
  olderLoading: 'Loading…',
};
const ru: typeof en = {
  loadFailed: 'Не удалось загрузить ленту.',
  loadFailedHint: 'Сервер не ответил. Проверьте соединение и повторите попытку.',
  older: 'Показать более старые',
  olderLoading: 'Загружаем…',
};
const feedText = { en, ru };

interface Props {
  subscriptionId?: number;
  /** Screen title. Omitted when the feed sits inside the subscription page, which has its own. */
  title?: string;
}

/** The feed: a list column and a reading sheet. On a phone they are a stack of two screens. */
export function MatchFeed({ subscriptionId, title }: Props): JSX.Element {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [keysOpen, setKeysOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mobile = useMediaQuery('(max-width: 1023px)');
  const searchRef = useRef<HTMLInputElement>(null);
  const t = useText(feedText);

  // The feed shows only unread matches by default: the point of the app is what appeared since
  // the last visit, not rereading the archive. The filter lives in the URL, so it survives a
  // reload and travels with a link, and a menu link without the parameter turns it back on.
  const unreadOnly = searchParams.get('unread') !== '0';

  const setUnreadOnly = (next: boolean) => {
    const params = new URLSearchParams(searchParams);
    if (next) params.delete('unread');
    else params.set('unread', '0');
    // Toggling the filter must not add entries to the browser history.
    setSearchParams(params, { replace: true });
  };

  const params = {
    subscriptionId,
    q: query || undefined,
    unread: unreadOnly ? '1' : undefined,
    ...dateRange(from, to),
  };

  const {
    data,
    isLoading,
    isError,
    isFetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['matches', params],
    queryFn: ({ pageParam }) => api.matches({ ...params, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const { data: subscriptions } = useQuery({
    queryKey: ['subscriptions'],
    queryFn: api.subscriptions,
  });
  const { data: stats } = useQuery({ queryKey: ['stats'], queryFn: api.stats });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['matches'] });
    void queryClient.invalidateQueries({ queryKey: ['stats'] });
    void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
  };

  const read = useMutation({ mutationFn: (id: number) => api.markRead(id), onSuccess: refresh });
  const readAll = useMutation({
    mutationFn: () => api.readAll(subscriptionId),
    onSuccess: refresh,
  });

  const items = data?.pages.flatMap((page) => page.items) ?? [];

  // A shared subscription is read-only: adding keywords from a message and the empty-feed
  // call to add sources make sense for its owner alone.
  const canEdit = (subscriptionId: number): boolean =>
    subscriptions?.find((subscription) => subscription.id === subscriptionId)?.is_own === 1;

  // The selected message lives in the URL (?m=ID). A wide screen falls back to the first one;
  // on a phone the sheet opens only on an explicit selection.
  const requestedId = Number(searchParams.get('m')) || undefined;
  const requested = items.find((match) => match.id === requestedId);
  const selected = requested ?? (mobile ? undefined : items[0]);
  const sheetOpen = mobile && requested !== undefined;
  const index = selected ? items.findIndex((match) => match.id === selected.id) : -1;

  const select = (id: number, replace: boolean) => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('m', String(id));
        return next;
      },
      { replace },
    );
  };

  const move = (delta: number) => {
    const target = items[index + delta];
    if (target) select(target.id, true);
  };

  const closeSheet = () => {
    // Go back in history if the sheet was opened from the list, otherwise just drop the parameter.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) {
      navigate(-1);
      return;
    }
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('m');
        return next;
      },
      { replace: true },
    );
  };

  const readSelected = () => {
    if (!selected || selected.is_read === 1) return;
    // Under the unread filter a read message leaves the list, so move the selection to a neighbour.
    const neighbour = items[index + 1] ?? items[index - 1];
    read.mutate(selected.id);
    if (unreadOnly && neighbour && !mobile) select(neighbour.id, true);
  };

  useHotkeys({
    j: () => move(1),
    k: () => move(-1),
    e: readSelected,
    o: () => {
      if (selected) window.open(selected.link, '_blank', 'noopener,noreferrer');
    },
    '/': (event) => {
      event.preventDefault();
      searchRef.current?.focus();
    },
    '?': (event) => {
      event.preventDefault();
      setKeysOpen(true);
    },
    Escape: () => {
      if (sheetOpen) closeSheet();
    },
  });

  // Keeps the selected row in view during keyboard navigation.
  useEffect(() => {
    if (selected)
      document.getElementById(`match-${selected.id}`)?.scrollIntoView({ block: 'nearest' });
    // Keyed on the id: a refetch returns a new object and must not scroll again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const unreadCount =
    subscriptionId !== undefined
      ? (stats?.unreadBySubscription[subscriptionId] ?? 0)
      : (stats?.unreadTotal ?? 0);
  const filtering = Boolean(query || from || to);

  const resetSearch = () => {
    setSearch('');
    setQuery('');
    setFrom('');
    setTo('');
  };

  return (
    <div className="feed">
      <div className="feed__list">
        <FeedToolbar
          title={title}
          unreadCount={unreadCount}
          search={search}
          onSearchChange={setSearch}
          onSearchSubmit={() => setQuery(search.trim())}
          onSearchClear={() => setQuery('')}
          searchRef={searchRef}
          unreadOnly={unreadOnly}
          onUnreadOnlyChange={setUnreadOnly}
          from={from}
          to={to}
          onFromChange={setFrom}
          onToChange={setTo}
          onReadAll={() => readAll.mutate()}
          readAllPending={readAll.isPending}
        />

        <div className="feed__scroll">
          {isLoading && <SkeletonRows />}

          {isError && (
            <ErrorState title={t.loadFailed} onRetry={() => void refetch()} retrying={isFetching}>
              {t.loadFailedHint}
            </ErrorState>
          )}

          {!isLoading && !isError && items.length === 0 && (
            <FeedEmpty
              filtering={filtering}
              query={query}
              unreadOnly={unreadOnly}
              noSubscriptions={subscriptions !== undefined && subscriptions.length === 0}
              subscriptionId={subscriptionId}
              canEdit={subscriptionId === undefined || canEdit(subscriptionId)}
              onShowAll={() => setUnreadOnly(false)}
              onResetSearch={resetSearch}
            />
          )}

          {groupByDay(items, (match) => match.message_date).map((day) => (
            <section key={day.label} aria-label={day.label}>
              <h2 className="feed__day">{day.label}</h2>
              <ul className="feed__rows">
                {day.items.map((match) => (
                  <MatchRow
                    key={match.id}
                    match={match}
                    selected={match.id === selected?.id}
                    onSelect={() => select(match.id, !mobile)}
                    onRead={() => read.mutate(match.id)}
                  />
                ))}
              </ul>
            </section>
          ))}

          {hasNextPage && (
            <div className="feed__more">
              <Button onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>
                {isFetchingNextPage ? t.olderLoading : t.older}
              </Button>
            </div>
          )}
        </div>
      </div>

      <ReadingSheet
        match={selected}
        open={sheetOpen}
        loading={isLoading}
        canAddKeywords={selected ? canEdit(selected.subscription_id) : false}
        onRead={readSelected}
        readPending={read.isPending}
        onBack={closeSheet}
        onPrev={() => move(-1)}
        onNext={() => move(1)}
        hasPrev={index > 0}
        hasNext={index >= 0 && index < items.length - 1}
      />

      <KeysDialog open={keysOpen} onClose={() => setKeysOpen(false)} />
    </div>
  );
}
