import { Fragment, type ReactNode } from 'react';
import { useLocale } from './locale';

/**
 * Remounts the tree when the language changes, so that text produced by plain
 * functions (dates, plurals) is rebuilt along with everything else.
 */
export function LocaleRoot({ children }: { children: ReactNode }): JSX.Element {
  return <Fragment key={useLocale()}>{children}</Fragment>;
}
