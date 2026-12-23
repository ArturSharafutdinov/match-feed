import { useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import type { SourceStatus } from '../../api';
import './status-pill.css';

/** Status labels: one map for the whole app. */
const en: Record<SourceStatus, string> = {
  ok: 'working',
  pending: 'checking',
  needs_join: 'needs joining',
  error: 'error',
};
const ru: typeof en = {
  ok: 'работает',
  pending: 'проверяется',
  needs_join: 'нужно вступить',
  error: 'ошибка',
};
const statusText = { en, ru };

/**
 * The glyphs differ in shape, not only color: checked circle, dashed ring, diamond, triangle.
 * The cut-outs (check mark, “!”) are real holes (evenodd), not background-colored paint.
 */
function Glyph({ status }: { status: SourceStatus }): JSX.Element {
  const common = { viewBox: '0 0 13 13', 'aria-hidden': true, focusable: false } as const;

  switch (status) {
    case 'ok':
      return (
        <svg {...common} fill="currentColor">
          <path
            fillRule="evenodd"
            d="M6.5.5a6 6 0 100 12 6 6 0 000-12zM3.5 6.7l.9-.9 1.6 1.6 3.4-3.5.9.9L6 9.2z"
          />
        </svg>
      );
    case 'pending':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth={1.6}>
          <circle cx="6.5" cy="6.5" r="5.2" strokeDasharray="2.6 2.2" />
        </svg>
      );
    case 'needs_join':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
          <path d="M6.5 1L12 6.5 6.5 12 1 6.5z" />
        </svg>
      );
    case 'error':
      return (
        <svg {...common} fill="currentColor">
          <path
            fillRule="evenodd"
            d="M6.5 1L12.3 11.5H.7zM5.9 4.6h1.2v3.7H5.9zM5.9 9.4h1.2v1.2H5.9z"
          />
        </svg>
      );
  }
}

/** Source status: a word plus a glyph. */
export function StatusPill({
  status,
  className,
}: {
  status: SourceStatus;
  className?: string;
}): JSX.Element {
  const t = useText(statusText);

  return (
    <span className={cx('ui-status', `ui-status--${status}`, className)}>
      <Glyph status={status} />
      {t[status]}
    </span>
  );
}
