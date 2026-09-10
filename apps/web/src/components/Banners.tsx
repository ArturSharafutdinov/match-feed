import { useQuery } from '@tanstack/react-query';
import { api } from '../api';

/**
 * Предупреждения, из-за которых приложение может «молчать»: нет сессии,
 * очередь на паузе после FLOOD_WAIT, группа сама переехала на дайджест.
 */
export function Banners({ throttled }: { throttled: string[] }): JSX.Element | null {
  const { data: stats } = useQuery({ queryKey: ['stats'], queryFn: api.stats, refetchInterval: 30_000 });

  const floodMinutes =
    stats?.floodWaitUntil != null
      ? Math.max(1, Math.ceil((stats.floodWaitUntil - Date.now() / 1000) / 60))
      : null;

  if (!stats) return null;

  return (
    <>
      {!stats.hasSession && (
        <div className="banner">
          Нет сессии Telegram — источники не опрашиваются. Выполните <code>pnpm tg:login</code> в
          корне проекта и перезапустите сервер.
        </div>
      )}
      {floodMinutes !== null && (
        <div className="banner">
          Telegram временно ограничил запросы. Опрос возобновится примерно через {floodMinutes} мин.
        </div>
      )}
      {throttled.map((name) => (
        <div className="banner" key={name}>
          Группа «{name}» даёт слишком много совпадений — она переведена на сводки. Стоит сузить
          ключевые слова или добавить стоп-слова.
        </div>
      ))}
    </>
  );
}
