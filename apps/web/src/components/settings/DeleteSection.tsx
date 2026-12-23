import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, type Subscription } from '../../api';
import { pluralRu } from '../../i18n/plural';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Note } from '../ui/Note';

const MEMBER_FORMS: [string, string, string] = ['человек', 'человека', 'человек'];

export function DeleteSection({ subscription }: { subscription: Subscription }): JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const own = subscription.is_own === 1;

  // Для чужой подписки «удалить» значит «отключиться»: она остаётся у владельца и других участников.
  const remove = useMutation({
    mutationFn: () =>
      own ? api.deleteSubscription(subscription.id) : api.leaveSubscription(subscription.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
      void queryClient.invalidateQueries({ queryKey: ['matches'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
      navigate('/');
    },
    onError: () => setConfirmOpen(false),
  });

  return (
    <>
      <section className="settings__section" aria-labelledby="settings-delete">
        <h2 className="settings__heading" id="settings-delete">
          {own ? 'Удаление' : 'Отключение'}
        </h2>
        <p className="settings__hint">
          {own
            ? 'Подписка удалится вместе со своими совпадениями и ключевыми словами. Источники и наборы останутся и пригодятся в других подписках.'
            : 'Подписка пропадёт из вашего списка, а у владельца и других участников останется. Вернуться можно, только если владелец добавит вас снова.'}
          {own && subscription.member_count > 0 && (
            <>
              {' '}
              Сейчас ею пользуются ещё {subscription.member_count}{' '}
              {pluralRu(subscription.member_count, MEMBER_FORMS)}: они тоже её потеряют.
            </>
          )}
        </p>
        {remove.error && (
          <Note tone="danger" className="settings__note">
            {remove.error.message}
          </Note>
        )}
        <Button variant="danger" className="settings__delete" onClick={() => setConfirmOpen(true)}>
          {own ? 'Удалить подписку' : 'Отключиться от подписки'}
        </Button>
      </section>

      <ConfirmDialog
        open={confirmOpen}
        tone="danger"
        title={own ? 'Удалить подписку?' : 'Отключиться от подписки?'}
        confirmLabel={own ? 'Удалить подписку' : 'Отключиться'}
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmOpen(false)}
      >
        {own ? (
          <>
            Подписка «{subscription.name}» удалится вместе со всеми совпадениями.
            {subscription.member_count > 0 && (
              <>
                {' '}
                Её потеряют и {subscription.member_count}{' '}
                {pluralRu(subscription.member_count, MEMBER_FORMS)}, у которых она подключена.
              </>
            )}{' '}
            Это нельзя отменить.
          </>
        ) : (
          <>
            Подписка «{subscription.name}» пропадёт из вашего списка вместе с вашими непрочитанными.
            У владельца она останется. Вернуться можно, только если владелец добавит вас снова.
          </>
        )}
      </ConfirmDialog>
    </>
  );
}
