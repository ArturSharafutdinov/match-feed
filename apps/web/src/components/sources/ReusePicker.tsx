import { useId, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, type KnownSource, type Source } from '../../api';
import { useText } from '../../i18n/locale';
import { Button } from '../ui/Button';
import { Note } from '../ui/Note';
import './reuse-picker.css';

const en = {
  toggle: 'Add a source from another subscription',
  loading: 'Loading sources…',
  loadFailed: 'Couldn’t load the sources.',
  retry: 'Try again',
  noResponse: 'The server didn’t respond. Check your connection and try again.',
  allAdded: 'All known sources are already in this subscription.',
  alreadyIn: (names: string) => `already in: ${names}`,
  addHereName: (name: string) => `Add here “${name}”`,
  addHere: 'Add here',
  collapse: 'Collapse',
};

const ru: typeof en = {
  toggle: 'Добавить источник из другой подписки',
  loading: 'Загружаю источники…',
  loadFailed: 'Не удалось загрузить источники.',
  retry: 'Повторить',
  noResponse: 'Сервер не ответил. Проверьте соединение и повторите попытку.',
  allAdded: 'Все известные источники уже добавлены в эту подписку.',
  alreadyIn: (names) => `уже в: ${names}`,
  addHereName: (name) => `Добавить сюда «${name}»`,
  addHere: 'Добавить сюда',
  collapse: 'Свернуть',
};

const reusePickerText = { en, ru };

/**
 * Adds a source that already exists in another subscription. The record stays a single one, so
 * Telegram is polled once however many subscriptions use the source.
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
  const t = useText(reusePickerText);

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
        {t.toggle}
      </Button>

      <div id={panelId} hidden={!open}>
        <div aria-live="polite">
          {isLoading && <p className="reuse-picker__status">{t.loading}</p>}
        </div>

        {isError && (
          <Note
            tone="danger"
            title={t.loadFailed}
            actions={
              <Button variant="accent" onClick={() => void refetch()} disabled={isFetching}>
                {t.retry}
              </Button>
            }
          >
            {t.noResponse}
          </Note>
        )}

        {link.error && (
          <Note tone="danger" className="reuse-picker__error">
            {link.error.message}
          </Note>
        )}

        {known && available.length === 0 && <p className="reuse-picker__status">{t.allAdded}</p>}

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
                        {t.alreadyIn(source.subscription_names)}
                      </span>
                    )}
                  </span>
                  <Button
                    size="sm"
                    disabled={link.isPending}
                    aria-label={t.addHereName(name)}
                    onClick={() => guard(name, () => link.mutate(source.id))}
                  >
                    {t.addHere}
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
            {t.collapse}
          </Button>
        )}
      </div>
    </div>
  );
}
