import { useId, useState, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { IconChevronDown } from './icons';
import './disclosure.css';

export interface DisclosureProps {
  /** Header content inside the toggle button. Phrasing content only: no buttons or links. */
  header: ReactNode;
  /** Right of the toggle but outside it, so that a switch is not nested in a button. */
  aside?: ReactNode;
  /** Controlled state. Without it the component keeps its own (`defaultOpen`). */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
  className?: string;
}

/**
 * Flat accordion row, separated by lines rather than cards. Lay out a list of rows
 * with `ui-disclosure-list` on a `<ul>` and an `<li>` around each.
 */
export function Disclosure({
  header,
  aside,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  children,
  className,
}: DisclosureProps): JSX.Element {
  const [inner, setInner] = useState(defaultOpen);
  const open = openProp ?? inner;
  const panelId = useId();

  const toggle = () => {
    const next = !open;
    if (openProp === undefined) setInner(next);
    onOpenChange?.(next);
  };

  return (
    <div className={cx('ui-disclosure', className)}>
      <div className="ui-disclosure__head">
        <button
          type="button"
          className="ui-disclosure__toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={toggle}
        >
          <span className="ui-disclosure__header">{header}</span>
          <IconChevronDown className="ui-disclosure__chevron" />
        </button>
        {aside && <div className="ui-disclosure__aside">{aside}</div>}
      </div>
      <div id={panelId} className="ui-disclosure__panel" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
