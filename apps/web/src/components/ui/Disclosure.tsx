import { useId, useState, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { IconChevronDown } from './icons';
import './disclosure.css';

export interface DisclosureProps {
  /** Содержимое шапки внутри кнопки-раскрывашки. Только фразовое: ни кнопок, ни ссылок. */
  header: ReactNode;
  /** Справа от кнопки, но вне её: сюда ставят переключатель, чтобы не вкладывать интерактивное в интерактивное. */
  aside?: ReactNode;
  /** Контролируемое состояние. Без него компонент хранит его сам (`defaultOpen`). */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
  className?: string;
}

/**
 * Ряд-аккордеон. Плоский, без карточки: ряды отделяет линия.
 * Список таких рядов оформляют классом `ui-disclosure-list` на `<ul>` и `<li>` вокруг каждого.
 */
export function Disclosure({
  header,
  aside,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  children,
  className,
}: DisclosureProps): JSX.Element {
  const [inner, setInner] = useState(defaultOpen);
  const open = openProp ?? inner;
  const panelId = useId();

  const toggle = () => {
    const next = !open;
    if (openProp === undefined) setInner(next);
    onOpenChange?.(next);
  };

  return (
    <div className={cx('ui-disclosure', className)}>
      <div className="ui-disclosure__head">
        <button
          type="button"
          className="ui-disclosure__toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={toggle}
        >
          <span className="ui-disclosure__header">{header}</span>
          <IconChevronDown className="ui-disclosure__chevron" />
        </button>
        {aside && <div className="ui-disclosure__aside">{aside}</div>}
      </div>
      <div id={panelId} className="ui-disclosure__panel" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
