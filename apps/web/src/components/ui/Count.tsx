import { cx } from '../../lib/cx';
import './count.css';

export interface CountProps {
  value: number;
  /** accent: filled (sidebar); soft: quiet (next to a heading). */
  variant?: 'accent' | 'soft';
  /** A zero count is hidden by default: empty is a win, not a “0”. */
  showZero?: boolean;
  /** Words for screen readers after the number, e.g. “unread”. */
  srSuffix?: string;
  className?: string;
}

/** Unread counter pill. */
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
