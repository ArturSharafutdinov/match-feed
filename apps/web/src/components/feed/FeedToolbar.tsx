import { useState, type Ref } from 'react';
import { useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import { MenuButton } from '../shell/MenuButton';
import { Button } from '../ui/Button';
import { Count } from '../ui/Count';
import { IconChevronDown } from '../ui/icons';
import { SearchField } from '../ui/SearchField';
import { Segmented } from '../ui/Segmented';
import { TextField } from '../ui/TextField';
import './feed-toolbar.css';

const en = {
  unread: 'unread',
  readAll: 'Mark all as read',
  search: 'Search the archive',
  show: 'Show',
  scopeNew: 'New',
  scopeAll: 'All',
  period: 'Dates',
  from: 'From date',
  to: 'To date',
};
const ru: typeof en = {
  unread: 'непрочитанных',
  readAll: 'Прочитать всё',
  search: 'Поиск по архиву',
  show: 'Показывать',
  scopeNew: 'Новые',
  scopeAll: 'Все',
  period: 'Период',
  from: 'Показать с даты',
  to: 'Показать по дату',
};
const toolbarText = { en, ru };

export interface FeedToolbarProps {
  /** Screen title. Without it (the feed inside a subscription page) only “Mark all as read” remains. */
  title?: string;
  unreadCount: number;
  search: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onSearchClear: () => void;
  searchRef: Ref<HTMLInputElement>;
  unreadOnly: boolean;
  onUnreadOnlyChange: (value: boolean) => void;
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onReadAll: () => void;
  readAllPending: boolean;
}

type Scope = 'new' | 'all';

/** Header of the list column: title, “Mark all as read”, search, “New | All” and the date range. */
export function FeedToolbar({
  title,
  unreadCount,
  search,
  onSearchChange,
  onSearchSubmit,
  onSearchClear,
  searchRef,
  unreadOnly,
  onUnreadOnlyChange,
  from,
  to,
  onFromChange,
  onToChange,
  onReadAll,
  readAllPending,
}: FeedToolbarProps): JSX.Element {
  const [periodOpen, setPeriodOpen] = useState(Boolean(from || to));
  const t = useText(toolbarText);

  return (
    <div className="feed-toolbar">
      <div className={cx('feed-toolbar__head', !title && 'feed-toolbar__head--bare')}>
        {title && (
          <>
            <MenuButton />
            <h1 className="feed-toolbar__title">{title}</h1>
            <Count value={unreadCount} variant="soft" srSuffix={t.unread} />
          </>
        )}
        <span className="feed-toolbar__grow" />
        <Button
          variant="text"
          onClick={onReadAll}
          disabled={unreadCount === 0 || readAllPending}
          aria-busy={readAllPending || undefined}
        >
          {t.readAll}
        </Button>
      </div>

      <form
        role="search"
        aria-label={t.search}
        onSubmit={(event) => {
          event.preventDefault();
          onSearchSubmit();
        }}
      >
        <SearchField
          ref={searchRef}
          label={t.search}
          placeholder={t.search}
          value={search}
          onChange={onSearchChange}
          onClear={onSearchClear}
        />
      </form>

      <div className="feed-toolbar__filters">
        <Segmented<Scope>
          label={t.show}
          value={unreadOnly ? 'new' : 'all'}
          onChange={(value) => onUnreadOnlyChange(value === 'new')}
          options={[
            { value: 'new', label: t.scopeNew },
            { value: 'all', label: t.scopeAll },
          ]}
        />
        <button
          type="button"
          className="feed-toolbar__period-toggle"
          aria-expanded={periodOpen}
          aria-controls="feed-period"
          onClick={() => setPeriodOpen((current) => !current)}
        >
          {t.period}
          <IconChevronDown />
        </button>
      </div>

      <div className="feed-toolbar__period" id="feed-period" hidden={!periodOpen}>
        <TextField
          label={t.from}
          hideLabel
          type="date"
          value={from}
          onChange={(event) => onFromChange(event.target.value)}
        />
        <TextField
          label={t.to}
          hideLabel
          type="date"
          value={to}
          onChange={(event) => onToChange(event.target.value)}
        />
      </div>
    </div>
  );
}
