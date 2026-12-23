import type { Subscription } from '../../api';
import { Switch } from '../ui/Switch';
import { TextField } from '../ui/TextField';
import type { SettingsSave } from './useSettingsSave';

export function MainSection({
  subscription,
  settings,
}: {
  subscription: Subscription;
  settings: SettingsSave;
}): JSX.Element {
  const { status, saving, update, hint, failure } = settings;
  const own = subscription.is_own === 1;
  const paused = subscription.enabled === 0;

  return (
    <section className="settings__section" aria-labelledby="settings-main">
      <h2 className="settings__heading" id="settings-main">
        Основное
      </h2>
      <div className="settings__fields">
        <div className="settings__switch">
          <Switch
            checked={!paused}
            disabled={saving}
            onChange={(next) => update('enabled', { enabled: next })}
            label={
              own
                ? paused
                  ? 'Подписка на паузе'
                  : 'Подписка активна'
                : paused
                  ? 'Заглушена для меня'
                  : 'Получаю подписку'
            }
          />
          <p className="settings__hint">
            {own
              ? paused
                ? 'На паузе: источники не опрашиваются, новые совпадения не появляются. Настройки, слова и уже найденное сохраняются. При включении подписка продолжит с текущего момента — то, что вышло за время паузы, не подтянется.'
                : 'Выключите переключатель, чтобы приостановить подписку, не удаляя её. Опрос прекратится, а источники, ключевые слова и найденное останутся на месте.'
              : paused
                ? 'Заглушена: новые совпадения для вас не копятся и уведомления не приходят. При включении придёт только то, что появится дальше. У владельца и других участников всё идёт как прежде.'
                : 'Выключите переключатель, чтобы временно ничего не получать от этой подписки. Для других она продолжит работать.'}
            {status?.field === 'enabled' && status.kind === 'saved' && (
              <span className="settings__saved"> ✓ Сохранено</span>
            )}
          </p>
          {failure('enabled') && <p className="settings__failure">{failure('enabled')}</p>}
        </div>

        {own && (
          <TextField
            className="settings__field"
            label="Название"
            defaultValue={subscription.name}
            hint={hint('name', 'Название видно в боковой колонке и в ленте.')}
            error={failure('name')}
            onBlur={(event) => {
              const name = event.target.value.trim();
              if (name && name !== subscription.name) update('name', { name });
            }}
          />
        )}
      </div>
    </section>
  );
}
