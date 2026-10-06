import { IconButton } from '../ui/IconButton';
import { IconMenu } from '../ui/icons';
import { useShell } from './ShellContext';

/** Открывает ящик с подписками. Виден только на телефоне; нужен в шапке каждой страницы. */
export function MenuButton(): JSX.Element {
  const { sideOpen, setSideOpen } = useShell();

  return (
    <IconButton
      size="lg"
      className="menu-button"
      label="Подписки и разделы"
      aria-expanded={sideOpen}
      aria-controls="sidebar"
      data-menu-button
      onClick={() => setSideOpen(!sideOpen)}
    >
      <IconMenu />
    </IconButton>
  );
}
