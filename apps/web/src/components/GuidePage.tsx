import { useText } from '../i18n/locale';
import type { GuideContent } from './guide/content';
import { guideEn } from './guide/GuideEn';
import { guideRu } from './guide/GuideRu';
import { Page } from './shell/Page';
import './guide/guide-page.css';

const guideText: Record<'en' | 'ru', GuideContent> = { en: guideEn, ru: guideRu };

/**
 * The user guide. It lives in the app rather than the README because “why does it
 * find nothing?” comes up while the keywords tab is on the screen.
 */
export function GuidePage(): JSX.Element {
  const { title, lead, contentsLabel, sections, Body } = useText(guideText);

  return (
    <Page title={title} width="reading" lead={lead}>
      <div className="guide">
        <nav className="guide__contents" aria-label={contentsLabel}>
          <ul>
            {Object.entries(sections).map(([id, label]) => (
              <li key={id}>
                <a href={`#guide-${id}`}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>

        <Body />
      </div>
    </Page>
  );
}
