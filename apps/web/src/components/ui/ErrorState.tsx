import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { Button } from './Button';
import { Note } from './Note';
import './error-state.css';

export interface ErrorStateProps {
  /** Что произошло: «Не удалось загрузить ленту.» */
  title: string;
  /** Что делать: «Сервер не ответил. Проверьте соединение и повторите попытку.» */
  children?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  /** Повтор выполняется: кнопка занята и недоступна. */
  retrying?: boolean;
  className?: string;
}

/** Ошибка загрузки списка: называет проблему и предлагает повторить, без извинений. */
export function ErrorState({
  title,
  children,
  onRetry,
  retryLabel = 'Повторить',
  retrying,
  className,
}: ErrorStateProps): JSX.Element {
  return (
    <div className={cx('ui-error', className)}>
      <Note
        tone="danger"
        title={title}
        actions={
          onRetry && (
            <Button
              variant="accent"
              onClick={onRetry}
              disabled={retrying}
              aria-busy={retrying || undefined}
            >
              {retryLabel}
            </Button>
          )
        }
      >
        {children}
      </Note>
    </div>
  );
}
