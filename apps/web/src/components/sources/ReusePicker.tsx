import { useId, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, type KnownSource, type Source } from '../../api';
import { Button } from '../ui/Button';
import { Note } from '../ui/Note';
import './reuse-picker.css';

/**
 * Добавление источника, который уже заведён в другой подписке.
 * Запись остаётся одна, поэтому Telegram опрашивается один раз независимо от
 * того, в скольких группах источник используется.
 */
export function ReusePicker({
  subscriptionId,
  linked,
  onChange,
  guard,
}: {
  subscriptionId: number;
  linked: Source[];
  onChange: () => void;
  guard: (what: string, run: () => void) => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  const {
    data: known,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['all-sources'],
    queryFn: api.allSources,
    enabled: open,
  });

  const link = useMutation({
    mutationFn: (sourceId: number) => api.linkSource(subscriptionId, sourceId),
    onSuccess: onChange,
  });

  const alreadyHere = new Set(linked.map((source) => source.source_id));
  const available = (known ?? []).filter((source) => !alreadyHere.has(source.id));

  return (
    <div className="reuse-picker">
      <Button
        variant="text"
        className="reuse-picker__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        Добавить источник из другой подписки
      </Button>

      <div id={panelId} hidden={!open}>
        <div aria-live="polite">
          {isLoading && <p className="reuse-picker__status">Загружаю источники…</p>}
        </div>

        {isError && (
          <Note
            tone="danger"
            title="Не удалось загрузить источники."
            actions={
              <Button variant="accent" onClick={() => void refetch()} disabled={isFetching}>
                Повторить
              </Button>
            }
          >
            Сервер не ответил. Проверьте соединение и повторите попытку.
          </Note>
        )}

        {link.error && (
          <Note tone="danger" className="reuse-picker__error">
            {link.error.message}
          </Note>
        )}

        {known && available.length === 0 && (
          <p className="reuse-picker__status">
            Все известные источники уже добавлены в эту подписку.
          </p>
        )}

        {available.length > 0 && (
          <ul className="reuse-picker__list">
            {available.map((source: KnownSource) => {
              const name = source.title ?? source.input;
              return (
                <li key={source.id} className="reuse-picker__item">
                  <span className="reuse-picker__text">
                    <span className="reuse-picker__name">{name}</span>
                    {source.subscription_names && (
                      <span className="reuse-picker__where">
                        уже в: {source.subscription_names}
                      </span>
                    )}
                  </span>
                  <Button
                    size="sm"
                    disabled={link.isPending}
                    aria-label={`Добавить сюда «${name}»`}
                    onClick={() => guard(name, () => link.mutate(source.id))}
                  >
                    Добавить сюда
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        {open && (
          <Button
            variant="text"
            size="sm"
            className="reuse-picker__close"
            onClick={() => setOpen(false)}
          >
            Свернуть
          </Button>
        )}
      </div>
    </div>
  );
}
