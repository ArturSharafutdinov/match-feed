import type { ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';
import './confirm-dialog.css';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** Что произойдёт, прямым текстом: «Подписка «X» удалится вместе со всеми совпадениями.» */
  children: ReactNode;
  /** Глагол действия: «Удалить подписку», а не «ОК». */
  confirmLabel: string;
  cancelLabel?: string;
  /** danger — для необратимых действий. */
  tone?: 'default' | 'danger';
  /** Действие выполняется: кнопка подтверждения занята и недоступна. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Подтверждение вместо `window.confirm`. Фокус при открытии — на безопасном действии. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Отмена',
  tone = 'default',
  busy,
  onConfirm,
  onCancel,
}: ConfirmDialogProps): JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button autoFocus onClick={onCancel}>
            {cancelLabel}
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
