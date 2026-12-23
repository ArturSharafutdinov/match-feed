import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { MenuButton } from './MenuButton';
import './page.css';

export interface PageProps {
  title: string;
  /** A line under the title saying what the page is for. */
  lead?: string;
  /** Actions on the right of the header. */
  actions?: ReactNode;
  /** `wide` is the working column (lists, forms); `reading` is a narrow one for long text. */
  width?: 'wide' | 'reading';
  children: ReactNode;
}

/**
 * Frame of an inner page without tabs: the header sits on the background and the content on a
 * white sheet with its own scroll. The subscription page is laid out the same way.
 */
export function Page({ title, lead, actions, width = 'wide', children }: PageProps): JSX.Element {
  return (
    <div className="page">
      <header className="page__head">
        <MenuButton />
        <div className="page__who">
          <h1 className="page__title">{title}</h1>
          {lead && <p className="page__lead">{lead}</p>}
        </div>
        {actions && <div className="page__actions">{actions}</div>}
      </header>

      <div className="page__sheet">
        <div className={cx('page__column', width === 'reading' && 'page__column--reading')}>
          {children}
        </div>
      </div>
    </div>
  );
}
