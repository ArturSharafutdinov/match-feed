import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cx } from '../../lib/cx';
import './button.css';

type Variant = 'accent' | 'outline' | 'text' | 'danger';

interface Shared {
  /** accent: the screen’s main action; outline: regular; text: secondary; danger: irreversible. */
  variant?: Variant;
  size?: 'md' | 'sm';
  /** Key hint inside the button; hidden on phones. */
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

/** Separates the button’s own props from those passed on to the element. */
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
 * A `<button>` by default, a plain (external) link with `href`, a router link with
 * `to`. A link looks like a button but stays a link: no nested `<a><button>`.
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
