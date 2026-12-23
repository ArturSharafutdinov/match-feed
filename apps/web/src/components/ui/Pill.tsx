import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import './pill.css';

export interface PillProps {
  /** neutral: quiet label; outline: bordered (readable on tinted backgrounds); soft: mint. */
  variant?: 'neutral' | 'outline' | 'soft';
  /** Icon on the left (12px). */
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Small non-interactive label: a subscription name, “paused”, “in set …”. */
export function Pill({ variant = 'neutral', icon, children, className }: PillProps): JSX.Element {
  return (
    <span className={cx('ui-pill', `ui-pill--${variant}`, className)}>
      {icon}
      {children}
    </span>
  );
}
