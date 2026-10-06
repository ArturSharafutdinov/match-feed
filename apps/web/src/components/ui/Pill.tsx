import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import './pill.css';

export interface PillProps {
  /** neutral — тихая метка, outline — с контуром (читается и на тонированных фонах), soft — мятная. */
  variant?: 'neutral' | 'outline' | 'soft';
  /** Иконка слева (12px). */
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Небольшая неинтерактивная метка: название подписки, «пауза», «в наборе «…»». */
export function Pill({ variant = 'neutral', icon, children, className }: PillProps): JSX.Element {
  return (
    <span className={cx('ui-pill', `ui-pill--${variant}`, className)}>
      {icon}
      {children}
    </span>
  );
}
