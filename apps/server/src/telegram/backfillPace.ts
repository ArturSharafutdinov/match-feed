import { deleteState, getState, setState } from '../db/index.js';
import { nowSec } from '../db/types.js';

/**
 * The pace of the history backfill.
 *
 * The shared queue (queue.ts) already waits 1.5–3 s between any two requests to
 * Telegram. That is not enough for a backfill, which reads hundreds of pages in a
 * row and has to be clearly slower than live polling. Three independent guards:
 *
 * 1. A pause between backfill steps, on top of the queue’s.
 * 2. A limit on backfill requests per hour.
 * 3. A cool-down after FLOOD_WAIT: on top of the term Telegram named, which the
 *    shared queue waits out too, the backfill stays silent for a while longer,
 *    and repeated failures within a day make that grow. Returning to the old pace
 *    right away means running into the next, longer one.
 *
 * The state is kept in the database: after a restart the backfill must not forget
 * that Telegram has just asked it to slow down.
 */

export interface PaceSettings {
  /** Pause between backfill steps on top of the queue’s, ms. */
  gapMs: number;
  /** Random addition to the pause, ms. */
  jitterMs: number;
  /** How many requests the backfill may make per hour. */
  hourlyLimit: number;
  /** Cool-down after the first failure of the day, s. Each further one doubles it. */
  cooldownSec: number;
  /** Upper bound of the cool-down, s. */
  maxCooldownSec: number;
}

const DEFAULTS: PaceSettings = {
  gapMs: 10_000,
  jitterMs: 4_000,
  hourlyLimit: 300,
  cooldownSec: 15 * 60,
  maxCooldownSec: 4 * 60 * 60,
};

const HOLD_KEY = 'backfill_hold_until';
const FLOODS_KEY = 'backfill_floods';
const WINDOW_KEY = 'backfill_window';

const HOUR_SEC = 60 * 60;
/** Failures older than a day do not count as repeated. */
const FLOOD_MEMORY_SEC = 24 * 60 * 60;
/** No point keeping more: the cool-down has long hit its ceiling. */
const FLOOD_LOG_SIZE = 20;

let settings: PaceSettings = { ...DEFAULTS };
/** When the next step is allowed; kept in memory: nothing to wait for after a restart. */
let stepDueAt = 0;

type PauseReason = 'flood' | 'limit';

export interface Pause {
  reason: PauseReason;
  /** Unix time when the backfill may continue. */
  until: number;
}

export function getPaceSettings(): PaceSettings {
  return { ...settings };
}

/** Changes the pace. For tests; in production the defaults apply. */
export function configureBackfillPace(patch: Partial<PaceSettings>): void {
  settings = { ...settings, ...patch };
}

/** Restores the defaults and erases the stored state. */
export function resetBackfillPace(): void {
  settings = { ...DEFAULTS };
  stepDueAt = 0;
  deleteState(HOLD_KEY);
  deleteState(FLOODS_KEY);
  deleteState(WINDOW_KEY);
}

/**
 * Telegram demanded a pause: the backfill stays silent for all of `seconds` plus
 * a cool-down. Returns the time it is paused until. A short failure does not
 * shorten a longer pause already set.
 */
export function holdAfterFlood(seconds: number, now: number = nowSec()): number {
  const floods = [...recentFloods(now), now].slice(-FLOOD_LOG_SIZE);
  setState(FLOODS_KEY, JSON.stringify(floods));

  const cooldown = Math.min(
    settings.cooldownSec * 2 ** (floods.length - 1),
    settings.maxCooldownSec,
  );
  const until = Math.max(readHold(now) ?? 0, now + Math.max(0, Math.ceil(seconds)) + cooldown);
  setState(HOLD_KEY, String(until));
  return until;
}

/** The pause holding the backfill back now; `null` if it may run. */
export function currentPause(now: number = nowSec()): Pause | null {
  const hold = readHold(now);
  if (hold !== null) return { reason: 'flood', until: hold };

  const window = readWindow(now);
  if (window && window.used >= settings.hourlyLimit) {
    return { reason: 'limit', until: window.start + HOUR_SEC };
  }
  return null;
}

/** Records the requests the backfill is about to make. */
export function spendRequests(count: number, now: number = nowSec()): void {
  const window = readWindow(now);
  const next = window
    ? { start: window.start, used: window.used + count }
    : { start: now, used: count };
  setState(WINDOW_KEY, JSON.stringify(next));
}

/** Milliseconds until the next step; 0 if it may go now. */
export function msUntilNextStep(nowMs: number = Date.now()): number {
  return Math.max(0, stepDueAt - nowMs);
}

/** A step is done: the next one waits for the pause plus a random addition. */
export function markStepDone(nowMs: number = Date.now()): void {
  stepDueAt = nowMs + settings.gapMs + Math.random() * settings.jitterMs;
}

function recentFloods(now: number): number[] {
  const parsed = parseJson(getState(FLOODS_KEY));
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (value): value is number => typeof value === 'number' && now - value < FLOOD_MEMORY_SEC,
  );
}

function readHold(now: number): number | null {
  const raw = getState(HOLD_KEY);
  if (!raw) return null;
  const until = Number(raw);
  if (!Number.isFinite(until) || until <= now) {
    deleteState(HOLD_KEY);
    return null;
  }
  return until;
}

/** The hourly request window; an expired window does not exist. */
function readWindow(now: number): { start: number; used: number } | null {
  const parsed = parseJson(getState(WINDOW_KEY)) as { start?: unknown; used?: unknown } | null;
  if (!parsed || typeof parsed.start !== 'number' || typeof parsed.used !== 'number') return null;
  if (now - parsed.start >= HOUR_SEC) return null;
  return { start: parsed.start, used: parsed.used };
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
