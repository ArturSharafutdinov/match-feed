type GuideSectionId =
  | 'start'
  | 'keywords'
  | 'notify'
  | 'pause'
  | 'sets'
  | 'share'
  | 'services'
  | 'dups'
  | 'nothing'
  | 'account';

/** The guide in one language. Each language has its own component: the text is prose with markup. */
export interface GuideContent {
  title: string;
  lead: string;
  contentsLabel: string;
  /** Section titles, in the order of the table of contents. */
  sections: Record<GuideSectionId, string>;
  Body: () => JSX.Element;
}
