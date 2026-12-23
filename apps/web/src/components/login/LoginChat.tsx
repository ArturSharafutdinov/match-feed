import { cx } from '../../lib/cx';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { IconTriangle } from '../ui/icons';
import './login-chat.css';

/** Сколько секунд живёт код входа. */
export const LOGIN_TTL_SEC = 300;

export type LoginPhase = 'preparing' | 'code' | 'nobot' | 'expired' | 'error';
export type CopyState = 'idle' | 'copied' | 'failed';

export interface LoginChatProps {
  phase: LoginPhase;
  code?: string;
  /** Сколько секунд осталось до устаревания кода. */
  remaining: number;
  total: number;
  /** Ссылка на бота с уже подставленной командой; без имени бота её нет. */
  botUrl?: string;
  copy: CopyState;
  error?: string | null;
  onCopy: () => void;
  onRetry: () => void;
}

const PRESENCE: Record<LoginPhase, string> = {
  code: 'ждёт ваш код',
  nobot: 'ждёт ваш код',
  preparing: 'готовит код…',
  expired: 'код устарел',
  error: 'нет связи',
};

/** «482917» → «482 917»: код читается и вводится группами. */
const grouped = (code: string): string => code.replace(/(.{3})(?=.)/g, '$1 ');

const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const COPY_LABEL: Record<CopyState, string> = {
  idle: 'Скопировать команду',
  copied: 'Скопировано',
  failed: 'Не удалось скопировать',
};

/** Вход как чат с ботом: код — исходящее сообщение, ответ бота — «печатает…». */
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
  const live = phase === 'code' || phase === 'nobot';

  return (
    <section className="login-chat" aria-labelledby="login-chat-title">
      <header className="login-chat__head">
        <Avatar name="Match Feed" size="lg" />
        <div>
          <h2 className="login-chat__title" id="login-chat-title">
            Match Feed бот
          </h2>
          <p className="login-chat__presence">
            <span
              className={cx('login-chat__dot', `login-chat__dot--${phase}`)}
              aria-hidden="true"
            />
            {PRESENCE[phase]}
          </p>
        </div>
      </header>

      {live && (
        <div className="login-chat__life">
          <p>
            Код действует ещё <time className="num">{clock(remaining)}</time>
          </p>
          <progress className="login-chat__bar" max={total} value={remaining} aria-hidden="true" />
        </div>
      )}

      <div className="login-chat__body" aria-busy={phase === 'preparing'}>
        {live && code && (
          <>
            <div className="login-chat__out">
              <div className="login-chat__bubble">
                <span className="sr-only">Команда для бота: /login {code}</span>
                <span className="login-chat__cmd" aria-hidden="true">
                  /login
                </span>
                <span className="login-chat__digits" aria-hidden="true">
                  {grouped(code)}
                </span>
                <span className="login-chat__stamp" aria-hidden="true">
                  сейчас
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
              <span className="sr-only">Бот попросит подтвердить вход, когда вы отправите код</span>
            </div>
          </>
        )}

        {phase === 'preparing' && (
          <>
            <div className="login-chat__out">
              <div className="login-chat__bubble login-chat__bubble--pale" aria-hidden="true">
                <span className="login-chat__cmd">/login</span>
                <span className="login-chat__digits">000 000</span>
                <span className="login-chat__stamp">сейчас</span>
              </div>
            </div>
            <div className="login-chat__notice">
              <h3>Готовлю код…</h3>
              <p>Это займёт пару секунд.</p>
            </div>
          </>
        )}

        {phase === 'expired' && (
          <>
            <div className="login-chat__notice">
              <h3>Код устарел.</h3>
              <p>Коды живут пять минут. Получите новый — старый уже не подойдёт.</p>
            </div>
            {code && (
              <div className="login-chat__out">
                <div className="login-chat__bubble login-chat__bubble--faded" aria-hidden="true">
                  <span className="login-chat__cmd">/login</span>
                  <span className="login-chat__digits">{grouped(code)}</span>
                  <span className="login-chat__stamp">истёк</span>
                </div>
              </div>
            )}
          </>
        )}

        {phase === 'error' && (
          <div className="login-chat__alert" role="alert">
            <IconTriangle />
            <div>
              <h3>Не удалось получить код.</h3>
              <p>Проверьте, что бот запущен, и повторите попытку.</p>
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
              Открыть бота
            </Button>
          )}
          <Button keyHint="c" aria-keyshortcuts="c" onClick={onCopy}>
            {COPY_LABEL[copy]}
          </Button>
        </div>
      )}
      {phase === 'nobot' && (
        <p className="login-chat__hint">
          Имя бота не задано, поэтому кнопки нет. Откройте бота в Telegram и отправьте ему
          скопированную команду вручную.
        </p>
      )}

      {phase === 'expired' && (
        <div className="login-chat__actions">
          <Button variant="accent" onClick={onRetry}>
            Получить новый код
          </Button>
        </div>
      )}
      {phase === 'error' && (
        <div className="login-chat__actions">
          <Button variant="accent" onClick={onRetry}>
            Повторить
          </Button>
        </div>
      )}
    </section>
  );
}
