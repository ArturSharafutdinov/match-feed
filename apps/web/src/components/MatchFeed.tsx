import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { MatchCard } from './MatchCard';

interface Props {
  groupId?: number;
  title: string;
}

export function MatchFeed({ groupId, title }: Props): JSX.Element {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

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
    groupId,
    q: query || undefined,
    unread: unreadOnly ? '1' : undefined,
    from: from ? Math.floor(new Date(from).getTime() / 1000) : undefined,
    to: to ? Math.floor(new Date(to).getTime() / 1000) + 86399 : undefined,
  };

  const { data, isLoading } = useQuery({
    queryKey: ['matches', params],
    queryFn: () => api.matches(params),
  });

  const readAll = useMutation({
    mutationFn: () => api.readAll(groupId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['matches'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
  });

  const items = data?.items ?? [];

  return (
    <>
      <header>
        <h2>{title}</h2>
        <button onClick={() => readAll.mutate()} disabled={readAll.isPending}>
          Прочитать всё
        </button>
      </header>

      <form
        className="row"
        style={{ marginBottom: 16 }}
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(search.trim());
        }}
      >
        <input
          placeholder="Поиск по архиву"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          style={{ flex: 1, minWidth: 180 }}
        />
        <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        <button type="submit">Найти</button>
        <label className="row" style={{ gap: 4 }}>
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(event) => setUnreadOnly(event.target.checked)}
          />
          только новые
        </label>
      </form>

      {isLoading && <p className="empty">Загрузка…</p>}

      {!isLoading && items.length === 0 && <Empty {...{ query, from, to, unreadOnly, setUnreadOnly }} />}

      {items.map((match) => (
        <MatchCard key={match.id} match={match} />
      ))}

      {data?.nextCursor && (
        <p className="hint">Показаны последние совпадения. Уточните поиск, чтобы увидеть более старые.</p>
      )}
    </>
  );
}

/**
 * Пустая лента означает разное, и подсказка должна это различать: нет ничего
 * вообще, не нашлось по условиям поиска или просто не осталось непрочитанного.
 */
function Empty({
  query,
  from,
  to,
  unreadOnly,
  setUnreadOnly,
}: {
  query: string;
  from: string;
  to: string;
  unreadOnly: boolean;
  setUnreadOnly: (next: boolean) => void;
}): JSX.Element {
  const filtering = Boolean(query || from || to);

  // Поиск с включённым фильтром идёт только по непрочитанному, и без подсказки
  // пустой результат выглядит как «в архиве этого нет».
  if (filtering) {
    return (
      <p className="empty">
        {unreadOnly ? 'Среди новых ничего не нашлось.' : 'Ничего не нашлось по этим условиям'}{' '}
        {unreadOnly && (
          <button className="ghost" onClick={() => setUnreadOnly(false)}>
            Искать по всему архиву
          </button>
        )}
      </p>
    );
  }

  if (unreadOnly) {
    return (
      <p className="empty">
        Новых совпадений нет.{' '}
        <button className="ghost" onClick={() => setUnreadOnly(false)}>
          Показать все
        </button>
      </p>
    );
  }

  return (
    <p className="empty">
      Пока пусто. Добавьте источники и ключевые слова — совпадения появятся здесь.
    </p>
  );
}
