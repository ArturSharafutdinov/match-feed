import { forwardRef, useId, type ReactNode, type SelectHTMLAttributes } from 'react';
import { cx } from '../../lib/cx';
import { IconChevronDown } from './icons';
import './field.css';
import './select.css';

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  label: string;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | null;
  /** sm — для фильтров и коротких строк управления. */
  size?: 'md' | 'sm';
}

/** Нативный `<select>`: мобильные пикеры и клавиатура работают как привыкли, меняется только вид. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    label,
    hideLabel,
    hint,
    error,
    size = 'md',
    id,
    className,
    children,
    'aria-describedby': describedByProp,
    ...rest
  },
  ref,
) {
  const auto = useId();
  const fieldId = id ?? auto;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [describedByProp, hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cx('ui-field', className)}>
      <label className={cx('ui-field__label', hideLabel && 'sr-only')} htmlFor={fieldId}>
        {label}
      </label>
      <div className="ui-select">
        <select
          {...rest}
          ref={ref}
          id={fieldId}
          className={cx(
            'ui-field__control',
            'ui-select__control',
            size === 'sm' && 'ui-select__control--sm',
          )}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        >
          {children}
        </select>
        <IconChevronDown className="ui-select__chevron" />
      </div>
      {hint && (
        <p className="ui-field__hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="ui-field__error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
