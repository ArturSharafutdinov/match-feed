import type { ReactNode } from 'react';
import { Banners } from './Banners';
import { Sidebar } from './Sidebar';
import { ShellProvider } from './shell/ShellContext';
import './layout.css';

/**
 * Каркас приложения: боковая колонка и основная область. Окно не прокручивается,
 * прокручиваются внутренние области: каждая страница сама решает какие.
 */
export function Layout({
  isAdmin,
  throttled,
  children,
}: {
  isAdmin: boolean;
  throttled: string[];
  children: ReactNode;
}): JSX.Element {
  return (
    <ShellProvider>
      <div className="app">
        <a className="skip-link" href="#main">
          К содержимому
        </a>
        <Sidebar isAdmin={isAdmin} />
        <main className="app__main" id="main" tabIndex={-1}>
          <Banners throttled={throttled} />
          <div className="app__content">{children}</div>
        </main>
      </div>
    </ShellProvider>
  );
}
