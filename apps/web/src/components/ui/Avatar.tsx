import { cx } from '../../lib/cx';
import { monogram, toneFor } from '../../lib/avatar';
import './avatar.css';

export interface AvatarProps {
  /** Source or subscription name: the initials and the color come from it. */
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Toned down (paused subscription): an outline instead of a fill. */
  muted?: boolean;
  className?: string;
}

/** Monogram circle. Decorative: the name always stands next to it as text. */
export function Avatar({ name, size = 'md', muted, className }: AvatarProps): JSX.Element {
  return (
    <span
      className={cx(
        'ui-avatar',
        `ui-avatar--${size}`,
        muted ? 'ui-avatar--muted' : `ui-avatar--tone-${toneFor(name)}`,
        className,
      )}
      aria-hidden="true"
    >
      {monogram(name)}
    </span>
  );
}
