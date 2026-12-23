import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import './empty-state.css';

interface EmptyStateStep {
  title: string;
  text: string;
}

export interface EmptyStateProps {
  title: string;
  /** Пояснение: что произошло и что делать дальше. */
  children?: ReactNode;
  /** Кнопки и ссылки действий. */
  actions?: ReactNode;
  /** Крупная мятная пилюля «0» слева: «Inbox zero» как маленькая победа. */
  zero?: boolean;
  /** Реальная последовательность шагов (для первого запуска): оправдывает нумерацию. */
  steps?: EmptyStateStep[];
  size?: 'md' | 'sm';
  headingLevel?: 2 | 3;
  className?: string;
}

/**
 * Пустое состояние. Стоит в начале колонки и выровнено по левому краю:
 * пустота — приглашение к действию, а не повод рисовать картинку.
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
