import { useEffect, useState } from 'react';
import { api, type LoginCode } from './api';

/**
 * Вход без паролей: браузер показывает код, пользователь подтверждает его
 * в боте, страница дожидается подтверждения и получает сессию.
 */
export function LoginPage({ onLoggedIn }: { onLoggedIn: () => void }): JSX.Element {
  const [login, setLogin] = useState<LoginCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  const requestCode = () => {
    setError(null);
    setExpired(false);
    api
      .requestLoginCode()
      .then(setLogin)
      .catch((cause: Error) => setError(cause.message));
  };

  useEffect(requestCode, []);

  // Ждём, пока код подтвердят в телеграме. Опрос раз в две секунды — вход
  // происходит редко, держать ради него отдельное соединение незачем.
  useEffect(() => {
    if (!login) return;

    const timer = setInterval(() => {
      if (Date.now() / 1000 > login.expiresAt) {
        setExpired(true);
        setLogin(null);
        return;
      }

      void api
        .pollLogin(login.code)
        .then((result) => {
          if (result.status === 'ok') onLoggedIn();
        })
        .catch(() => undefined);
    }, 2000);

    return () => clearInterval(timer);
  }, [login, onLoggedIn]);

  return (
    <div className="login">
      <h1>TG Watcher</h1>

      {error && <p className="error">{error}</p>}

      {expired && (
        <>
          <p>Код устарел.</p>
          <button className="primary" onClick={requestCode}>
            Получить новый
          </button>
        </>
      )}

      {login && (
        <>
          <p className="hint">Отправьте боту команду с этим кодом:</p>
          <code className="login-code">/login {login.code}</code>

          {login.botUsername && (
            <p>
              <a
                className="button-link"
                href={`https://t.me/${login.botUsername}?text=/login%20${login.code}`}
                target="_blank"
                rel="noreferrer"
              >
                Открыть бота
              </a>
            </p>
          )}

          <p className="hint">
            Код действует пять минут. Как только бот подтвердит его, страница откроется сама.
          </p>
        </>
      )}

      {!login && !expired && !error && <p className="hint">Готовлю код…</p>}
    </div>
  );
}
