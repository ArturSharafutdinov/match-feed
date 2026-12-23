import { useEffect, useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, type Invite } from '../../api';
import { useText } from '../../i18n/locale';
import { Button } from '../ui/Button';
import { IconCheck } from '../ui/icons';
import './invite-row.css';

const COPIED_FOR_MS = 2000;

type CopyState = 'idle' | 'copied' | 'failed';

const en = {
  copied: 'Copied',
  copy: 'Copy',
  revoke: 'Revoke',
  copyFailed: 'Couldn’t copy. Select the text and copy it by hand.',
  linkHint: 'Send this link to the person. When they open it, the bot creates their account.',
  commandHint:
    'No bot username is set, so there is no ready link. Ask the person to open your bot in Telegram and send it this command.',
  envHint: (variable: ReactNode) => (
    <>
      To get a link instead of a command, set the {variable} environment variable to the bot’s
      username without “@” and restart the app.
    </>
  ),
  validUntil: (date: Date) => `Valid until ${date.toLocaleString('en-GB')}`,
};
const ru: typeof en = {
  copied: 'Скопировано',
  copy: 'Копировать',
  revoke: 'Отозвать',
  copyFailed: 'Не удалось скопировать. Выделите текст и скопируйте вручную.',
  linkHint: 'Отправьте эту ссылку человеку — при открытии бот создаст ему аккаунт.',
  commandHint:
    'Имя бота не задано, поэтому готовой ссылки нет. Попросите человека открыть вашего бота в Telegram и отправить ему эту команду.',
  envHint: (variable) => (
    <>
      Чтобы вместо команды выдавалась ссылка, задайте переменную окружения {variable} — имя бота без
      «@» — и перезапустите приложение.
    </>
  ),
  validUntil: (date) => `Действует до ${date.toLocaleString('ru-RU')}`,
};
const inviteRowText = { en, ru };

/** Invite row: the link or command, with copy and revoke. */
export function InviteRow({
  invite,
  onRevoke,
}: {
  invite: Invite;
  onRevoke: () => void;
}): JSX.Element {
  const [copy, setCopy] = useState<CopyState>('idle');
  const t = useText(inviteRowText);

  // Without a bot username there is no link to build, so the command is copied:
  // it can be forwarded as is and works in any chat with the bot.
  const copyable = invite.link ?? `/start ${invite.code}`;

  const revoke = useMutation({
    mutationFn: () => api.revokeInvite(invite.code),
    onSuccess: onRevoke,
  });

  // The “copied” state lasts two seconds and clears itself.
  useEffect(() => {
    if (copy !== 'copied') return;
    const timer = window.setTimeout(() => setCopy('idle'), COPIED_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [copy]);

  const copyToClipboard = () => {
    navigator.clipboard.writeText(copyable).then(
      () => setCopy('copied'),
      () => setCopy('failed'),
    );
  };

  return (
    <div className="invite-row">
      <div className="invite-row__main">
        <code className="invite-row__code">{copyable}</code>
        <div className="invite-row__actions">
          <Button size="sm" onClick={copyToClipboard}>
            {copy === 'copied' ? (
              <>
                <IconCheck />
                {t.copied}
              </>
            ) : (
              t.copy
            )}
          </Button>
          <Button
            variant="text"
            size="sm"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate()}
          >
            {t.revoke}
          </Button>
        </div>
      </div>
      <p className="sr-only" role="status">
        {copy === 'copied' ? t.copied : ''}
      </p>

      {copy === 'failed' && <p className="invite-row__failure">{t.copyFailed}</p>}
      {revoke.error && <p className="invite-row__failure">{revoke.error.message}</p>}

      <p className="invite-row__hint">{invite.link ? t.linkHint : t.commandHint}</p>

      {!invite.link && (
        <p className="invite-row__hint">{t.envHint(<code>TG_BOT_USERNAME</code>)}</p>
      )}

      <p className="invite-row__hint">{t.validUntil(new Date(invite.expires_at * 1000))}</p>
    </div>
  );
}
