import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useText } from '../i18n/locale';
import { Note } from './ui/Note';

const en = {
  noSessionTitle: 'No Telegram session.',
  noSession: (command: ReactNode) => (
    <>Sources aren’t being checked. Run {command} in the project root, then restart the server.</>
  ),
  floodWait: (minutes: number) =>
    `Telegram has temporarily limited requests. Checking will resume in about ${minutes} min.`,
  throttledTitle: (name: string) => `“${name}” is producing too many matches.`,
  throttled: 'It has been switched to digests. Consider narrowing keywords or adding stop words.',
};
const ru: typeof en = {
  noSessionTitle: 'Нет сессии Telegram.',
  noSession: (command) => (
    <>Источники не опрашиваются. Выполните {command} в корне проекта и перезапустите сервер.</>
  ),
  floodWait: (minutes) =>
    `Telegram временно ограничил запросы. Опрос возобновится примерно через ${minutes} мин.`,
  throttledTitle: (name) => `Подписка «${name}» даёт слишком много совпадений.`,
  throttled: 'Она переведена на сводки. Стоит сузить ключевые слова или добавить стоп-слова.',
};
const bannersText = { en, ru };

/**
 * Warnings about why the app may have gone quiet: no Telegram session, polling paused after
 * FLOOD_WAIT, or a subscription switched to digests because it matched too much.
 */
export function Banners({ throttled }: { throttled: string[] }): JSX.Element | null {
  const { data: stats } = useQuery({
    queryKey: ['stats'],
    queryFn: api.stats,
    refetchInterval: 30_000,
  });
  const t = useText(bannersText);

  if (!stats) return null;

  const floodMinutes =
    stats.floodWaitUntil != null
      ? Math.max(1, Math.ceil((stats.floodWaitUntil - Date.now() / 1000) / 60))
      : null;

  if (stats.hasSession && floodMinutes === null && throttled.length === 0) return null;

  return (
    <div className="app__banners">
      {!stats.hasSession && (
        <Note tone="danger" title={t.noSessionTitle}>
          {t.noSession(<code>pnpm tg:login</code>)}
        </Note>
      )}
      {floodMinutes !== null && <Note>{t.floodWait(floodMinutes)}</Note>}
      {throttled.map((name) => (
        <Note key={name} title={t.throttledTitle(name)}>
          {t.throttled}
        </Note>
      ))}
    </div>
  );
}
