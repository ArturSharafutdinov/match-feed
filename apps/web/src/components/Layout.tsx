import type { ReactNode } from 'react';
import { useText } from '../i18n/locale';
import { Banners } from './Banners';
import { Sidebar } from './Sidebar';
import { ShellProvider } from './shell/ShellContext';
import './layout.css';

const en = { skip: 'Skip to content' };
const ru: typeof en = { skip: 'К содержимому' };
const layoutText = { en, ru };

/**
 * The app shell: a sidebar and the main area. The window itself never scrolls;
 * inner areas do, and each page decides which ones.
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
  const t = useText(layoutText);

  return (
    <ShellProvider>
      <div className="app">
        <a className="skip-link" href="#main">
          {t.skip}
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
