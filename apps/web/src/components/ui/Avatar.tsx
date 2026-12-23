import { cx } from '../../lib/cx';
import { monogram, toneFor } from '../../lib/avatar';
import './avatar.css';

export interface AvatarProps {
  /** Название источника или подписки: из него берутся инициалы и цвет. */
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Приглушённый вид (подписка на паузе): контур вместо заливки. */
  muted?: boolean;
  className?: string;
}

/** Круг-монограмма. Декоративный: название всегда стоит рядом текстом. */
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
