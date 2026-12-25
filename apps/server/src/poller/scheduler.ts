import { dueSources, pollIntervalFor, scheduleNextCheck } from '../db/polling.js';
import { hasSession } from '../telegram/client.js';
import { FloodWaitPause, floodWaitUntil } from '../telegram/queue.js';
import { publish } from '../notify/feed.js';
import { processSource, recordSourceFailure } from './processSource.js';
import { runBackfill } from './backfill.js';

/**
 * The polling scheduler. Each tick takes the sources that are due and processes
 * them one by one. There is deliberately no parallelism: everything goes through
 * the single queue of Telegram requests.
 */

const TICK_MS = 30_000;
/** Polling more often than once a minute is pointless: the queue cannot keep up. */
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

/** One pass over the sources that are due, then a slice of the history backfill. */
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
      // Several subscriptions with different intervals may share a source; the
      // shortest wins.
      const configured = pollIntervalFor(source.id);
      if (configured === null) continue;

      let interval = Math.max(MIN_INTERVAL_SEC, configured);

      try {
        const result = await processSource(source);
        if (result.hasMore) {
          // A backlog piled up: do not wait a full interval, continue on the next tick.
          interval = 0;
        }
        if (result.matched > 0 || result.duplicates > 0) {
          console.log(
            `[poller] ${source.username ?? source.id}: ${result.matched} matches, ` +
              `${result.duplicates} duplicates in ${result.scanned} messages`,
          );
        }
      } catch (error) {
        if (error instanceof FloodWaitPause) {
          // The whole queue has stopped; this and other sources are picked up later.
          publish({ type: 'flood-wait', until: floodWaitUntil() });
          return;
        }
        console.error(`[poller] ${source.username ?? source.id}:`, (error as Error).message);
        recordSourceFailure(source, error);
      } finally {
        scheduleNextCheck(source, interval);
      }
    }

    // The archive is loaded only after live polling, within a time budget.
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
