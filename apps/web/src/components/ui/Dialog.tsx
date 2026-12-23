import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import { IconButton } from './IconButton';
import { IconClose } from './icons';
import './dialog.css';

const dialogText = { en: { close: 'Close' }, ru: { close: 'Закрыть' } };

export interface DialogProps {
  open: boolean;
  /** Called on Esc, the close button or a click on the backdrop. */
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Row of buttons at the bottom. */
  footer?: ReactNode;
  width?: 'sm' | 'md';
}

/**
 * Modal on the native `<dialog>`: the browser provides the focus trap, Esc and an
 * inert background, and returns focus to the opener on close.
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
  const t = useText(dialogText);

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
      // `close` also fires after a programmatic close: `open` is already false then.
      onClose={() => {
        if (open) onClose();
      }}
      // A click on <dialog> itself (not the panel inside) is a click on the backdrop.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ui-dialog__panel">
        <div className="ui-dialog__head">
          <h2 className="ui-dialog__title" id={titleId}>
            {title}
          </h2>
          <IconButton label={t.close} onClick={onClose}>
            <IconClose />
          </IconButton>
        </div>
        <div className="ui-dialog__body">{children}</div>
        {footer && <div className="ui-dialog__footer">{footer}</div>}
      </div>
    </dialog>
  );
}
