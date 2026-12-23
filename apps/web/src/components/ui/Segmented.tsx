import { cx } from '../../lib/cx';
import './segmented.css';

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Имя группы для скринридера, например «Показывать». */
  label: string;
  className?: string;
}

/** Выбор одного из нескольких вариантов, например «Новые | Все». */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: SegmentedProps<T>): JSX.Element {
  return (
    <div role="group" aria-label={label} className={cx('ui-segmented', className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="ui-segmented__option"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
