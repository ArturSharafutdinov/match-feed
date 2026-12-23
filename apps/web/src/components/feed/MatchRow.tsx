import type { Match } from '../../api';
import { highlight, timeAgo } from '../../format';
import { pluralRu } from '../../i18n/plural';
import { cx } from '../../lib/cx';
import { sourceName, termsOf } from '../../lib/match';
import { Avatar } from '../ui/Avatar';
import { IconButton } from '../ui/IconButton';
import { IconArrowUpRight, IconCheck, IconMedia } from '../ui/icons';
import { Pill } from '../ui/Pill';
import './match-row.css';

export interface MatchRowProps {
  match: Match;
  selected: boolean;
  onSelect: () => void;
  onRead: () => void;
}

const DUPLICATE_FORMS: [string, string, string] = ['источнике', 'источниках', 'источниках'];

/**
 * Плоский ряд сообщения. Выбор и быстрые действия — соседние элементы, а не вложенные:
 * внутри кнопки выбора нет других кнопок и ссылок.
 */
export function MatchRow({ match, selected, onSelect, onRead }: MatchRowProps): JSX.Element {
  const name = sourceName(match);
  const unread = match.is_read === 0;
  const duplicates = match.duplicate_count;

  return (
    <li
      className={cx('match-row', unread ? 'is-unread' : 'is-read', selected && 'is-selected')}
      id={`match-${match.id}`}
    >
      <button
        type="button"
        className="match-row__main"
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
      >
        <Avatar name={name} />
        <span className="match-row__body">
          <span className="match-row__head">
            <span className="match-row__name">{name}</span>
            <time className="match-row__time num">{timeAgo(match.message_date)}</time>
          </span>
          <span className="match-row__text">
            {highlight(match.text, termsOf(match)).map((part, index) =>
              part.hit ? (
                <mark key={index}>{part.text}</mark>
              ) : (
                <span key={index}>{part.text}</span>
              ),
            )}
          </span>
          <span className="match-row__meta">
            <Pill>{match.subscription_name}</Pill>
            {match.has_media === 1 && (
              <>
                <IconMedia aria-hidden="true" />
                <span className="sr-only">с медиа</span>
              </>
            )}
            {duplicates > 0 && (
              <>
                <span aria-hidden="true" className="num">
                  +{duplicates}
                </span>
                <span className="sr-only">
                  ещё в {duplicates} {pluralRu(duplicates, DUPLICATE_FORMS)}
                </span>
              </>
            )}
          </span>
        </span>
        <span className="sr-only">{unread ? 'Не прочитано.' : 'Прочитано.'}</span>
      </button>

      <span className="match-row__actions">
        {unread && (
          <IconButton label="Отметить прочитанным" onClick={onRead}>
            <IconCheck />
          </IconButton>
        )}
        <IconButton label="Открыть в Telegram" href={match.link} target="_blank" rel="noreferrer">
          <IconArrowUpRight />
        </IconButton>
      </span>
    </li>
  );
}
