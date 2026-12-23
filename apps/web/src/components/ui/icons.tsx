import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

/** Shared base: 16 grid, stroke 2, color from the text. CSS sets the size. */
const base = {
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
} as const;

export const IconCheck = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <path d="M3 8.5l3.2 3.2L13 4.8" />
  </svg>
);

export const IconArrowUpRight = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <path d="M6 3h7v7M13 3L4 12" />
  </svg>
);

export const IconPlus = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <path d="M8 2.5v11M2.5 8h11" />
  </svg>
);

export const IconMenu = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <path d="M2 4h12M2 8h12M2 12h12" />
  </svg>
);

export const IconSearch = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <circle cx="7" cy="7" r="4.8" />
    <path d="M10.6 10.6L14 14" />
  </svg>
);

export const IconChevronDown = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <path d="M3.5 6l4.5 4.5L12.5 6" />
  </svg>
);

export const IconClose = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
  </svg>
);

export const IconArrowLeft = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <path d="M10 3L5 8l5 5" />
  </svg>
);

export const IconArrowUp = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <path d="M3.5 10L8 5.5l4.5 4.5" />
  </svg>
);

export const IconArrowDown = (props: IconProps): JSX.Element => (
  <svg {...base} {...props}>
    <path d="M3.5 6L8 10.5 12.5 6" />
  </svg>
);

export const IconMedia = (props: IconProps): JSX.Element => (
  <svg {...base} strokeWidth={1.6} {...props}>
    <rect x="1.5" y="2.5" width="13" height="11" rx="2.5" />
    <path d="M2 12l3.5-3.5L8 11l2-2 4 3.5" />
  </svg>
);

/** Triangle with “!”: the cut-out is painted in the surface color (`--icon-cut`). */
export const IconTriangle = (props: IconProps): JSX.Element => (
  <svg {...base} strokeWidth={1.8} {...props}>
    <path d="M8 1.6L15 14H1z" fill="currentColor" stroke="none" />
    <path d="M8 6v3.6M8 11.9v.1" stroke="var(--icon-cut, var(--surface))" />
  </svg>
);

export const IconInbox = (props: IconProps): JSX.Element => (
  <svg {...base} strokeWidth={1.8} {...props}>
    <path d="M2 9.5l1.7-5.2a1 1 0 01.9-.7h6.8a1 1 0 01.9.7L14 9.5M2 9.5v3a1 1 0 001 1h10a1 1 0 001-1v-3M2 9.5h3.2l.8 1.5h4l.8-1.5H14" />
  </svg>
);
