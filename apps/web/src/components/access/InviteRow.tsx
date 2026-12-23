import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, type Invite } from '../../api';
import { Button } from '../ui/Button';
import { IconCheck } from '../ui/icons';
import './invite-row.css';

const COPIED_FOR_MS = 2000;

type CopyState = 'idle' | 'copied' | 'failed';

/** Строка приглашения: ссылка или команда, копирование и отзыв. */
export function InviteRow({
  invite,
  onRevoke,
}: {
  invite: Invite;
  onRevoke: () => void;
}): JSX.Element {
  const [copy, setCopy] = useState<CopyState>('idle');

  // Без имени бота готовой ссылки не собрать, поэтому копируем команду:
  // её можно просто переслать, и она сработает в любом чате с ботом.
  const copyable = invite.link ?? `/start ${invite.code}`;

  const revoke = useMutation({
    mutationFn: () => api.revokeInvite(invite.code),
    onSuccess: onRevoke,
  });

  // «Скопировано» держится две секунды и гаснет само.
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
                Скопировано
              </>
            ) : (
              'Копировать'
            )}
          </Button>
          <Button
            variant="text"
            size="sm"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate()}
          >
            Отозвать
          </Button>
        </div>
      </div>
      <p className="sr-only" role="status">
        {copy === 'copied' ? 'Скопировано' : ''}
      </p>

      {copy === 'failed' && (
        <p className="invite-row__failure">
          Не удалось скопировать. Выделите текст и скопируйте вручную.
        </p>
      )}
      {revoke.error && <p className="invite-row__failure">{revoke.error.message}</p>}

      <p className="invite-row__hint">
        {invite.link
          ? 'Отправьте эту ссылку человеку — при открытии бот создаст ему аккаунт.'
          : 'Имя бота не задано, поэтому готовой ссылки нет. Попросите человека открыть вашего бота в Telegram и отправить ему эту команду.'}
      </p>

      {!invite.link && (
        <p className="invite-row__hint">
          Чтобы вместо команды выдавалась ссылка, задайте переменную окружения{' '}
          <code>TG_BOT_USERNAME</code> — имя бота без «@» — и перезапустите приложение.
        </p>
      )}

      <p className="invite-row__hint">
        Действует до {new Date(invite.expires_at * 1000).toLocaleString('ru-RU')}
      </p>
    </div>
  );
}
