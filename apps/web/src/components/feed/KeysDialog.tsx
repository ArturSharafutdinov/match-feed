import { useText } from '../../i18n/locale';
import { Dialog } from '../ui/Dialog';
import './keys-dialog.css';

const en = {
  title: 'Keyboard shortcuts',
  move: 'next and previous message',
  read: 'mark as read',
  open: 'open in Telegram',
  search: 'go to search',
  help: 'this window',
  note: 'Shortcuts don’t work while you’re typing in a field.',
};
const ru: typeof en = {
  title: 'Клавиши',
  move: 'следующее и предыдущее сообщение',
  read: 'отметить прочитанным',
  open: 'открыть в Telegram',
  search: 'перейти к поиску',
  help: 'это окно',
  note: 'Клавиши не работают, пока вы печатаете в поле.',
};
const keysText = { en, ru };

/** Feed hotkeys, the most frequently used first. */
const KEYS: { keys: string[]; action: 'move' | 'read' | 'open' | 'search' | 'help' }[] = [
  { keys: ['j', 'k'], action: 'move' },
  { keys: ['e'], action: 'read' },
  { keys: ['o'], action: 'open' },
  { keys: ['/'], action: 'search' },
  { keys: ['?'], action: 'help' },
];

export function KeysDialog({ open, onClose }: { open: boolean; onClose: () => void }): JSX.Element {
  const t = useText(keysText);

  return (
    <Dialog open={open} onClose={onClose} title={t.title}>
      <dl className="keys-dialog__list">
        {KEYS.map((item) => (
          <div key={item.action} className="keys-dialog__row">
            <dt>
              {item.keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dt>
            <dd>{t[item.action]}</dd>
          </div>
        ))}
      </dl>
      <p className="keys-dialog__note">{t.note}</p>
    </Dialog>
  );
}
