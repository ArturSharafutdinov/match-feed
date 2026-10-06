import { NavLink } from 'react-router-dom';
import { cx } from '../../lib/cx';
import './tabs.css';

export interface TabItem {
  to: string;
  label: string;
  /** Совпадать только с точным адресом (для первой вкладки, чей путь — префикс остальных). */
  end?: boolean;
}

export interface TabsProps {
  /** Имя навигации для скринридера, например «Разделы подписки». */
  label: string;
  items: TabItem[];
  className?: string;
}

/**
 * Вкладки как навигация между страницами: обычные ссылки, а не `role=tablist`.
 * Активная получает `aria-current="page"` от NavLink; на экране её выделяют плашка и вес шрифта.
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
