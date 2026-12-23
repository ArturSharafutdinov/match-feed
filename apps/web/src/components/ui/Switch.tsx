import { cx } from '../../lib/cx';
import './switch.css';

export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Text next to the switch. It conveys the state too: “Subscription active” / “Subscription paused”. */
  label: string;
  /** Hides the label visually; the accessible name remains. */
  hideLabel?: boolean;
  /**
   * Full accessible name for when many switches share a visible label (“on” in every
   * row of a list). Must contain the visible label.
   */
  accessibleName?: string;
  disabled?: boolean;
  /** The change is sent and awaiting a response. */
  busy?: boolean;
  className?: string;
}

/**
 * A switch applies immediately, without a “Save” button
 * (unlike a checkbox, which changes a form value).
 */
export function Switch({
  checked,
  onChange,
  label,
  hideLabel,
  accessibleName,
  disabled,
  busy,
  className,
}: SwitchProps): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={accessibleName}
      aria-busy={busy || undefined}
      disabled={disabled}
      className={cx('ui-switch', className)}
      onClick={() => onChange(!checked)}
    >
      <span className="ui-switch__track" aria-hidden="true" />
      <span className={cx('ui-switch__label', hideLabel && 'sr-only')}>{label}</span>
    </button>
  );
}
