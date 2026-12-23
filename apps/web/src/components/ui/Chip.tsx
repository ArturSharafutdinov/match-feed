import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { IconClose } from './icons';
import './chip.css';

interface ChipBase {
  tone?: 'neutral' | 'soft' | 'outline';
  /** Глиф или короткая метка перед текстом: вид слова должен читаться формой, а не цветом. */
  prefix?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Кнопка удаления и её имя для скринридера идут только вместе. */
export type ChipProps = ChipBase &
  (
    | { onRemove?: undefined; removeLabel?: undefined }
    | { onRemove: () => void; removeLabel: string }
  );

/** Чип: подключённый набор, ключевое слово. Список из них оформляет вызывающий код. */
export function Chip(props: ChipProps): JSX.Element {
  const { tone = 'neutral', prefix, children, className } = props;

  return (
    <span
      className={cx(
        'ui-chip',
        tone !== 'neutral' && `ui-chip--${tone}`,
        prefix !== undefined && 'ui-chip--prefixed',
        props.onRemove === undefined && 'ui-chip--static',
        className,
      )}
    >
      {prefix !== undefined && (
        <span className="ui-chip__prefix" aria-hidden="true">
          {prefix}
        </span>
      )}
      {children}
      {props.onRemove !== undefined && (
        <button
          type="button"
          className="ui-chip__remove"
          aria-label={props.removeLabel}
          onClick={props.onRemove}
        >
          <IconClose />
        </button>
      )}
    </span>
  );
}
