import { useText } from '../../i18n/locale';
import { IconButton } from '../ui/IconButton';
import { IconMenu } from '../ui/icons';
import { useShell } from './ShellContext';

const en = { label: 'Subscriptions and sections' };
const ru: typeof en = { label: 'Подписки и разделы' };
const menuText = { en, ru };

/** Opens the subscriptions drawer. Visible on phones only, so every page header needs one. */
export function MenuButton(): JSX.Element {
  const { sideOpen, setSideOpen } = useShell();
  const t = useText(menuText);

  return (
    <IconButton
      size="lg"
      className="menu-button"
      label={t.label}
      aria-expanded={sideOpen}
      aria-controls="sidebar"
      data-menu-button
      onClick={() => setSideOpen(!sideOpen)}
    >
      <IconMenu />
    </IconButton>
  );
}
