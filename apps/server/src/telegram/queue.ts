import { errors } from 'telegram';
import { getState, setState, deleteState } from '../db/index.js';
import { nowSec } from '../db/types.js';
import { holdAfterFlood } from './backfillPace.js';
import { UserError } from './errors.js';

/**
 * The only place MTProto calls go through.
 *
 * Requests to Telegram run strictly one at a time with a pause between them. Do
 * not parallelise or retry in a loop: the account quickly gets a FLOOD_WAIT of
 * tens of minutes, or at worst a restriction of the account itself. A FLOOD_WAIT
 * stops the whole queue, not only the request that failed, for the whole term
 * Telegram names. Requests made meanwhile are refused at once: the term can be
 * hours, and neither a page load nor the scheduler should hang that long.
 */

const MIN_DELAY_MS = 1500;
const JITTER_MS = 1500;
const FLOOD_WAIT_KEY = 'flood_wait_until';

type Task<T> = () => Promise<T>;

interface QueueItem {
  run: () => Promise<void>;
  refuse: (error: FloodWaitPause) => void;
}

const pending: QueueItem[] = [];
let running = false;
let lastCallAt = 0;

export class FloodWaitPause extends UserError {
  constructor(public readonly seconds: number) {
    super('flood_wait', Math.ceil(seconds / 60));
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

/** Queues a task and waits for its result. */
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
      refuse: reject,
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
      const until = floodWaitUntil();
      if (until !== null) {
        item.refuse(new FloodWaitPause(until - nowSec()));
        continue;
      }
      await keepDistance();
      await item.run();
    }
  } finally {
    running = false;
  }
}

/** The pause between one request and the next. */
async function keepDistance(): Promise<void> {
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

    // Pause the whole queue: the problem is the account, not this request.
    // A few seconds of margin on top of the term.
    setState(FLOOD_WAIT_KEY, String(nowSec() + seconds + 5));
    // The failure belongs to the account wherever it came from: the history
    // backfill cools down after it for longer than live polling.
    holdAfterFlood(seconds);
    throw new FloodWaitPause(seconds);
  } finally {
    lastCallAt = Date.now();
  }
}

export function floodWaitSeconds(error: unknown): number | null {
  if (error instanceof FloodWaitPause || error instanceof errors.FloodWaitError) {
    return error.seconds;
  }
  const message = error instanceof Error ? error.message : String(error);
  const match = /FLOOD_WAIT_(\d+)/.exec(message);
  return match?.[1] ? Number(match[1]) : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}
