import { useText } from '../../i18n/locale';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { useShell } from '../shell/ShellContext';

const en = {
  nothingNew: 'Nothing found among unread matches.',
  nothingFound: 'Nothing matches these filters.',
  searchAll: 'Search the whole archive',
  resetSearch: 'Reset search',
  unreadOnlyQuery: (query: string) => `Only unread matches were searched for “${query}”.`,
  caughtUp: 'All caught up.',
  showAll: 'Show all matches',
  editKeywords: 'Edit keywords',
  noNewMatches: 'No new matches. When something relevant appears in the sources, it shows up here.',
  empty: 'Nothing here yet.',
  steps: [
    { title: 'Create a subscription', text: 'One topic to watch, such as “Game consoles”.' },
    { title: 'Add sources', text: 'Public channels and groups.' },
    { title: 'Set keywords', text: 'What exactly to look for.' },
  ],
  createSubscription: 'Create subscription',
  guide: 'How it works',
  addSourcesAndKeywords: 'Add sources and keywords, and matches will show up here.',
  addSources: 'Add sources',
  setKeywords: 'Set keywords',
  noMatchesYet: 'No matches yet. When something relevant appears in the sources, it shows up here.',
};
const ru: typeof en = {
  nothingNew: 'Среди новых ничего не нашлось.',
  nothingFound: 'Ничего не нашлось по этим условиям.',
  searchAll: 'Искать по всему архиву',
  resetSearch: 'Сбросить поиск',
  unreadOnlyQuery: (query) => `Запрос «${query}» проверен только среди непрочитанного.`,
  caughtUp: 'Всё разобрано.',
  showAll: 'Показать все совпадения',
  editKeywords: 'Настроить слова',
  noNewMatches:
    'Новых совпадений нет. Как только в источниках появится что-то подходящее, оно окажется здесь.',
  empty: 'Пока пусто.',
  steps: [
    { title: 'Создайте подписку', text: 'Одна тема слежения, например «Игровые приставки».' },
    { title: 'Добавьте источники', text: 'Публичные каналы и группы.' },
    { title: 'Задайте ключевые слова', text: 'Что именно искать.' },
  ],
  createSubscription: 'Создать подписку',
  guide: 'Как это работает',
  addSourcesAndKeywords: 'Добавьте источники и ключевые слова — совпадения появятся здесь.',
  addSources: 'Добавить источники',
  setKeywords: 'Задать слова',
  noMatchesYet:
    'Совпадений пока нет. Как только в источниках появится что-то подходящее, оно окажется здесь.',
};
const emptyText = { en, ru };

export interface FeedEmptyProps {
  /** A search query or a date range is applied. */
  filtering: boolean;
  query: string;
  unreadOnly: boolean;
  /** The user has no subscriptions at all. */
  noSubscriptions: boolean;
  /** The feed of one subscription; omitted for the combined feed. */
  subscriptionId?: number;
  /** The user owns the subscription; only then does the feed suggest adding sources and keywords. */
  canEdit?: boolean;
  onShowAll: () => void;
  onResetSearch: () => void;
}

/**
 * An empty feed can mean different things, and the text tells them apart: nothing matched
 * the filters, nothing is left unread, or there is nothing at all.
 */
export function FeedEmpty({
  filtering,
  query,
  unreadOnly,
  noSubscriptions,
  subscriptionId,
  canEdit = true,
  onShowAll,
  onResetSearch,
}: FeedEmptyProps): JSX.Element {
  const { setComposing, setSideOpen } = useShell();
  const t = useText(emptyText);

  // With the unread filter on, a search covers unread matches only. Without a hint an empty
  // result would read as “the archive doesn't have it”.
  if (filtering) {
    return (
      <EmptyState
        size="sm"
        title={unreadOnly ? t.nothingNew : t.nothingFound}
        actions={
          <>
            {unreadOnly && (
              <Button variant="accent" onClick={onShowAll}>
                {t.searchAll}
              </Button>
            )}
            <Button variant="text" onClick={onResetSearch}>
              {t.resetSearch}
            </Button>
          </>
        }
      >
        {unreadOnly && query && <p>{t.unreadOnlyQuery(query)}</p>}
      </EmptyState>
    );
  }

  if (unreadOnly) {
    return (
      <EmptyState
        zero
        title={t.caughtUp}
        actions={
          <>
            <Button variant="accent" onClick={onShowAll}>
              {t.showAll}
            </Button>
            {subscriptionId !== undefined && canEdit && (
              <Button variant="text" to={`/subscriptions/${subscriptionId}/keywords`}>
                {t.editKeywords}
              </Button>
            )}
          </>
        }
      >
        {t.noNewMatches}
      </EmptyState>
    );
  }

  if (noSubscriptions) {
    return (
      <EmptyState
        title={t.empty}
        steps={t.steps}
        actions={
          <>
            <Button
              variant="accent"
              onClick={() => {
                setComposing(true);
                setSideOpen(true);
              }}
            >
              {t.createSubscription}
            </Button>
            <Button variant="text" to="/guide">
              {t.guide}
            </Button>
          </>
        }
      >
        {t.addSourcesAndKeywords}
      </EmptyState>
    );
  }

  return (
    <EmptyState
      title={t.empty}
      actions={
        subscriptionId !== undefined &&
        canEdit && (
          <>
            <Button variant="accent" to={`/subscriptions/${subscriptionId}/sources`}>
              {t.addSources}
            </Button>
            <Button variant="text" to={`/subscriptions/${subscriptionId}/keywords`}>
              {t.setKeywords}
            </Button>
          </>
        )
      }
    >
      {canEdit ? t.addSourcesAndKeywords : t.noMatchesYet}
    </EmptyState>
  );
}
