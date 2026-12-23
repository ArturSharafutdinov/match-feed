import { useState, type Ref } from 'react';
import { cx } from '../../lib/cx';
import { MenuButton } from '../shell/MenuButton';
import { Button } from '../ui/Button';
import { Count } from '../ui/Count';
import { IconChevronDown } from '../ui/icons';
import { SearchField } from '../ui/SearchField';
import { Segmented } from '../ui/Segmented';
import { TextField } from '../ui/TextField';
import './feed-toolbar.css';

export interface FeedToolbarProps {
  /** Заголовок экрана. Без него (лента внутри страницы подписки) остаётся только «Прочитать всё». */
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

/** Шапка колонки списка: заголовок, «Прочитать всё», поиск, «Новые | Все» и период. */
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

  return (
    <div className="feed-toolbar">
      <div className={cx('feed-toolbar__head', !title && 'feed-toolbar__head--bare')}>
        {title && (
          <>
            <MenuButton />
            <h1 className="feed-toolbar__title">{title}</h1>
            <Count value={unreadCount} variant="soft" srSuffix="непрочитанных" />
          </>
        )}
        <span className="feed-toolbar__grow" />
        <Button
          variant="text"
          onClick={onReadAll}
          disabled={unreadCount === 0 || readAllPending}
          aria-busy={readAllPending || undefined}
        >
          Прочитать всё
        </Button>
      </div>

      <form
        role="search"
        aria-label="Поиск по архиву"
        onSubmit={(event) => {
          event.preventDefault();
          onSearchSubmit();
        }}
      >
        <SearchField
          ref={searchRef}
          label="Поиск по архиву"
          placeholder="Поиск по архиву"
          value={search}
          onChange={onSearchChange}
          onClear={onSearchClear}
        />
      </form>

      <div className="feed-toolbar__filters">
        <Segmented<Scope>
          label="Показывать"
          value={unreadOnly ? 'new' : 'all'}
          onChange={(value) => onUnreadOnlyChange(value === 'new')}
          options={[
            { value: 'new', label: 'Новые' },
            { value: 'all', label: 'Все' },
          ]}
        />
        <button
          type="button"
          className="feed-toolbar__period-toggle"
          aria-expanded={periodOpen}
          aria-controls="feed-period"
          onClick={() => setPeriodOpen((current) => !current)}
        >
          Период
          <IconChevronDown />
        </button>
      </div>

      <div className="feed-toolbar__period" id="feed-period" hidden={!periodOpen}>
        <TextField
          label="Показать с даты"
          hideLabel
          type="date"
          value={from}
          onChange={(event) => onFromChange(event.target.value)}
        />
        <TextField
          label="Показать по дату"
          hideLabel
          type="date"
          value={to}
          onChange={(event) => onToChange(event.target.value)}
        />
      </div>
    </div>
  );
}
