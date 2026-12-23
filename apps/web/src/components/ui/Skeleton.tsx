import { useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import './skeleton.css';

const skeletonText = {
  en: { loadingFeed: 'Loading the feed…' },
  ru: { loadingFeed: 'Загружаю ленту…' },
};

/** Line widths in percent; rows cycle through them so the skeleton does not look stamped out. */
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
  /** Visible caption, also read by screen readers. */
  label?: string;
  className?: string;
}

/** Flat ghost rows for a loading list. No shimmer. */
export function SkeletonRows({ count = 6, label, className }: SkeletonRowsProps): JSX.Element {
  const t = useText(skeletonText);

  return (
    <div className={cx('ui-skeleton', className)} aria-busy="true">
      <p className="ui-skeleton__label" role="status">
        {label ?? t.loadingFeed}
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

/** Ghost of the reading sheet: header and bubble. */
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
