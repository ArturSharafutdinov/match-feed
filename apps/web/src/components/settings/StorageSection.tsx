import type { Subscription } from '../../api';
import { getLocale, useText } from '../../i18n/locale';
import { TextField } from '../ui/TextField';
import { storageText } from './StorageSection.text';
import type { SettingsSave } from './useSettingsSave';

export function StorageSection({
  subscription,
  settings,
}: {
  subscription: Subscription;
  settings: SettingsSave;
}): JSX.Element {
  const { hint, failure, saveNumber } = settings;
  const own = subscription.is_own === 1;
  const t = useText(storageText);

  return own ? (
    <section className="settings__section" aria-labelledby="settings-storage">
      <h2 className="settings__heading" id="settings-storage">
        {t.heading}
      </h2>
      <div className="settings__fields">
        <TextField
          className="settings__field settings__field--narrow"
          type="number"
          min={60}
          max={86400}
          label={t.pollLabel}
          defaultValue={subscription.poll_interval_sec}
          hint={hint('poll', t.pollHint)}
          error={failure('poll')}
          onBlur={saveNumber('poll', subscription.poll_interval_sec, 'poll_interval_sec')}
        />

        <TextField
          className="settings__field settings__field--narrow"
          type="number"
          min={0}
          max={168}
          label={t.dedupLabel}
          defaultValue={subscription.dedup_window_hours}
          hint={hint('dedup', t.dedupHint)}
          error={failure('dedup')}
          onBlur={saveNumber('dedup', subscription.dedup_window_hours, 'dedup_window_hours')}
        />

        <TextField
          className="settings__field settings__field--narrow"
          type="number"
          min={0}
          max={3650}
          label={t.retentionLabel}
          defaultValue={subscription.retention_days}
          hint={hint('retention', t.retentionHint)}
          error={failure('retention')}
          onBlur={saveNumber('retention', subscription.retention_days, 'retention_days')}
        />
      </div>
    </section>
  ) : (
    <section className="settings__section" aria-labelledby="settings-storage">
      <h2 className="settings__heading" id="settings-storage">
        {t.heading}
      </h2>
      <p className="settings__hint settings__hint--lead">{t.readOnlyLead}</p>
      <ul className="settings__facts">
        <li>{t.pollFact(formatInterval(subscription.poll_interval_sec))}</li>
        <li>
          {subscription.dedup_window_hours === 0
            ? t.noDedupFact
            : t.dedupFact(subscription.dedup_window_hours)}
        </li>
        <li>
          {subscription.retention_days === 0
            ? t.keepForeverFact
            : t.retentionFact(subscription.retention_days)}
        </li>
      </ul>
    </section>
  );
}

/** 120 seconds reads as “2 min”, 90 as “90 s”: whole minutes are easier to read. */
function formatInterval(seconds: number): string {
  const t = storageText[getLocale()];
  return seconds % 60 === 0 ? t.minutes(seconds / 60) : t.seconds(seconds);
}
