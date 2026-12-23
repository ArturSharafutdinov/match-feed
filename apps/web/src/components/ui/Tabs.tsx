import { NavLink } from 'react-router-dom';
import { cx } from '../../lib/cx';
import './tabs.css';

interface TabItem {
  to: string;
  label: string;
  /** Match the exact path only (for a first tab whose path prefixes the others). */
  end?: boolean;
}

export interface TabsProps {
  /** Accessible name of the navigation, e.g. “Subscription sections”. */
  label: string;
  items: TabItem[];
  className?: string;
}

/**
 * Tabs that navigate between pages: plain links, not `role=tablist`. NavLink gives
 * the active one `aria-current="page"`; on screen a pill and font weight mark it.
 */
export function Tabs({ label, items, className }: TabsProps): JSX.Element {
  return (
    <nav className={cx('ui-tabs', className)} aria-label={label}>
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} className="ui-tabs__item">
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}
