import { cx } from '../../lib/cx';
import './skeleton.css';

/** Ширины строк в процентах; ряды циклически берут свой набор, чтобы скелет не выглядел штампом. */
const PATTERNS: readonly (readonly string[])[] = [
  ['w45', 'w100', 'w80'],
  ['w30', 'w100', 'w60'],
  ['w60', 'w100', 'w80'],
  ['w45', 'w80'],
  ['w30', 'w100', 'w60'],
  ['w60', 'w100', 'w45'],
];

const line = (width: string, key: string | number): JSX.Element => (
  <span key={key} className={cx('ui-skeleton__line', `ui-skeleton__line--${width}`)} />
);

export interface SkeletonRowsProps {
  count?: number;
  /** Видимая подпись и текст для скринридера. */
  label?: string;
  className?: string;
}

/** Плоские ряды-призраки для загружающегося списка. Без мерцания. */
export function SkeletonRows({
  count = 6,
  label = 'Загружаю ленту…',
  className,
}: SkeletonRowsProps): JSX.Element {
  return (
    <div className={cx('ui-skeleton', className)} aria-busy="true">
      <p className="ui-skeleton__label" role="status">
        {label}
      </p>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="ui-skeleton__row" aria-hidden="true">
          <span className="ui-skeleton__avatar" />
          <span className="ui-skeleton__lines">
            {(PATTERNS[index % PATTERNS.length] ?? []).map((width, lineIndex) =>
              line(width, lineIndex),
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Призрак листа чтения: шапка и пузырь. */
export function SkeletonSheet(): JSX.Element {
  return (
    <div className="ui-skeleton__sheet" aria-hidden="true">
      <div className="ui-skeleton__sheet-head">
        <span className="ui-skeleton__avatar ui-skeleton__avatar--lg" />
        <span className="ui-skeleton__lines">
          {line('w45', 0)}
          {line('w30', 1)}
        </span>
      </div>
      <div className="ui-skeleton__bubble" />
    </div>
  );
}
