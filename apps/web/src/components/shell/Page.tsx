import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { MenuButton } from './MenuButton';
import './page.css';

export interface PageProps {
  title: string;
  /** Фраза под заголовком: для чего эта страница. */
  lead?: string;
  /** Действия справа в шапке. */
  actions?: ReactNode;
  /** wide — рабочая колонка (списки, формы), reading — узкая колонка для длинного текста. */
  width?: 'wide' | 'reading';
  children: ReactNode;
}

/**
 * Каркас внутренней страницы без вкладок: шапка лежит на фоне, содержимое — на белом листе
 * со своей прокруткой. Так же устроена страница подписки.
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
