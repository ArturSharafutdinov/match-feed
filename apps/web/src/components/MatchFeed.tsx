import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useHotkeys } from '../hooks/useHotkeys';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { groupByDay } from '../lib/days';
import { FeedEmpty } from './feed/FeedEmpty';
import { FeedToolbar } from './feed/FeedToolbar';
import { KeysDialog } from './feed/KeysDialog';
import { MatchRow } from './feed/MatchRow';
import { ReadingSheet } from './feed/ReadingSheet';
import { ErrorState } from './ui/ErrorState';
import { SkeletonRows } from './ui/Skeleton';
import './feed/feed.css';

interface Props {
  subscriptionId?: number;
  /** Заголовок экрана. Без него лента встроена в страницу подписки, где заголовок уже есть. */
  title?: string;
}

/** Лента: колонка списка и лист чтения. На телефоне — стек из двух экранов. */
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

  // Лента по умолчанию показывает только новое: смысл приложения в том, что
  // появилось с прошлого раза, а не в перечитывании архива. Состояние живёт в
  // адресе, поэтому переживает перезагрузку и переносится ссылкой, а переход по
  // меню без параметра снова включает фильтр.
  const unreadOnly = searchParams.get('unread') !== '0';

  const setUnreadOnly = (next: boolean) => {
    const params = new URLSearchParams(searchParams);
    if (next) params.delete('unread');
    else params.set('unread', '0');
    // Переключение фильтра не должно засорять историю браузера.
    setSearchParams(params, { replace: true });
  };

  const params = {
    subscriptionId,
    q: query || undefined,
    unread: unreadOnly ? '1' : undefined,
    from: from ? Math.floor(new Date(from).getTime() / 1000) : undefined,
    to: to ? Math.floor(new Date(to).getTime() / 1000) + 86399 : undefined,
  };

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['matches', params],
    queryFn: () => api.matches(params),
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

  const items = data?.items ?? [];

  // Чужую подписку можно читать, но не править: слова из текста сообщения и пустая лента с
  // призывом добавить источники имеют смысл только у владельца.
  const canEdit = (subscriptionId: number): boolean =>
    subscriptions?.find((subscription) => subscription.id === subscriptionId)?.is_own === 1;

  // Выбранное сообщение живёт в адресе (?m=ID). На широком экране без выбора берётся первое,
  // на телефоне лист открывается только по явному выбору.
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
    // Если лист открыт переходом из списка, возвращаемся назад по истории; иначе убираем параметр.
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
    // Пока фильтр «Новые», прочитанное исчезнет из списка: выбор переезжает на соседнее сообщение.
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

  // Выбранная строка остаётся в поле зрения при переходе клавишами.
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
            <ErrorState
              title="Не удалось загрузить ленту."
              onRetry={() => void refetch()}
              retrying={isFetching}
            >
              Сервер не ответил. Проверьте соединение и повторите попытку.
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

          {data?.nextCursor && (
            <p className="feed__end">
              Показаны последние совпадения. Уточните поиск, чтобы увидеть более старые.
            </p>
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
