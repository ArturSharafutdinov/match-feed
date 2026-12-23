import { useText } from '../../i18n/locale';
import './boot-screen.css';

const en = { loading: 'Loading the app…' };
const ru: typeof en = { loading: 'Загружаю приложение…' };
const bootText = { en, ru };

/** First load: a logo and a “typing” bot are shown while the session is checked. */
export function BootScreen(): JSX.Element {
  const t = useText(bootText);

  return (
    <main className="boot" aria-busy="true">
      <p className="boot__logo">Match Feed</p>
      <span className="boot__typing" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <p className="sr-only" role="status">
        {t.loading}
      </p>
    </main>
  );
}
