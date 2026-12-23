import { cx } from '../../lib/cx';
import './count.css';

export interface CountProps {
  value: number;
  /** accent — заливка (боковая колонка), soft — тихая (рядом с заголовком). */
  variant?: 'accent' | 'soft';
  /** Нулевой счётчик по умолчанию не показывается: пусто — это победа, а не «0». */
  showZero?: boolean;
  /** Слова для скринридера после числа, например «непрочитанных». */
  srSuffix?: string;
  className?: string;
}

/** Пилюля-счётчик непрочитанного. */
export function Count({
  value,
  variant = 'accent',
  showZero,
  srSuffix,
  className,
}: CountProps): JSX.Element | null {
  if (value <= 0 && !showZero) return null;

  return (
    <span className={cx('ui-count', variant === 'soft' && 'ui-count--soft', className)}>
      {value > 99 ? '99+' : value}
      {srSuffix && <span className="sr-only"> {srSuffix}</span>}
    </span>
  );
}
