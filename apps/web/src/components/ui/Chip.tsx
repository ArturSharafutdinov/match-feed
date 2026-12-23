import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { IconClose } from './icons';
import './chip.css';

interface ChipBase {
  tone?: 'neutral' | 'soft' | 'outline';
  /** Glyph or short mark before the text: the kind of a word must show in shape, not only color. */
  prefix?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** The remove button and its accessible name only come together. */
export type ChipProps = ChipBase &
  (
    | { onRemove?: undefined; removeLabel?: undefined }
    | { onRemove: () => void; removeLabel: string }
  );

/** Chip: an attached set or a keyword. The caller lays out the list of them. */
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
