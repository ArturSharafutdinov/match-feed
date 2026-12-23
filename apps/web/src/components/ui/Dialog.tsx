import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { IconButton } from './IconButton';
import { IconClose } from './icons';
import './dialog.css';

export interface DialogProps {
  open: boolean;
  /** Вызывается на закрытие: Esc, кнопка «Закрыть» или клик по фону. */
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Ряд кнопок внизу. */
  footer?: ReactNode;
  width?: 'sm' | 'md';
}

/**
 * Модальное окно на нативном `<dialog>`: ловушку фокуса, Esc и недоступность
 * фона даёт браузер, а фокус после закрытия возвращается на открывший элемент.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  width = 'sm',
}: DialogProps): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={cx('ui-dialog', width === 'md' && 'ui-dialog--md')}
      aria-labelledby={titleId}
      // Событие close приходит и после программного закрытия: тогда `open` уже false, повторно не зовём.
      onClose={() => {
        if (open) onClose();
      }}
      // Клик по самому <dialog> (а не по панели внутри) — это клик по фону.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ui-dialog__panel">
        <div className="ui-dialog__head">
          <h2 className="ui-dialog__title" id={titleId}>
            {title}
          </h2>
          <IconButton label="Закрыть" onClick={onClose}>
            <IconClose />
          </IconButton>
        </div>
        <div className="ui-dialog__body">{children}</div>
        {footer && <div className="ui-dialog__footer">{footer}</div>}
      </div>
    </dialog>
  );
}
