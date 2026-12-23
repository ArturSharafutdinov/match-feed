import type { Subscription } from '../../api';
import { useText } from '../../i18n/locale';
import { switchText } from '../subscription/switchText';
import { Switch } from '../ui/Switch';
import { TextField } from '../ui/TextField';
import { savedText, type SettingsSave } from './useSettingsSave';

const en = {
  heading: 'General',
  ownPausedHint:
    'Paused: sources aren’t checked and no new matches appear. Settings, keywords and earlier matches are kept. When turned on, the subscription resumes from that moment: anything posted during the pause isn’t fetched.',
  ownActiveHint:
    'Turn the switch off to pause the subscription without deleting it. Checking stops, while sources, keywords and matches stay where they are.',
  mutedHint:
    'Muted: new matches don’t pile up for you and you get no notifications. After turning it on, only what appears later arrives. Nothing changes for the owner and other members.',
  receivingHint:
    'Turn the switch off to get nothing from this subscription for a while. It keeps working for others.',
  name: 'Name',
  nameHint: 'The name is shown in the sidebar and in the feed.',
};

const ru: typeof en = {
  heading: 'Основное',
  ownPausedHint:
    'На паузе: источники не опрашиваются, новые совпадения не появляются. Настройки, слова и уже найденное сохраняются. При включении подписка продолжит с текущего момента — то, что вышло за время паузы, не подтянется.',
  ownActiveHint:
    'Выключите переключатель, чтобы приостановить подписку, не удаляя её. Опрос прекратится, а источники, ключевые слова и найденное останутся на месте.',
  mutedHint:
    'Заглушена: новые совпадения для вас не копятся и уведомления не приходят. При включении придёт только то, что появится дальше. У владельца и других участников всё идёт как прежде.',
  receivingHint:
    'Выключите переключатель, чтобы временно ничего не получать от этой подписки. Для других она продолжит работать.',
  name: 'Название',
  nameHint: 'Название видно в боковой колонке и в ленте.',
};

const mainText = { en, ru };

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
  const t = useText(mainText);
  const toggle = useText(switchText);
  const saved = useText(savedText).saved;

  return (
    <section className="settings__section" aria-labelledby="settings-main">
      <h2 className="settings__heading" id="settings-main">
        {t.heading}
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
                  ? toggle.ownPaused
                  : toggle.ownActive
                : paused
                  ? toggle.memberMuted
                  : toggle.memberActive
            }
          />
          <p className="settings__hint">
            {own
              ? paused
                ? t.ownPausedHint
                : t.ownActiveHint
              : paused
                ? t.mutedHint
                : t.receivingHint}
            {status?.field === 'enabled' && status.kind === 'saved' && (
              <span className="settings__saved"> ✓ {saved}</span>
            )}
          </p>
          {failure('enabled') && <p className="settings__failure">{failure('enabled')}</p>}
        </div>

        {own && (
          <TextField
            className="settings__field"
            label={t.name}
            defaultValue={subscription.name}
            hint={hint('name', t.nameHint)}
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
