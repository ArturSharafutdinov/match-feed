import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Match } from '../api';
import { highlight, plural, timeAgo } from '../format';

/** Длинные новостные посты сворачиваем: лента должна оставаться пролистываемой. */
const CLAMP_CHARS = 400;

export function MatchCard({ match }: { match: Match }): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const queryClient = useQueryClient();

  const terms = JSON.parse(match.matched_terms) as string[];
  const long = match.text.length > CLAMP_CHARS;

  const read = useMutation({
    mutationFn: () => api.markRead(match.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['matches'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
  });

  return (
    <article className={match.is_read ? 'card' : 'card unread'}>
      <div className="card-head">
        <span className="source">{match.source_title ?? match.source_username ?? 'Источник'}</span>
        {match.sender_title && <span>· {match.sender_title}</span>}
        <span>· {timeAgo(match.message_date)}</span>
        {match.has_media === 1 && <span>· с медиа</span>}
        <span style={{ marginLeft: 'auto' }}>{match.group_name}</span>
      </div>

      <div className={long && !expanded ? 'card-body clamped' : 'card-body'}>
        {highlight(match.text, terms).map((part, index) =>
          part.hit ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
        )}
      </div>

      {long && (
        <button className="ghost" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Свернуть' : 'Показать полностью'}
        </button>
      )}

      <div className="card-actions">
        <a href={match.link} target="_blank" rel="noreferrer">
          <button className="primary">Открыть в Telegram</button>
        </a>
        {match.is_read === 0 && (
          <button onClick={() => read.mutate()} disabled={read.isPending}>
            Прочитано
          </button>
        )}
        {match.duplicate_count > 0 && (
          <button className="ghost" onClick={() => setShowDuplicates(!showDuplicates)}>
            ещё в {match.duplicate_count}{' '}
            {plural(match.duplicate_count, ['источнике', 'источниках', 'источниках'])}
          </button>
        )}
      </div>

      {showDuplicates && <Duplicates matchId={match.id} />}
    </article>
  );
}

function Duplicates({ matchId }: { matchId: number }): JSX.Element {
  const { data, isLoading } = useQuery({
    queryKey: ['duplicates', matchId],
    queryFn: () => api.duplicates(matchId),
  });

  if (isLoading) return <p className="hint">Загрузка…</p>;

  return (
    <ul className="hint">
      {(data ?? []).map((duplicate) => (
        <li key={duplicate.id}>
          <a href={duplicate.link} target="_blank" rel="noreferrer">
            {duplicate.source_title ?? duplicate.source_username}
          </a>
        </li>
      ))}
    </ul>
  );
}
