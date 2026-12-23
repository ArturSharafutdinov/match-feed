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

const COPIED_FOR_MS = 2000;

/**
 * Вход без паролей: браузер показывает код, пользователь отправляет его боту и
 * подтверждает вход кнопкой, страница дожидается этого и получает сессию.
 */
export function LoginPage({ onLoggedIn }: { onLoggedIn: () => void }): JSX.Element {
  const [login, setLogin] = useState<LoginCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [expiredCode, setExpiredCode] = useState<string | undefined>();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [copy, setCopy] = useState<CopyState>('idle');
  const [announcement, setAnnouncement] = useState('');

  const requestCode = () => {
    setError(null);
    setExpired(false);
    api
      .requestLoginCode()
      .then((result) => {
        setLogin(result);
        setNow(Math.floor(Date.now() / 1000));
        setAnnouncement('Новый код готов');
      })
      .catch((cause: Error) => setError(cause.message));
  };

  useEffect(requestCode, []);

  // Ждём, пока код подтвердят в телеграме. Опрос раз в две секунды — вход
  // происходит редко, держать ради него отдельное соединение незачем.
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

  // Секундный тик нужен для обратного отсчёта; по нулю код считается устаревшим.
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
        // Озвучиваем раз в минуту, а не каждую секунду.
        setAnnouncement(`Код действует ещё ${left / 60} мин`);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [login]);

  // «Скопировано» гаснет само.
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
        setAnnouncement('Команда скопирована');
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
        К входу
      </a>
      <main className="login" id="main" tabIndex={-1}>
        <div className="login__split">
          <div className="login__intro">
            <h1 className="login__logo">Match Feed</h1>
            <p className="login__lede">
              Следит за публичными телеграм-каналами по ключевым словам. Совпадения приходят в ленту
              и в бота.
            </p>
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
            <h2 className="sr-only">Как войти</h2>
            <ol className="login__steps">
              <li>
                <div>
                  <strong>Отправьте боту команду с кодом</strong>
                  <p>С любого устройства, где у вас есть Telegram.</p>
                </div>
              </li>
              <li>
                <div>
                  <strong>Подтвердите вход в боте</strong>
                  <p>Нажмите кнопку под его ответом. Не подтверждайте код, который вам прислали.</p>
                </div>
              </li>
              <li>
                <div>
                  <strong>Эта страница откроется сама</strong>
                  <p>Обновлять её не нужно.</p>
                </div>
              </li>
            </ol>
            <p className="login__invite">
              <strong>Нет доступа?</strong> Нужна ссылка-приглашение от администратора.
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
