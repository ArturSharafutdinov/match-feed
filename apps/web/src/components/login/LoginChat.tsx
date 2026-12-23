import { useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { IconTriangle } from '../ui/icons';
import './login-chat.css';

/** Lifetime of a login code, in seconds. */
export const LOGIN_TTL_SEC = 300;

export type LoginPhase = 'preparing' | 'code' | 'nobot' | 'expired' | 'error';
export type CopyState = 'idle' | 'copied' | 'failed';

export interface LoginChatProps {
  phase: LoginPhase;
  code?: string;
  /** Seconds left until the code expires. */
  remaining: number;
  total: number;
  /** Link to the bot with the command prefilled; absent without a bot username. */
  botUrl?: string;
  copy: CopyState;
  error?: string | null;
  onCopy: () => void;
  onRetry: () => void;
}

/** “482917” → “482 917”: a code is read and typed in groups. */
const grouped = (code: string): string => code.replace(/(.{3})(?=.)/g, '$1 ');

const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const en = {
  botName: 'Match Feed bot',
  presence: {
    code: 'waiting for your code',
    nobot: 'waiting for your code',
    preparing: 'preparing a code…',
    expired: 'code expired',
    error: 'offline',
  } satisfies Record<LoginPhase, string>,
  copy: {
    idle: 'Copy command',
    copied: 'Copied',
    failed: 'Couldn’t copy',
  } satisfies Record<CopyState, string>,
  validFor: 'The code is valid for',
  command: (code: string) => `Command for the bot: /login ${code}`,
  now: 'now',
  willConfirm: 'The bot will ask you to confirm sign-in once you send the code',
  preparingTitle: 'Preparing your code…',
  preparingText: 'This takes a couple of seconds.',
  expiredTitle: 'The code expired.',
  expiredText: 'Codes last five minutes. Get a new one: the old one no longer works.',
  expiredStamp: 'expired',
  errorTitle: 'Couldn’t get a code.',
  errorText: 'Check that the bot is running and try again.',
  openBot: 'Open bot',
  noBot:
    'No bot username is set, so there is no button. Open the bot in Telegram and send it the copied command yourself.',
  newCode: 'Get a new code',
  retry: 'Try again',
};
const ru: typeof en = {
  botName: 'Match Feed бот',
  presence: {
    code: 'ждёт ваш код',
    nobot: 'ждёт ваш код',
    preparing: 'готовит код…',
    expired: 'код устарел',
    error: 'нет связи',
  },
  copy: {
    idle: 'Скопировать команду',
    copied: 'Скопировано',
    failed: 'Не удалось скопировать',
  },
  validFor: 'Код действует ещё',
  command: (code) => `Команда для бота: /login ${code}`,
  now: 'сейчас',
  willConfirm: 'Бот попросит подтвердить вход, когда вы отправите код',
  preparingTitle: 'Готовлю код…',
  preparingText: 'Это займёт пару секунд.',
  expiredTitle: 'Код устарел.',
  expiredText: 'Коды живут пять минут. Получите новый — старый уже не подойдёт.',
  expiredStamp: 'истёк',
  errorTitle: 'Не удалось получить код.',
  errorText: 'Проверьте, что бот запущен, и повторите попытку.',
  openBot: 'Открыть бота',
  noBot:
    'Имя бота не задано, поэтому кнопки нет. Откройте бота в Telegram и отправьте ему скопированную команду вручную.',
  newCode: 'Получить новый код',
  retry: 'Повторить',
};
const loginChatText = { en, ru };

/** Sign-in as a chat with the bot: the code is an outgoing message, the reply “is typing”. */
export function LoginChat({
  phase,
  code,
  remaining,
  total,
  botUrl,
  copy,
  error,
  onCopy,
  onRetry,
}: LoginChatProps): JSX.Element {
  const t = useText(loginChatText);
  const live = phase === 'code' || phase === 'nobot';

  return (
    <section className="login-chat" aria-labelledby="login-chat-title">
      <header className="login-chat__head">
        <Avatar name="Match Feed" size="lg" />
        <div>
          <h2 className="login-chat__title" id="login-chat-title">
            {t.botName}
          </h2>
          <p className="login-chat__presence">
            <span
              className={cx('login-chat__dot', `login-chat__dot--${phase}`)}
              aria-hidden="true"
            />
            {t.presence[phase]}
          </p>
        </div>
      </header>

      {live && (
        <div className="login-chat__life">
          <p>
            {t.validFor} <time className="num">{clock(remaining)}</time>
          </p>
          <progress className="login-chat__bar" max={total} value={remaining} aria-hidden="true" />
        </div>
      )}

      <div className="login-chat__body" aria-busy={phase === 'preparing'}>
        {live && code && (
          <>
            <div className="login-chat__out">
              <div className="login-chat__bubble">
                <span className="sr-only">{t.command(code)}</span>
                <span className="login-chat__cmd" aria-hidden="true">
                  /login
                </span>
                <span className="login-chat__digits" aria-hidden="true">
                  {grouped(code)}
                </span>
                <span className="login-chat__stamp" aria-hidden="true">
                  {t.now}
                </span>
              </div>
            </div>
            <div className="login-chat__in">
              <Avatar name="Match Feed" size="sm" />
              <span className="login-chat__typing" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="sr-only">{t.willConfirm}</span>
            </div>
          </>
        )}

        {phase === 'preparing' && (
          <>
            <div className="login-chat__out">
              <div className="login-chat__bubble login-chat__bubble--pale" aria-hidden="true">
                <span className="login-chat__cmd">/login</span>
                <span className="login-chat__digits">000 000</span>
                <span className="login-chat__stamp">{t.now}</span>
              </div>
            </div>
            <div className="login-chat__notice">
              <h3>{t.preparingTitle}</h3>
              <p>{t.preparingText}</p>
            </div>
          </>
        )}

        {phase === 'expired' && (
          <>
            <div className="login-chat__notice">
              <h3>{t.expiredTitle}</h3>
              <p>{t.expiredText}</p>
            </div>
            {code && (
              <div className="login-chat__out">
                <div className="login-chat__bubble login-chat__bubble--faded" aria-hidden="true">
                  <span className="login-chat__cmd">/login</span>
                  <span className="login-chat__digits">{grouped(code)}</span>
                  <span className="login-chat__stamp">{t.expiredStamp}</span>
                </div>
              </div>
            )}
          </>
        )}

        {phase === 'error' && (
          <div className="login-chat__alert" role="alert">
            <IconTriangle />
            <div>
              <h3>{t.errorTitle}</h3>
              <p>{t.errorText}</p>
              {error && <p className="login-chat__reason">{error}</p>}
            </div>
          </div>
        )}
      </div>

      {live && (
        <div className="login-chat__actions">
          {phase === 'code' && botUrl && (
            <Button
              variant="accent"
              href={botUrl}
              target="_blank"
              rel="noreferrer"
              keyHint="o"
              aria-keyshortcuts="o"
            >
              {t.openBot}
            </Button>
          )}
          <Button keyHint="c" aria-keyshortcuts="c" onClick={onCopy}>
            {t.copy[copy]}
          </Button>
        </div>
      )}
      {phase === 'nobot' && <p className="login-chat__hint">{t.noBot}</p>}

      {phase === 'expired' && (
        <div className="login-chat__actions">
          <Button variant="accent" onClick={onRetry}>
            {t.newCode}
          </Button>
        </div>
      )}
      {phase === 'error' && (
        <div className="login-chat__actions">
          <Button variant="accent" onClick={onRetry}>
            {t.retry}
          </Button>
        </div>
      )}
    </section>
  );
}
