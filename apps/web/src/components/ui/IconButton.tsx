import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from '../../lib/cx';
import './icon-button.css';

interface Shared {
  /** Название действия: уходит в aria-label и подсказку. Без него иконку не понять. */
  label: string;
  size?: 'md' | 'lg';
  /** Сама иконка (компонент из icons.tsx). */
  children: ReactNode;
  className?: string;
}

type Excluded = 'children' | 'className' | 'aria-label' | 'title';
type AsButton = Shared &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, Excluded> & { href?: undefined };
type AsAnchor = Shared &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, Excluded | 'href'> & { href: string };

export type IconButtonProps = AsButton | AsAnchor;

/** Круглая кнопка-иконка. Для ссылок (например, «Открыть в Telegram») передают `href`. */
export function IconButton(props: IconButtonProps): JSX.Element {
  if (props.href !== undefined) {
    const { label, size = 'md', children, className, ...dom } = props;
    return (
      <a
        {...dom}
        aria-label={label}
        title={label}
        className={cx('ui-icon-button', size === 'lg' && 'ui-icon-button--lg', className)}
      >
        {children}
      </a>
    );
  }

  const { label, size = 'md', children, className, ...dom } = props;
  return (
    <button
      type="button"
      {...dom}
      aria-label={label}
      title={label}
      className={cx('ui-icon-button', size === 'lg' && 'ui-icon-button--lg', className)}
    >
      {children}
    </button>
  );
}
