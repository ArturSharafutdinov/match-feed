import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, REFUSED_EVENT } from '../api';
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
  demo: 'This is a demo with made-up data. Look around; changes are switched off.',
  refused: 'Nothing was changed: this is switched off in the demo.',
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
  demo: 'Это демо с выдуманными данными. Смотрите свободно, изменения отключены.',
  refused: 'Ничего не изменилось: в демо это отключено.',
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

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.me });
  const demo = me?.readOnly === true;
  const refused = useRefused();

  if (!stats) return null;

  const floodMinutes =
    stats.floodWaitUntil != null
      ? Math.max(1, Math.ceil((stats.floodWaitUntil - Date.now() / 1000) / 60))
      : null;

  if (!demo && stats.hasSession && floodMinutes === null && throttled.length === 0) return null;

  return (
    <div className="app__banners">
      {demo && (
        <div role="status">
          <Note>{refused ? t.refused : t.demo}</Note>
        </div>
      )}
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

/** True for a few seconds after the server refused a change. */
function useRefused(): boolean {
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    const show = () => {
      setRefused(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setRefused(false), 4000);
    };
    window.addEventListener(REFUSED_EVENT, show);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(REFUSED_EVENT, show);
    };
  }, []);

  return refused;
}
