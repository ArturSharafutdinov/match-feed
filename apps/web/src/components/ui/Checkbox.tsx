import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { IconCheck } from './icons';
import './checkbox.css';

export interface CheckboxProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'size'
> {
  label: ReactNode;
  hint?: ReactNode;
}

/** Checkbox with a label. The native input stays in the DOM, so keyboard, forms and screen readers work. */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, hint, id, className, 'aria-describedby': describedByProp, ...rest },
  ref,
) {
  const auto = useId();
  const fieldId = id ?? auto;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const describedBy = [describedByProp, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cx('ui-checkbox', className)}>
      <label className="ui-checkbox__row" htmlFor={fieldId}>
        <input
          {...rest}
          ref={ref}
          id={fieldId}
          type="checkbox"
          className="ui-checkbox__input"
          aria-describedby={describedBy}
        />
        <span className="ui-checkbox__box" aria-hidden="true">
          <IconCheck />
        </span>
        <span className="ui-checkbox__label">{label}</span>
      </label>
      {hint && (
        <p className="ui-checkbox__hint" id={hintId}>
          {hint}
        </p>
      )}
    </div>
  );
});
