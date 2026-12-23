import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import { IconButton } from './IconButton';
import { IconClose, IconSearch } from './icons';
import './field.css';
import './search-field.css';

const searchFieldText = { en: { clear: 'Clear search' }, ru: { clear: 'Очистить поиск' } };

export interface SearchFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'size' | 'type' | 'value' | 'onChange'
> {
  /** Visually hidden but required for screen readers. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Called after the clear button empties the field. */
  onClear?: () => void;
}

/**
 * Search field. The caller wraps it in `<form role="search">`.
 * The ref is forwarded so that the “/” key can focus the field.
 */
export const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { label, value, onChange, onClear, className, ...rest },
  ref,
) {
  const id = useId();
  const t = useText(searchFieldText);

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
          label={t.clear}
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
