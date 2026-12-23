import { errors } from 'telegram';
import { getState, setState, deleteState } from '../db/index.js';
import { nowSec } from '../db/types.js';
import { holdAfterFlood } from './backfillPace.js';
import { UserError } from './errors.js';

/**
 * Единственная точка вызовов MTProto.
 *
 * Все запросы к Telegram идут строго по одному, с паузой между ними. Параллелить
 * или ретраить в цикле нельзя: аккаунт быстро словит FLOOD_WAIT на десятки минут,
 * а в худшем случае — ограничение на сам аккаунт. При FLOOD_WAIT встаёт вся
 * очередь целиком, а не только упавший запрос.
 */

const MIN_DELAY_MS = 1500;
const JITTER_MS = 1500;
const FLOOD_WAIT_KEY = 'flood_wait_until';
/**
 * Дольше этого ждать бессмысленно — задача возвращается в расписание. Стартовая
 * выгрузка этот потолок не использует: она выдерживает срок целиком (backfillPace.ts).
 */
const MAX_FLOOD_WAIT_SEC = 3600;

type Task<T> = () => Promise<T>;

interface QueueItem {
  run: () => Promise<void>;
}

const pending: QueueItem[] = [];
let running = false;
let lastCallAt = 0;

export class FloodWaitPause extends UserError {
  constructor(public readonly seconds: number) {
    super(`Telegram просит подождать ${seconds} с`);
    this.name = 'FloodWaitPause';
  }
}

export function floodWaitUntil(): number | null {
  const raw = getState(FLOOD_WAIT_KEY);
  if (!raw) return null;
  const until = Number(raw);
  if (!Number.isFinite(until) || until <= nowSec()) {
    deleteState(FLOOD_WAIT_KEY);
    return null;
  }
  return until;
}

/** Ставит задачу в очередь и ждёт её результата. */
export function enqueue<T>(task: Task<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    pending.push({
      run: async () => {
        try {
          resolve(await callWithFloodGuard(task));
        } catch (error) {
          reject(error);
        }
      },
    });
    void drain();
  });
}

async function drain(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (pending.length > 0) {
      const item = pending.shift();
      if (!item) break;
      await respectPause();
      await item.run();
    }
  } finally {
    running = false;
  }
}

/** Пауза между запросами плюс глобальная пауза после FLOOD_WAIT. */
async function respectPause(): Promise<void> {
  const until = floodWaitUntil();
  if (until !== null) {
    await sleep((until - nowSec()) * 1000 + 500);
  }

  const elapsed = Date.now() - lastCallAt;
  const wait = MIN_DELAY_MS + Math.random() * JITTER_MS - elapsed;
  if (wait > 0) await sleep(wait);
}

async function callWithFloodGuard<T>(task: Task<T>): Promise<T> {
  try {
    return await task();
  } catch (error) {
    const seconds = floodWaitSeconds(error);
    if (seconds === null) throw error;

    // Ставим на паузу всю очередь: проблема не в конкретном запросе, а в аккаунте.
    setState(FLOOD_WAIT_KEY, String(nowSec() + Math.min(seconds, MAX_FLOOD_WAIT_SEC) + 5));
    // Срыв общий для аккаунта, откуда бы он ни пришёл: выгрузка истории после него
    // остывает дольше живого опроса.
    holdAfterFlood(seconds);
    throw new FloodWaitPause(seconds);
  } finally {
    lastCallAt = Date.now();
  }
}

export function floodWaitSeconds(error: unknown): number | null {
  if (error instanceof errors.FloodWaitError) return error.seconds;
  const message = error instanceof Error ? error.message : String(error);
  const match = /FLOOD_WAIT_(\d+)/.exec(message);
  return match?.[1] ? Number(match[1]) : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}
