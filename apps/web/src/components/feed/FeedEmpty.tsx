import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { useShell } from '../shell/ShellContext';

export interface FeedEmptyProps {
  /** Применён поиск или период. */
  filtering: boolean;
  query: string;
  unreadOnly: boolean;
  /** У пользователя вообще нет подписок. */
  noSubscriptions: boolean;
  /** Лента одной подписки; без него — общая. */
  subscriptionId?: number;
  /** Подписка своя: только тогда лента зовёт добавить источники и слова. */
  canEdit?: boolean;
  onShowAll: () => void;
  onResetSearch: () => void;
}

/**
 * Пустая лента значит разное, и текст это различает: не нашлось по условиям,
 * не осталось непрочитанного или совсем ничего нет.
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

  // Поиск с включённым фильтром идёт только по непрочитанному: без подсказки пустой результат
  // выглядит как «в архиве этого нет».
  if (filtering) {
    return (
      <EmptyState
        size="sm"
        title={
          unreadOnly ? 'Среди новых ничего не нашлось.' : 'Ничего не нашлось по этим условиям.'
        }
        actions={
          <>
            {unreadOnly && (
              <Button variant="accent" onClick={onShowAll}>
                Искать по всему архиву
              </Button>
            )}
            <Button variant="text" onClick={onResetSearch}>
              Сбросить поиск
            </Button>
          </>
        }
      >
        {unreadOnly && query && <p>Запрос «{query}» проверен только среди непрочитанного.</p>}
      </EmptyState>
    );
  }

  if (unreadOnly) {
    return (
      <EmptyState
        zero
        title="Всё разобрано."
        actions={
          <>
            <Button variant="accent" onClick={onShowAll}>
              Показать все совпадения
            </Button>
            {subscriptionId !== undefined && canEdit && (
              <Button variant="text" to={`/subscriptions/${subscriptionId}/keywords`}>
                Настроить слова
              </Button>
            )}
          </>
        }
      >
        Новых совпадений нет. Как только в источниках появится что-то подходящее, оно окажется
        здесь.
      </EmptyState>
    );
  }

  if (noSubscriptions) {
    return (
      <EmptyState
        title="Пока пусто."
        steps={[
          { title: 'Создайте подписку', text: 'Одна тема слежения, например «Игровые приставки».' },
          { title: 'Добавьте источники', text: 'Публичные каналы и группы.' },
          { title: 'Задайте ключевые слова', text: 'Что именно искать.' },
        ]}
        actions={
          <>
            <Button
              variant="accent"
              onClick={() => {
                setComposing(true);
                setSideOpen(true);
              }}
            >
              Создать подписку
            </Button>
            <Button variant="text" to="/guide">
              Как это работает
            </Button>
          </>
        }
      >
        Добавьте источники и ключевые слова — совпадения появятся здесь.
      </EmptyState>
    );
  }

  return (
    <EmptyState
      title="Пока пусто."
      actions={
        subscriptionId !== undefined &&
        canEdit && (
          <>
            <Button variant="accent" to={`/subscriptions/${subscriptionId}/sources`}>
              Добавить источники
            </Button>
            <Button variant="text" to={`/subscriptions/${subscriptionId}/keywords`}>
              Задать слова
            </Button>
          </>
        )
      }
    >
      {canEdit
        ? 'Добавьте источники и ключевые слова — совпадения появятся здесь.'
        : 'Совпадений пока нет. Как только в источниках появится что-то подходящее, оно окажется здесь.'}
    </EmptyState>
  );
}
