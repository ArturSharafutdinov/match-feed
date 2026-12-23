import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cx } from '../../lib/cx';
import './button.css';

type Variant = 'accent' | 'outline' | 'text' | 'danger';

interface Shared {
  /** accent — главное действие экрана, outline — обычное, text — второстепенное, danger — необратимое. */
  variant?: Variant;
  size?: 'md' | 'sm';
  /** Подсказка клавиши внутри кнопки; на телефоне скрыта. */
  keyHint?: string;
  children: ReactNode;
  className?: string;
}

type AsButton = Shared &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className'> & {
    href?: undefined;
    to?: undefined;
  };
type AsAnchor = Shared &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children' | 'className' | 'href'> & {
    href: string;
    to?: undefined;
  };
type AsLink = Shared &
  Omit<LinkProps, 'children' | 'className' | 'to'> & { to: string; href?: undefined };

export type ButtonProps = AsButton | AsAnchor | AsLink;

/** Отделяет собственные свойства кнопки от тех, что уходят на элемент. */
function split<T extends Shared>(props: T) {
  const { variant = 'outline', size = 'md', keyHint, children, className, ...dom } = props;
  const classes = cx(
    'ui-button',
    `ui-button--${variant}`,
    size === 'sm' && 'ui-button--sm',
    className,
  );
  const content = (
    <>
      {children}
      {keyHint && (
        <kbd className="ui-button__key" aria-hidden="true">
          {keyHint}
        </kbd>
      )}
    </>
  );
  return { dom, classes, content };
}

/**
 * Кнопка. По умолчанию `<button>`; с `href` — обычная ссылка (внешняя), с `to` —
 * ссылка роутера. Ссылка выглядит как кнопка, но остаётся ссылкой: никакого
 * вложения `<a><button>`.
 */
export function Button(props: ButtonProps): JSX.Element {
  if (props.to !== undefined) {
    const { dom, classes, content } = split(props);
    return (
      <Link {...dom} to={props.to} className={classes}>
        {content}
      </Link>
    );
  }

  if (props.href !== undefined) {
    const { dom, classes, content } = split(props);
    return (
      <a {...dom} href={props.href} className={classes}>
        {content}
      </a>
    );
  }

  const { dom, classes, content } = split(props);
  return (
    <button type="button" {...dom} className={classes}>
      {content}
    </button>
  );
}
