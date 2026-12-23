import type { ReactNode } from 'react';
import { useText } from '../../i18n/locale';
import { Button } from './Button';
import { Dialog } from './Dialog';
import './confirm-dialog.css';

const confirmDialogText = { en: { cancel: 'Cancel' }, ru: { cancel: 'Отмена' } };

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** What will happen, plainly: “Subscription X and all its matches will be deleted.” */
  children: ReactNode;
  /** The action verb: “Delete subscription”, not “OK”. */
  confirmLabel: string;
  cancelLabel?: string;
  /** danger: for irreversible actions. */
  tone?: 'default' | 'danger';
  /** The action is running: the confirm button is busy and disabled. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Replaces `window.confirm`. On open, focus is on the safe action. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel,
  tone = 'default',
  busy,
  onConfirm,
  onCancel,
}: ConfirmDialogProps): JSX.Element {
  const t = useText(confirmDialogText);

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button autoFocus onClick={onCancel}>
            {cancelLabel ?? t.cancel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'accent'}
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="ui-confirm__text">{children}</div>
    </Dialog>
  );
}
