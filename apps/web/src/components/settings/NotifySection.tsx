import { useState } from 'react';
import type { DeliveryMode, Subscription } from '../../api';
import { Checkbox } from '../ui/Checkbox';
import { Select } from '../ui/Select';
import { TextField } from '../ui/TextField';
import type { SettingsSave } from './useSettingsSave';

const DELIVERY_HINT: Record<DeliveryMode, string> = {
  instant: 'Уведомление приходит сразу. Подходит для объявлений, где важна каждая находка.',
  digest: 'Совпадения копятся и приходят одной сводкой. Подходит для новостных каналов.',
  silent:
    'В Telegram ничего не приходит, всё копится в ленте и архиве. Когда вернёте другой режим, накопленное в Telegram не придёт: только новое.',
};

export function NotifySection({
  subscription,
  settings,
}: {
  subscription: Subscription;
  settings: SettingsSave;
}): JSX.Element {
  const { update, hint, failure, saveNumber } = settings;
  const own = subscription.is_own === 1;

  const quiet = subscription.quiet_hours
    ? (JSON.parse(subscription.quiet_hours) as { from: number; to: number })
    : null;
  const [quietEnabled, setQuietEnabled] = useState(quiet !== null);
  const [quietFrom, setQuietFrom] = useState(quiet?.from ?? 23);
  const [quietTo, setQuietTo] = useState(quiet?.to ?? 8);

  return (
    <section className="settings__section" aria-labelledby="settings-notify">
      <h2 className="settings__heading" id="settings-notify">
        Уведомления
      </h2>
      {!own && (
        <p className="settings__hint settings__hint--lead">
          Эти настройки только ваши: они не влияют на владельца и других участников. Уведомления
          приходят вам в Telegram.
        </p>
      )}
      <div className="settings__fields">
        <Select
          className="settings__field"
          label="Уведомления"
          value={subscription.delivery_mode}
          hint={hint('delivery', DELIVERY_HINT[subscription.delivery_mode])}
          error={failure('delivery')}
          onChange={(event) =>
            update('delivery', { delivery_mode: event.target.value as DeliveryMode })
          }
        >
          <option value="instant">Сразу</option>
          <option value="digest">Сводкой</option>
          <option value="silent">Тихо</option>
        </Select>

        {subscription.delivery_mode === 'digest' && (
          <TextField
            className="settings__field settings__field--narrow"
            type="number"
            min={1}
            max={1440}
            label="Сводка раз в, минут"
            defaultValue={subscription.digest_interval_min}
            hint={hint('digest', 'Столько минут совпадения копятся до отправки одной сводки.')}
            error={failure('digest')}
            onBlur={saveNumber('digest', subscription.digest_interval_min, 'digest_interval_min')}
          />
        )}

        <div>
          <Checkbox
            label="Тихие часы"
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
                label="С"
                value={quietFrom}
                onChange={(value) => {
                  setQuietFrom(value);
                  update('quiet', { quiet_hours: { from: value, to: quietTo } });
                }}
              />
              <HourSelect
                label="До"
                value={quietTo}
                onChange={(value) => {
                  setQuietTo(value);
                  update('quiet', { quiet_hours: { from: quietFrom, to: value } });
                }}
              />
            </div>
          )}
          <p className="settings__hint">
            {hint(
              'quiet',
              'В этом окне уведомления не приходят. Накопленное придёт первой же сводкой после окончания тишины.',
            )}
          </p>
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
