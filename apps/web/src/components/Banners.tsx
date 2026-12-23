import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { Note } from './ui/Note';

/**
 * Предупреждения, из-за которых приложение может «молчать»: нет сессии,
 * очередь на паузе после FLOOD_WAIT, группа сама переехала на дайджест.
 */
export function Banners({ throttled }: { throttled: string[] }): JSX.Element | null {
  const { data: stats } = useQuery({
    queryKey: ['stats'],
    queryFn: api.stats,
    refetchInterval: 30_000,
  });

  if (!stats) return null;

  const floodMinutes =
    stats.floodWaitUntil != null
      ? Math.max(1, Math.ceil((stats.floodWaitUntil - Date.now() / 1000) / 60))
      : null;

  if (stats.hasSession && floodMinutes === null && throttled.length === 0) return null;

  return (
    <div className="app__banners">
      {!stats.hasSession && (
        <Note tone="danger" title="Нет сессии Telegram.">
          Источники не опрашиваются. Выполните <code>pnpm tg:login</code> в корне проекта и
          перезапустите сервер.
        </Note>
      )}
      {floodMinutes !== null && (
        <Note>
          Telegram временно ограничил запросы. Опрос возобновится примерно через {floodMinutes} мин.
        </Note>
      )}
      {throttled.map((name) => (
        <Note key={name} title={`Группа «${name}» даёт слишком много совпадений.`}>
          Она переведена на сводки. Стоит сузить ключевые слова или добавить стоп-слова.
        </Note>
      ))}
    </div>
  );
}
