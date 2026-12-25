import { useState } from 'react';
import type { DeliveryMode, Subscription } from '../../api';
import { useText } from '../../i18n/locale';
import { Checkbox } from '../ui/Checkbox';
import { Select } from '../ui/Select';
import { TextField } from '../ui/TextField';
import type { SettingsSave } from './useSettingsSave';

const en = {
  deliveryHint: {
    instant: 'A notification arrives right away. Good for listings, where every match counts.',
    digest: 'Matches pile up and arrive together, one message each. Good for news channels.',
    silent:
      'Nothing arrives in Telegram, everything piles up in the feed and the archive. If you switch to another mode later, what piled up won’t be sent to Telegram: only new matches.',
  } as Record<DeliveryMode, string>,
  heading: 'Notifications',
  memberLead:
    'These settings are yours alone: they don’t affect the owner or other members. Notifications come to you in Telegram.',
  delivery: 'Notifications',
  instant: 'Instant',
  digest: 'Digest',
  silent: 'Silent',
  digestInterval: 'Digest every (minutes)',
  digestHint: 'Matches pile up for this many minutes before they are sent together.',
  quietHours: 'Quiet hours',
  from: 'From',
  to: 'To',
  quietHint:
    'No notifications arrive in this window. What piled up comes in the first digest after the quiet time ends.',
};

const ru: typeof en = {
  deliveryHint: {
    instant: 'Уведомление приходит сразу. Подходит для объявлений, где важна каждая находка.',
    digest:
      'Совпадения копятся и приходят разом, по сообщению на каждое. Подходит для новостных каналов.',
    silent:
      'В Telegram ничего не приходит, всё копится в ленте и архиве. Когда вернёте другой режим, накопленное в Telegram не придёт: только новое.',
  },
  heading: 'Уведомления',
  memberLead:
    'Эти настройки только ваши: они не влияют на владельца и других участников. Уведомления приходят вам в Telegram.',
  delivery: 'Уведомления',
  instant: 'Сразу',
  digest: 'Сводкой',
  silent: 'Тихо',
  digestInterval: 'Сводка раз в, минут',
  digestHint: 'Столько минут совпадения копятся до общей отправки.',
  quietHours: 'Тихие часы',
  from: 'С',
  to: 'До',
  quietHint:
    'В этом окне уведомления не приходят. Накопленное придёт первой же сводкой после окончания тишины.',
};

const notifyText = { en, ru };

export function NotifySection({
  subscription,
  settings,
}: {
  subscription: Subscription;
  settings: SettingsSave;
}): JSX.Element {
  const { update, hint, failure, saveNumber } = settings;
  const own = subscription.is_own === 1;
  const t = useText(notifyText);

  const quiet = subscription.quiet_hours
    ? (JSON.parse(subscription.quiet_hours) as { from: number; to: number })
    : null;
  const [quietEnabled, setQuietEnabled] = useState(quiet !== null);
  const [quietFrom, setQuietFrom] = useState(quiet?.from ?? 23);
  const [quietTo, setQuietTo] = useState(quiet?.to ?? 8);

  return (
    <section className="settings__section" aria-labelledby="settings-notify">
      <h2 className="settings__heading" id="settings-notify">
        {t.heading}
      </h2>
      {!own && <p className="settings__hint settings__hint--lead">{t.memberLead}</p>}
      <div className="settings__fields">
        <Select
          className="settings__field"
          label={t.delivery}
          value={subscription.delivery_mode}
          hint={hint('delivery', t.deliveryHint[subscription.delivery_mode])}
          error={failure('delivery')}
          onChange={(event) =>
            update('delivery', { delivery_mode: event.target.value as DeliveryMode })
          }
        >
          <option value="instant">{t.instant}</option>
          <option value="digest">{t.digest}</option>
          <option value="silent">{t.silent}</option>
        </Select>

        {subscription.delivery_mode === 'digest' && (
          <TextField
            className="settings__field settings__field--narrow"
            type="number"
            min={1}
            max={1440}
            label={t.digestInterval}
            defaultValue={subscription.digest_interval_min}
            hint={hint('digest', t.digestHint)}
            error={failure('digest')}
            onBlur={saveNumber('digest', subscription.digest_interval_min, 'digest_interval_min')}
          />
        )}

        <div>
          <Checkbox
            label={t.quietHours}
            checked={quietEnabled}
            onChange={(event) => {
              setQuietEnabled(event.target.checked);
              update('quiet', {
                quiet_hours: event.target.checked ? { from: quietFrom, to: quietTo } : null,
              });
            }}
          />
          {quietEnabled && (
            <div className="settings__hours">
              <HourSelect
                label={t.from}
                value={quietFrom}
                onChange={(value) => {
                  setQuietFrom(value);
                  update('quiet', { quiet_hours: { from: value, to: quietTo } });
                }}
              />
              <HourSelect
                label={t.to}
                value={quietTo}
                onChange={(value) => {
                  setQuietTo(value);
                  update('quiet', { quiet_hours: { from: quietFrom, to: value } });
                }}
              />
            </div>
          )}
          <p className="settings__hint">{hint('quiet', t.quietHint)}</p>
          {failure('quiet') && <p className="settings__failure">{failure('quiet')}</p>}
        </div>
      </div>
    </section>
  );
}

function HourSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}): JSX.Element {
  return (
    <Select
      className="settings__hour"
      label={label}
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
    >
      {Array.from({ length: 24 }, (_, hour) => (
        <option key={hour} value={hour}>
          {String(hour).padStart(2, '0')}:00
        </option>
      ))}
    </Select>
  );
}
