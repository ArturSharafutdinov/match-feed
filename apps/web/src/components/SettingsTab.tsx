import { useQuery } from '@tanstack/react-query';
import { api, type Subscription } from '../api';
import { useText } from '../i18n/locale';
import { ConsumersPanel } from './consumers/ConsumersPanel';
import { MembersPanel } from './members/MembersPanel';
import { DeleteSection } from './settings/DeleteSection';
import { NotifySection } from './settings/NotifySection';
import { MainSection } from './settings/MainSection';
import { StorageSection } from './settings/StorageSection';
import { savedText, useSettingsSave } from './settings/useSettingsSave';
import './settings/settings-tab.css';

export function SettingsTab({ subscription }: { subscription: Subscription }): JSX.Element {
  const settings = useSettingsSave(subscription);
  const own = subscription.is_own === 1;
  const t = useText(savedText);
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.me });

  return (
    <div className="settings">
      <p className="sr-only" role="status">
        {settings.status?.kind === 'saved' ? t.saved : ''}
      </p>

      <MainSection subscription={subscription} settings={settings} />
      <NotifySection subscription={subscription} settings={settings} />
      <StorageSection subscription={subscription} settings={settings} />

      {own && (
        <MembersPanel subscriptionId={subscription.id} subscriptionName={subscription.name} />
      )}

      {own && me?.exportApi && <ConsumersPanel subscription={subscription} />}

      <DeleteSection subscription={subscription} />
    </div>
  );
}
