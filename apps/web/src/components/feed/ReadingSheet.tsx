import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Match } from '../../api';
import { pluralRu } from '../../i18n/plural';
import { cx } from '../../lib/cx';
import { sourceName, termsOf } from '../../lib/match';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { IconButton } from '../ui/IconButton';
import { IconArrowDown, IconArrowLeft, IconArrowUp, IconChevronDown } from '../ui/icons';
import { Pill } from '../ui/Pill';
import { SkeletonSheet } from '../ui/Skeleton';
import { KeywordPopup } from './KeywordPopup';
import { MessageBubble } from './MessageBubble';
import './reading-sheet.css';

export interface ReadingSheetProps {
  /** Выбранное сообщение; без него лист просит выбрать. */
  match: Match | undefined;
  /** На телефоне лист — отдельный экран и показывается только по этому флагу. */
  open: boolean;
  /** Список ещё грузится: вместо просьбы выбрать показываем призрак листа. */
  loading?: boolean;
  /** Слово можно добавить прямо из текста, только если подписка своя. */
  canAddKeywords?: boolean;
  onRead: () => void;
  readPending: boolean;
  /** Возврат к списку (кнопка видна только на телефоне). */
  onBack: () => void;
  onPrev: () => void;
  onNext: () => void;
  hasPrev: boolean;
  hasNext: boolean;
}

const DUPLICATE_FORMS: [string, string, string] = ['источнике', 'источниках', 'источниках'];

/** Лист чтения: пост пузырём сообщения, найденные слова, дубли и действия. */
export function ReadingSheet({
  match,
  open,
  loading = false,
  canAddKeywords = false,
  onRead,
  readPending,
  onBack,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
}: ReadingSheetProps): JSX.Element {
  if (!match) {
    return (
      <section className={cx('reading-sheet', open && 'is-open')} aria-label="Выбранное сообщение">
        {loading ? (
          <SkeletonSheet />
        ) : (
          <div className="reading-sheet__none">
            <h2>Ничего не выбрано.</h2>
            <p>
              Выберите сообщение в списке: <kbd aria-hidden="true">j</kbd>{' '}
              <kbd aria-hidden="true">k</kbd>
            </p>
          </div>
        )}
      </section>
    );
  }

  return (
    <Selected
      match={match}
      open={open}
      canAddKeywords={canAddKeywords}
      onRead={onRead}
      readPending={readPending}
      onBack={onBack}
      onPrev={onPrev}
      onNext={onNext}
      hasPrev={hasPrev}
      hasNext={hasNext}
    />
  );
}

function Selected({
  match,
  open,
  canAddKeywords,
  onRead,
  readPending,
  onBack,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
}: Omit<ReadingSheetProps, 'match'> & { match: Match }): JSX.Element {
  const name = sourceName(match);
  const terms = termsOf(match);
  const unread = match.is_read === 0;
  const textRef = useRef<HTMLParagraphElement>(null);

  return (
    <section className={cx('reading-sheet', open && 'is-open')} aria-label="Выбранное сообщение">
      <header className="reading-sheet__head">
        <IconButton
          label="Назад к списку"
          size="lg"
          className="reading-sheet__back"
          onClick={onBack}
        >
          <IconArrowLeft />
        </IconButton>
        <div className="reading-sheet__who">
          <h2>{name}</h2>
          {match.source_username && <p>@{match.source_username}</p>}
        </div>
        <Pill>{match.subscription_name}</Pill>
        <div className="reading-sheet__nav">
          <IconButton
            label="Предыдущее сообщение"
            aria-keyshortcuts="k"
            disabled={!hasPrev}
            onClick={onPrev}
          >
            <IconArrowUp />
          </IconButton>
          <IconButton
            label="Следующее сообщение"
            aria-keyshortcuts="j"
            disabled={!hasNext}
            onClick={onNext}
          >
            <IconArrowDown />
          </IconButton>
        </div>
      </header>

      <div className="reading-sheet__body">
        <MessageBubble
          name={name}
          text={match.text}
          terms={terms}
          timestamp={match.message_date}
          hasMedia={match.has_media === 1}
          textRef={textRef}
        />
        {canAddKeywords && (
          <KeywordPopup
            key={match.id}
            scope={textRef}
            subscriptionId={match.subscription_id}
            subscriptionName={match.subscription_name}
          />
        )}

        {terms.length > 0 && (
          <div className="reading-sheet__block">
            <h3>Найденные слова</h3>
            <ul className="reading-sheet__terms">
              {terms.map((term) => (
                <li key={term}>
                  <Chip tone="soft">{term}</Chip>
                </li>
              ))}
            </ul>
          </div>
        )}

        {match.duplicate_count > 0 && <Duplicates match={match} />}
      </div>

      <footer className="reading-sheet__actions">
        <Button
          variant="accent"
          keyHint="o"
          href={match.link}
          target="_blank"
          rel="noreferrer"
          aria-keyshortcuts="o"
        >
          Открыть в Telegram
        </Button>
        {unread ? (
          <Button
            keyHint="e"
            onClick={onRead}
            disabled={readPending}
            aria-busy={readPending || undefined}
            aria-keyshortcuts="e"
          >
            Прочитано
          </Button>
        ) : (
          <p className="reading-sheet__state">Прочитано</p>
        )}
      </footer>
    </section>
  );
}

function Duplicates({ match }: { match: Match }): JSX.Element {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ['duplicates', match.id],
    queryFn: () => api.duplicates(match.id),
  });

  const count = match.duplicate_count;
  const list = data ?? [];

  return (
    <div className="reading-sheet__block">
      <h3>Дубли</h3>
      <button
        type="button"
        className="reading-sheet__dups-toggle"
        aria-expanded={open}
        aria-controls={`dups-${match.id}`}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="reading-sheet__stack" aria-hidden="true">
          {list.slice(0, 3).map((duplicate) => (
            <Avatar key={duplicate.id} name={sourceName(duplicate)} size="xs" />
          ))}
        </span>
        <span className="reading-sheet__dups-text">
          Это же сообщение ещё в {count} {pluralRu(count, DUPLICATE_FORMS)}
        </span>
        <IconChevronDown className="reading-sheet__dups-chevron" />
      </button>
      <ul className="reading-sheet__dups" id={`dups-${match.id}`} hidden={!open}>
        {list.map((duplicate) => (
          <li key={duplicate.id}>
            <a href={duplicate.link} target="_blank" rel="noreferrer">
              <Avatar name={sourceName(duplicate)} size="sm" />
              <span>{sourceName(duplicate)}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
