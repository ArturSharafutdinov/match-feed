import { dueSources, pollIntervalFor, scheduleNextCheck } from '../db/repo.js';
import { hasSession } from '../telegram/client.js';
import { FloodWaitPause, floodWaitUntil } from '../telegram/queue.js';
import { publish } from '../notify/feed.js';
import { processSource, recordSourceFailure } from './processSource.js';
import { runBackfill } from './backfill.js';

/**
 * Планировщик опроса. Каждый тик забирает источники, которым пора на проверку,
 * и обрабатывает их по одному — параллелизма нет намеренно, всё упирается
 * в единственную очередь запросов к Telegram.
 */

const TICK_MS = 30_000;
/** Ниже минуты опрашивать бессмысленно: очередь просто не успеет. */
const MIN_INTERVAL_SEC = 60;

let timer: NodeJS.Timeout | null = null;
let ticking = false;

export function startScheduler(): void {
  if (timer) return;
  timer = setInterval(() => void tick(), TICK_MS);
  timer.unref();
  void tick();
}

export function stopScheduler(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

export async function tick(): Promise<void> {
  if (ticking) return;
  if (!hasSession()) return;

  const pausedUntil = floodWaitUntil();
  if (pausedUntil !== null) {
    publish({ type: 'flood-wait', until: pausedUntil });
    return;
  }

  ticking = true;
  try {
    for (const source of dueSources()) {
      // Источник могут использовать несколько групп поиска с разными интервалами —
      // берём самый частый из них.
      const configured = pollIntervalFor(source.id);
      if (configured === null) continue;

      let interval = Math.max(MIN_INTERVAL_SEC, configured);

      try {
        const result = await processSource(source);
        if (result.hasMore) {
          // Накопился backlog: не ждём полный интервал, доберём его следующим тиком.
          interval = 0;
        }
        if (result.matched > 0 || result.duplicates > 0) {
          console.log(
            `[poller] ${source.username ?? source.id}: ${result.matched} совпадений, ` +
              `${result.duplicates} дублей из ${result.scanned} сообщений`,
          );
        }
      } catch (error) {
        if (error instanceof FloodWaitPause) {
          // Вся очередь встала — доберём этот и остальные источники позже.
          publish({ type: 'flood-wait', until: floodWaitUntil() });
          return;
        }
        console.error(`[poller] ${source.username ?? source.id}:`, (error as Error).message);
        recordSourceFailure(source, error);
      } finally {
        scheduleNextCheck(source, interval);
      }
    }

    // Архив догружается только после живого опроса и в рамках бюджета времени.
    try {
      await runBackfill();
    } catch (error) {
      if (!(error instanceof FloodWaitPause)) throw error;
      publish({ type: 'flood-wait', until: floodWaitUntil() });
    }
  } finally {
    ticking = false;
  }
}
