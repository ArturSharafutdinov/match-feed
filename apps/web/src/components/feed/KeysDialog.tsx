import { Dialog } from '../ui/Dialog';
import './keys-dialog.css';

/** Клавиши ленты. Порядок — по частоте использования. */
const KEYS: { keys: string[]; text: string }[] = [
  { keys: ['j', 'k'], text: 'следующее и предыдущее сообщение' },
  { keys: ['e'], text: 'отметить прочитанным' },
  { keys: ['o'], text: 'открыть в Telegram' },
  { keys: ['/'], text: 'перейти к поиску' },
  { keys: ['?'], text: 'это окно' },
];

export function KeysDialog({ open, onClose }: { open: boolean; onClose: () => void }): JSX.Element {
  return (
    <Dialog open={open} onClose={onClose} title="Клавиши">
      <dl className="keys-dialog__list">
        {KEYS.map((item) => (
          <div key={item.text} className="keys-dialog__row">
            <dt>
              {item.keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dt>
            <dd>{item.text}</dd>
          </div>
        ))}
      </dl>
      <p className="keys-dialog__note">Клавиши не работают, пока вы печатаете в поле.</p>
    </Dialog>
  );
}
