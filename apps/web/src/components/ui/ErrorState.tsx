import type { ReactNode } from 'react';
import { useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import { Button } from './Button';
import { Note } from './Note';
import './error-state.css';

const errorStateText = { en: { retry: 'Try again' }, ru: { retry: 'Повторить' } };

export interface ErrorStateProps {
  /** What happened: “Couldn’t load the feed.” */
  title: string;
  /** What to do: “The server didn’t respond. Check your connection and try again.” */
  children?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  /** A retry is running: the button is busy and disabled. */
  retrying?: boolean;
  className?: string;
}

/** A list that failed to load: names the problem and offers a retry, no apologies. */
export function ErrorState({
  title,
  children,
  onRetry,
  retryLabel,
  retrying,
  className,
}: ErrorStateProps): JSX.Element {
  const t = useText(errorStateText);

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
              {retryLabel ?? t.retry}
            </Button>
          )
        }
      >
        {children}
      </Note>
    </div>
  );
}
