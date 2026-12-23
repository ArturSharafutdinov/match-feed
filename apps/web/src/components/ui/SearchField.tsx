import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { cx } from '../../lib/cx';
import { IconButton } from './IconButton';
import { IconClose, IconSearch } from './icons';
import './field.css';
import './search-field.css';

export interface SearchFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'size' | 'type' | 'value' | 'onChange'
> {
  /** Скрыта визуально, но обязательна для скринридера. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Вызывается после очистки кнопкой. */
  onClear?: () => void;
}

/**
 * Поле поиска. Оборачивать в `<form role="search">` должен вызывающий код.
 * Ref отдаётся наружу, чтобы поле можно было сфокусировать по клавише «/».
 */
export const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { label, value, onChange, onClear, className, ...rest },
  ref,
) {
  const id = useId();

  return (
    <div className={cx('ui-search', className)}>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <IconSearch className="ui-search__icon" />
      <input
        {...rest}
        ref={ref}
        id={id}
        type="search"
        className="ui-field__control ui-search__input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-keyshortcuts="/"
      />
      {value ? (
        <IconButton
          className="ui-search__clear"
          label="Очистить поиск"
          onClick={() => {
            onChange('');
            onClear?.();
          }}
        >
          <IconClose />
        </IconButton>
      ) : (
        <kbd className="ui-search__key" aria-hidden="true">
          /
        </kbd>
      )}
    </div>
  );
});
