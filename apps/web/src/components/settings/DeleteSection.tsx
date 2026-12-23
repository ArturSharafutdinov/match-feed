import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, type Subscription } from '../../api';
import { useText } from '../../i18n/locale';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Note } from '../ui/Note';
import { deleteText } from './DeleteSection.text';

export function DeleteSection({ subscription }: { subscription: Subscription }): JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const own = subscription.is_own === 1;
  const t = useText(deleteText);

  // For a member, “delete” means leaving: the subscription stays with the owner and the others.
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
          {own ? t.ownHeading : t.memberHeading}
        </h2>
        <p className="settings__hint">
          {own ? t.ownHint : t.memberHint}
          {own && subscription.member_count > 0 && <> {t.othersUseIt(subscription.member_count)}</>}
        </p>
        {remove.error && (
          <Note tone="danger" className="settings__note">
            {remove.error.message}
          </Note>
        )}
        <Button variant="danger" className="settings__delete" onClick={() => setConfirmOpen(true)}>
          {own ? t.ownButton : t.memberButton}
        </Button>
      </section>

      <ConfirmDialog
        open={confirmOpen}
        tone="danger"
        title={own ? t.ownTitle : t.memberTitle}
        confirmLabel={own ? t.ownConfirm : t.memberConfirm}
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmOpen(false)}
      >
        {own ? (
          <>
            {t.ownBody(subscription.name)}
            {subscription.member_count > 0 && (
              <> {t.othersLoseIt(subscription.member_count)}</>
            )}{' '}
            {t.irreversible}
          </>
        ) : (
          t.memberBody(subscription.name)
        )}
      </ConfirmDialog>
    </>
  );
}
