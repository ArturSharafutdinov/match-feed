import { useEffect, useState } from 'react';
import { api, type LoginCode } from './api';
import { useHotkeys } from './hooks/useHotkeys';
import {
  LoginChat,
  LOGIN_TTL_SEC,
  type CopyState,
  type LoginPhase,
} from './components/login/LoginChat';
import './login/login-page.css';
import { LanguageSwitcher } from './i18n/LanguageSwitcher';
import { getLocale, useText } from './i18n/locale';

const COPIED_FOR_MS = 2000;

const en = {
  codeReady: 'New code ready',
  validFor: (minutes: number) => `The code is valid for ${minutes} more min`,
  copied: 'Command copied',
  skip: 'Skip to sign-in',
  lede: 'Watches public Telegram channels for your keywords. Matches arrive in the feed and in the bot.',
  howTitle: 'How to sign in',
  sendTitle: 'Send the bot the command with the code',
  sendText: 'From any device where you have Telegram.',
  confirmTitle: 'Confirm sign-in in the bot',
  confirmText: 'Press the button under its reply. Never confirm a code someone sent you.',
  openTitle: 'This page opens by itself',
  openText: 'No need to refresh it.',
  noAccess: 'No access?',
  invite: 'You need an invite link from an administrator.',
};
const ru: typeof en = {
  codeReady: 'Новый код готов',
  validFor: (minutes) => `Код действует ещё ${minutes} мин`,
  copied: 'Команда скопирована',
  skip: 'К входу',
  lede: 'Следит за публичными телеграм-каналами по ключевым словам. Совпадения приходят в ленту и в бота.',
  howTitle: 'Как войти',
  sendTitle: 'Отправьте боту команду с кодом',
  sendText: 'С любого устройства, где у вас есть Telegram.',
  confirmTitle: 'Подтвердите вход в боте',
  confirmText: 'Нажмите кнопку под его ответом. Не подтверждайте код, который вам прислали.',
  openTitle: 'Эта страница откроется сама',
  openText: 'Обновлять её не нужно.',
  noAccess: 'Нет доступа?',
  invite: 'Нужна ссылка-приглашение от администратора.',
};
const loginText = { en, ru };

/**
 * Passwordless sign-in: the browser shows a code, the user sends it to the bot and
 * confirms with a button there, and the page waits for that and gets a session.
 */
export function LoginPage({ onLoggedIn }: { onLoggedIn: () => void }): JSX.Element {
  const [login, setLogin] = useState<LoginCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [expiredCode, setExpiredCode] = useState<string | undefined>();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [copy, setCopy] = useState<CopyState>('idle');
  const [announcement, setAnnouncement] = useState('');
  const t = useText(loginText);

  const requestCode = () => {
    setError(null);
    setExpired(false);
    api
      .requestLoginCode()
      .then((result) => {
        setLogin(result);
        setNow(Math.floor(Date.now() / 1000));
        setAnnouncement(loginText[getLocale()].codeReady);
      })
      .catch((cause: Error) => setError(cause.message));
  };

  useEffect(requestCode, []);

  // Wait for the confirmation in Telegram. Sign-in is rare, so polling every two
  // seconds beats holding a connection open for it.
  useEffect(() => {
    if (!login) return;

    const timer = setInterval(() => {
      void api
        .pollLogin(login)
        .then((result) => {
          if (result.status === 'ok') onLoggedIn();
        })
        .catch(() => undefined);
    }, 2000);

    return () => clearInterval(timer);
  }, [login, onLoggedIn]);

  // One-second tick for the countdown; at zero the code is treated as expired.
  useEffect(() => {
    if (!login) return;

    const timer = setInterval(() => {
      const current = Math.floor(Date.now() / 1000);
      setNow(current);

      const left = login.expiresAt - current;
      if (left <= 0) {
        setExpiredCode(login.code);
        setExpired(true);
        setLogin(null);
      } else if (left % 60 === 0) {
        // Announced once a minute, not every second.
        setAnnouncement(loginText[getLocale()].validFor(left / 60));
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [login]);

  // The “copied” state clears itself.
  useEffect(() => {
    if (copy === 'idle') return;
    const timer = window.setTimeout(() => setCopy('idle'), COPIED_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [copy]);

  const phase: LoginPhase = error
    ? 'error'
    : expired
      ? 'expired'
      : login
        ? login.botUsername
          ? 'code'
          : 'nobot'
        : 'preparing';
  const botUrl = login?.botUsername
    ? `https://t.me/${login.botUsername}?text=/login%20${login.code}`
    : undefined;

  const copyCommand = () => {
    if (!login) return;
    navigator.clipboard.writeText(`/login ${login.code}`).then(
      () => {
        setCopy('copied');
        setAnnouncement(loginText[getLocale()].copied);
      },
      () => setCopy('failed'),
    );
  };

  const openBot = () => {
    if (botUrl) window.open(botUrl, '_blank', 'noopener,noreferrer');
  };

  useHotkeys({ c: copyCommand, o: openBot }, phase === 'code' || phase === 'nobot');

  return (
    <>
      <a className="skip-link" href="#main">
        {t.skip}
      </a>
      <main className="login" id="main" tabIndex={-1}>
        <div className="login__split">
          <div className="login__intro">
            <h1 className="login__logo">Match Feed</h1>
            <p className="login__lede">{t.lede}</p>
          </div>

          <LoginChat
            phase={phase}
            code={login?.code ?? expiredCode}
            remaining={login ? Math.max(0, login.expiresAt - now) : 0}
            total={LOGIN_TTL_SEC}
            botUrl={botUrl}
            copy={copy}
            error={error}
            onCopy={copyCommand}
            onRetry={requestCode}
          />

          <div className="login__how">
            <h2 className="sr-only">{t.howTitle}</h2>
            <ol className="login__steps">
              <li>
                <div>
                  <strong>{t.sendTitle}</strong>
                  <p>{t.sendText}</p>
                </div>
              </li>
              <li>
                <div>
                  <strong>{t.confirmTitle}</strong>
                  <p>{t.confirmText}</p>
                </div>
              </li>
              <li>
                <div>
                  <strong>{t.openTitle}</strong>
                  <p>{t.openText}</p>
                </div>
              </li>
            </ol>
            <p className="login__invite">
              <strong>{t.noAccess}</strong> {t.invite}
            </p>
            <LanguageSwitcher className="login__language" />
          </div>
        </div>

        <p className="sr-only" role="status">
          {announcement}
        </p>
      </main>
    </>
  );
}
