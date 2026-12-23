import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Match } from '../../api';
import { useText } from '../../i18n/locale';
import { pluralEn, pluralRu } from '../../i18n/plural';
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

const en = {
  selected: 'Selected message',
  nothing: 'Nothing selected.',
  pick: 'Pick a message from the list:',
  back: 'Back to the list',
  previous: 'Previous message',
  next: 'Next message',
  terms: 'Matched keywords',
  open: 'Open in Telegram',
  markRead: 'Mark as read',
  read: 'Read',
  duplicates: 'Duplicates',
  sameMessage: (count: number) =>
    `The same message is in ${count} other ${pluralEn(count, 'source', 'sources')}`,
};
const ru: typeof en = {
  selected: 'Выбранное сообщение',
  nothing: 'Ничего не выбрано.',
  pick: 'Выберите сообщение в списке:',
  back: 'Назад к списку',
  previous: 'Предыдущее сообщение',
  next: 'Следующее сообщение',
  terms: 'Найденные слова',
  open: 'Открыть в Telegram',
  markRead: 'Прочитано',
  read: 'Прочитано',
  duplicates: 'Дубли',
  sameMessage: (count) =>
    `Это же сообщение ещё в ${count} ${pluralRu(count, ['источнике', 'источниках', 'источниках'])}`,
};
const sheetText = { en, ru };

export interface ReadingSheetProps {
  /** The selected message; without one the sheet asks to pick it. */
  match: Match | undefined;
  /** On a phone the sheet is a separate screen, shown only when this is set. */
  open: boolean;
  /** The list is still loading: show a skeleton instead of asking to pick a message. */
  loading?: boolean;
  /** Keywords can be added straight from the text only for the user's own subscription. */
  canAddKeywords?: boolean;
  onRead: () => void;
  readPending: boolean;
  /** Back to the list (the button is visible on phones only). */
  onBack: () => void;
  onPrev: () => void;
  onNext: () => void;
  hasPrev: boolean;
  hasNext: boolean;
}

/** The reading sheet: the post as a message bubble, matched words, duplicates and actions. */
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
  const t = useText(sheetText);

  if (!match) {
    return (
      <section className={cx('reading-sheet', open && 'is-open')} aria-label={t.selected}>
        {loading ? (
          <SkeletonSheet />
        ) : (
          <div className="reading-sheet__none">
            <h2>{t.nothing}</h2>
            <p>
              {t.pick} <kbd aria-hidden="true">j</kbd> <kbd aria-hidden="true">k</kbd>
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
  const t = useText(sheetText);

  return (
    <section className={cx('reading-sheet', open && 'is-open')} aria-label={t.selected}>
      <header className="reading-sheet__head">
        <IconButton label={t.back} size="lg" className="reading-sheet__back" onClick={onBack}>
          <IconArrowLeft />
        </IconButton>
        <div className="reading-sheet__who">
          <h2>{name}</h2>
          {match.source_username && <p>@{match.source_username}</p>}
        </div>
        <Pill>{match.subscription_name}</Pill>
        <div className="reading-sheet__nav">
          <IconButton label={t.previous} aria-keyshortcuts="k" disabled={!hasPrev} onClick={onPrev}>
            <IconArrowUp />
          </IconButton>
          <IconButton label={t.next} aria-keyshortcuts="j" disabled={!hasNext} onClick={onNext}>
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
            <h3>{t.terms}</h3>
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
          {t.open}
        </Button>
        {unread ? (
          <Button
            keyHint="e"
            onClick={onRead}
            disabled={readPending}
            aria-busy={readPending || undefined}
            aria-keyshortcuts="e"
          >
            {t.markRead}
          </Button>
        ) : (
          <p className="reading-sheet__state">{t.read}</p>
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
  const t = useText(sheetText);
  const list = data ?? [];

  return (
    <div className="reading-sheet__block">
      <h3>{t.duplicates}</h3>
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
        <span className="reading-sheet__dups-text">{t.sameMessage(count)}</span>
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
