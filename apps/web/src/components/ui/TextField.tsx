import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import './field.css';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** Подпись обязательна: без неё поле не понять скринридеру. */
  label: string;
  /** Скрывает подпись визуально, оставляя её для скринридера (поиск, фильтры). */
  hideLabel?: boolean;
  hint?: ReactNode;
  /** Текст ошибки: красит границу, читается как оповещение. */
  error?: string | null;
  size?: 'md' | 'lg';
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  {
    label,
    hideLabel,
    hint,
    error,
    size = 'md',
    id,
    className,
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
      <input
        {...rest}
        ref={ref}
        id={fieldId}
        className={cx('ui-field__control', size === 'lg' && 'ui-field__control--lg')}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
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
