import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { BulkAddDialog } from './keywords/BulkAddDialog';
import { KEYWORD_SECTIONS, KeywordSection } from './keywords/KeywordSection';
import { Avatar } from './ui/Avatar';
import { Button } from './ui/Button';
import { Count } from './ui/Count';
import { Disclosure } from './ui/Disclosure';
import { ErrorState } from './ui/ErrorState';
import { Pill } from './ui/Pill';
import { SkeletonRows } from './ui/Skeleton';
import './keywords/keywords-tab.css';

export function KeywordsTab({
  subscriptionId,
  readOnlyFor,
}: {
  subscriptionId: number;
  readOnlyFor?: string;
}): JSX.Element {
  const readOnly = readOnlyFor !== undefined;
  const queryClient = useQueryClient();
  const [bulkOpen, setBulkOpen] = useState(false);

  const {
    data: keywords,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['keywords', subscriptionId],
    queryFn: () => api.keywords(subscriptionId),
  });
  const { data: sources } = useQuery({
    queryKey: ['sources', subscriptionId],
    queryFn: () => api.sources(subscriptionId),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['keywords', subscriptionId] });
  const all = keywords ?? [];
  const perSource = sources ?? [];

  if (isLoading)
    return (
      <SkeletonRows className="keywords__skeleton" label="Загружаю ключевые слова…" count={3} />
    );

  if (isError) {
    return (
      <ErrorState
        title="Не удалось загрузить ключевые слова."
        onRetry={() => void refetch()}
        retrying={isFetching}
      >
        Сервер не ответил. Проверьте соединение и повторите попытку.
      </ErrorState>
    );
  }

  return (
    <div className="keywords">
      {readOnly && (
        <p className="keywords__lead keywords__lead--readonly">
          Слова ведёт {readOnlyFor}. Здесь они только для чтения.
        </p>
      )}
      <p className="keywords__lead">
        Сообщение попадает в ленту, если в нём есть все обязательные слова, хотя бы одно из «любого
        из» и ни одного стоп-слова.
      </p>

      <section className="keywords__section" aria-labelledby="keywords-common">
        <div className="keywords__bar">
          <h2 className="keywords__heading" id="keywords-common">
            Общие для всей подписки
          </h2>
          {!readOnly && (
            <Button size="sm" onClick={() => setBulkOpen(true)}>
              Добавить списком
            </Button>
          )}
        </div>
        <div className="keywords__kinds">
          {KEYWORD_SECTIONS.map((section) => (
            <KeywordSection
              key={section.kind}
              subscriptionId={subscriptionId}
              sourceId={null}
              section={section}
              keywords={all.filter(
                (keyword) => keyword.source_id === null && keyword.kind === section.kind,
              )}
              onChange={refresh}
              readOnly={readOnly}
            />
          ))}
        </div>
      </section>

      {!readOnly && (
        <BulkAddDialog
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
          subscriptionId={subscriptionId}
          keywords={all}
        />
      )}

      {perSource.length > 0 && (
        <section className="keywords__section" aria-labelledby="keywords-per-source">
          <h2 className="keywords__heading" id="keywords-per-source">
            Только для источника
            <Count value={perSource.length} variant="soft" />
          </h2>
          <ul className="ui-disclosure-list">
            {perSource.map((source) => {
              const name = source.title ?? source.input;
              return (
                <li key={source.binding_id}>
                  <Disclosure
                    header={
                      <span className="keywords__source">
                        <Avatar name={name} size="sm" />
                        <span className="keywords__source-name">Только для «{name}»</span>
                        {source.use_own_keywords_only === 1 && <Pill>общие слова отключены</Pill>}
                      </span>
                    }
                  >
                    <div className="keywords__kinds">
                      {KEYWORD_SECTIONS.map((section) => (
                        <KeywordSection
                          key={section.kind}
                          subscriptionId={subscriptionId}
                          sourceId={source.source_id}
                          section={section}
                          headingLevel={3}
                          keywords={all.filter(
                            (keyword) =>
                              keyword.source_id === source.source_id &&
                              keyword.kind === section.kind,
                          )}
                          onChange={refresh}
                          readOnly={readOnly}
                        />
                      ))}
                    </div>
                  </Disclosure>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
