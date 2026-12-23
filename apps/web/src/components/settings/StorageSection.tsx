import type { Subscription } from '../../api';
import { pluralRu } from '../../i18n/plural';
import { TextField } from '../ui/TextField';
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

  return own ? (
    <section className="settings__section" aria-labelledby="settings-storage">
      <h2 className="settings__heading" id="settings-storage">
        Опрос и хранение
      </h2>
      <div className="settings__fields">
        <TextField
          className="settings__field settings__field--narrow"
          type="number"
          min={60}
          max={86400}
          label="Интервал опроса, секунд"
          defaultValue={subscription.poll_interval_sec}
          hint={hint(
            'poll',
            'Минимум 60 секунд. Опрос идёт последовательно, поэтому очень частая проверка десятка источников всё равно упрётся в очередь запросов к Telegram.',
          )}
          error={failure('poll')}
          onBlur={saveNumber('poll', subscription.poll_interval_sec, 'poll_interval_sec')}
        />

        <TextField
          className="settings__field settings__field--narrow"
          type="number"
          min={0}
          max={168}
          label="Схлопывать дубли в пределах, часов"
          defaultValue={subscription.dedup_window_hours}
          hint={hint(
            'dedup',
            'Один и тот же пост из нескольких источников даёт одну запись. 0 — не схлопывать.',
          )}
          error={failure('dedup')}
          onBlur={saveNumber('dedup', subscription.dedup_window_hours, 'dedup_window_hours')}
        />

        <TextField
          className="settings__field settings__field--narrow"
          type="number"
          min={0}
          max={3650}
          label="Хранить прочитанное, дней"
          defaultValue={subscription.retention_days}
          hint={hint('retention', 'Непрочитанное не удаляется никогда. 0 — хранить всё.')}
          error={failure('retention')}
          onBlur={saveNumber('retention', subscription.retention_days, 'retention_days')}
        />
      </div>
    </section>
  ) : (
    <section className="settings__section" aria-labelledby="settings-storage">
      <h2 className="settings__heading" id="settings-storage">
        Опрос и хранение
      </h2>
      <p className="settings__hint settings__hint--lead">
        Общие параметры подписки задаёт владелец, поэтому здесь они только для чтения.
      </p>
      <ul className="settings__facts">
        <li>Источники опрашиваются раз в {formatInterval(subscription.poll_interval_sec)}.</li>
        <li>
          {subscription.dedup_window_hours === 0
            ? 'Одинаковые посты из разных источников не схлопываются.'
            : `Один и тот же пост из нескольких источников в пределах ${subscription.dedup_window_hours} ч даёт одну запись.`}
        </li>
        <li>
          {subscription.retention_days === 0
            ? 'Прочитанное хранится без срока.'
            : `Прочитанное хранится ${subscription.retention_days} ${pluralRu(subscription.retention_days, ['день', 'дня', 'дней'])}, непрочитанное не удаляется.`}
        </li>
      </ul>
    </section>
  );
}

/** 120 секунд — «2 мин», 90 — «90 с»: целые минуты читаются проще. */
function formatInterval(seconds: number): string {
  return seconds % 60 === 0 ? `${seconds / 60} мин` : `${seconds} с`;
}
