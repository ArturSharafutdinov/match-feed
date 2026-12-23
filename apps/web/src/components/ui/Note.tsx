import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { IconTriangle } from './icons';
import './note.css';

export interface NoteProps {
  /** info — пояснение или предупреждение (мятная плашка), danger — сбой (красноватая). */
  tone?: 'info' | 'danger';
  /** Короткий заголовок, жирным в начале текста. */
  title?: string;
  children: ReactNode;
  /** Кнопки под текстом. */
  actions?: ReactNode;
  className?: string;
}

/** Мягкая плашка. `status` для пояснений, `alert` для сбоев: скринридер зачитает её сам. */
export function Note({
  tone = 'info',
  title,
  children,
  actions,
  className,
}: NoteProps): JSX.Element {
  return (
    <div
      className={cx('ui-note', tone === 'danger' && 'ui-note--danger', className)}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      {tone === 'danger' && <IconTriangle className="ui-note__icon" />}
      <div className="ui-note__body">
        <p className="ui-note__text">
          {title && <strong className="ui-note__title">{title} </strong>}
          {children}
        </p>
        {actions && <div className="ui-note__actions">{actions}</div>}
      </div>
    </div>
  );
}
