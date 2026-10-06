import { cx } from '../../lib/cx';
import './switch.css';

export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Текст рядом с переключателем. Состояние читается и по нему: «Подписка активна» / «Подписка на паузе». */
  label: string;
  /** Скрывает подпись визуально; имя для скринридера остаётся. */
  hideLabel?: boolean;
  disabled?: boolean;
  /** Изменение отправлено и ждёт ответа. */
  busy?: boolean;
  className?: string;
}

/**
 * Переключатель, который применяется сразу, без кнопки «Сохранить»
 * (в отличие от флажка, который меняет значение формы).
 */
export function Switch({ checked, onChange, label, hideLabel, disabled, busy, className }: SwitchProps): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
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
