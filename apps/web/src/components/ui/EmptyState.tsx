import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import './empty-state.css';

interface EmptyStateStep {
  title: string;
  text: string;
}

export interface EmptyStateProps {
  title: string;
  /** What happened and what to do next. */
  children?: ReactNode;
  /** Action buttons and links. */
  actions?: ReactNode;
  /** Large mint “0” pill on the left: inbox zero as a small win. */
  zero?: boolean;
  /** A real sequence of steps (first run), which is what justifies numbering them. */
  steps?: EmptyStateStep[];
  size?: 'md' | 'sm';
  headingLevel?: 2 | 3;
  className?: string;
}

/**
 * Empty state, left-aligned at the top of the column: emptiness is an invitation
 * to act, not an occasion for an illustration.
 */
export function EmptyState({
  title,
  children,
  actions,
  zero,
  steps,
  size = 'md',
  headingLevel = 2,
  className,
}: EmptyStateProps): JSX.Element {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';

  return (
    <div className={cx('ui-empty', className)}>
      <div className={cx(zero && 'ui-empty__win')}>
        {zero && (
          <span className="ui-empty__zero" aria-hidden="true">
            0
          </span>
        )}
        <Heading className={cx('ui-empty__title', size === 'sm' && 'ui-empty__title--sm')}>
          {title}
        </Heading>
      </div>
      {children && <div className="ui-empty__text">{children}</div>}
      {steps && (
        <ol className="ui-empty__steps">
          {steps.map((step) => (
            <li key={step.title}>
              <strong>{step.title}</strong>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      )}
      {actions && <div className="ui-empty__actions">{actions}</div>}
    </div>
  );
}
