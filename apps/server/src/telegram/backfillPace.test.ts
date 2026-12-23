import { beforeEach, describe, expect, it } from 'vitest';
import { deleteState, getState } from '../db/index.js';
import { nowSec } from '../db/types.js';
import {
  configureBackfillPace,
  currentPause,
  getPaceSettings,
  holdAfterFlood,
  markStepDone,
  msUntilNextStep,
  resetBackfillPace,
  spendRequests,
} from './backfillPace.js';
import { enqueue, floodWaitUntil, FloodWaitPause } from './queue.js';

const MIN = 60;
const HOUR = 3600;
const DAY = 24 * HOUR;

beforeEach(() => {
  resetBackfillPace();
  // The queue’s global pause lives in the same database: clear it to keep tests independent.
  deleteState('flood_wait_until');
});

describe('pause after FLOOD_WAIT', () => {
  it('waits out the whole term plus a 15-minute cool-down', () => {
    const now = nowSec();
    expect(holdAfterFlood(120, now)).toBe(now + 120 + 15 * MIN);
    expect(currentPause(now + 1)).toEqual({ reason: 'flood', until: now + 120 + 15 * MIN });
  });

  it('keeps a term over an hour: the shared queue caps it, the backfill does not', () => {
    const now = nowSec();
    const until = holdAfterFlood(6 * HOUR, now);
    expect(until).toBe(now + 6 * HOUR + 15 * MIN);
  });

  it('doubles the cool-down on a repeated failure within a day', () => {
    const now = nowSec();
    expect(holdAfterFlood(10, now)).toBe(now + 10 + 15 * MIN);
    expect(holdAfterFlood(10, now + 1000)).toBe(now + 1000 + 10 + 30 * MIN);
    expect(holdAfterFlood(10, now + 2000)).toBe(now + 2000 + 10 + 60 * MIN);
  });

  it('caps the cool-down at 4 hours', () => {
    const now = nowSec();
    let until = 0;
    for (let i = 0; i < 8; i++) until = holdAfterFlood(0, now + i);
    expect(until).toBe(now + 7 + 4 * HOUR);
  });

  it('does not count failures older than a day as repeated', () => {
    const now = nowSec();
    holdAfterFlood(10, now - DAY - 5);
    expect(holdAfterFlood(10, now)).toBe(now + 10 + 15 * MIN);
  });

  it('does not let a short failure shorten a long pause already set', () => {
    const now = nowSec();
    const long = holdAfterFlood(5 * HOUR, now);
    expect(holdAfterFlood(1, now + 10)).toBe(long);
    expect(currentPause(now + 20)?.until).toBe(long);
  });

  it('lets the backfill run again after the term', () => {
    const now = nowSec();
    const until = holdAfterFlood(30, now);
    expect(currentPause(until - 1)).not.toBeNull();
    expect(currentPause(until)).toBeNull();
  });

  it('survives a restart, being kept in the database rather than memory', () => {
    holdAfterFlood(300);
    expect(Number(getState('backfill_hold_until'))).toBeGreaterThan(nowSec());
  });

  it('stops the backfill by itself on a failure in the shared queue', async () => {
    const before = nowSec();
    await expect(
      enqueue(async () => {
        throw new Error('FLOOD_WAIT_7200');
      }),
    ).rejects.toBeInstanceOf(FloodWaitPause);

    // The backfill waits out the whole term plus the cool-down…
    const hold = currentPause();
    expect(hold?.reason).toBe('flood');
    expect(hold!.until).toBeGreaterThanOrEqual(before + 7200 + 15 * MIN);
    // …while the shared queue, as before, waits an hour at most.
    expect(floodWaitUntil()!).toBeLessThanOrEqual(nowSec() + HOUR + 5);
  });
});

describe('hourly request limit', () => {
  it('runs up to the limit and stops there until the window ends', () => {
    configureBackfillPace({ hourlyLimit: 5 });
    const now = nowSec();

    spendRequests(4, now);
    expect(currentPause(now)).toBeNull();

    spendRequests(1, now + 60);
    expect(currentPause(now + 60)).toEqual({ reason: 'limit', until: now + HOUR });
  });

  it('counts the window from the first request and resets it after an hour', () => {
    configureBackfillPace({ hourlyLimit: 3 });
    const now = nowSec();

    spendRequests(3, now);
    expect(currentPause(now + HOUR - 1)?.reason).toBe('limit');
    expect(currentPause(now + HOUR)).toBeNull();

    // A new window starts from zero, not from the tail of the old one.
    spendRequests(2, now + HOUR);
    expect(currentPause(now + HOUR + 1)).toBeNull();
    spendRequests(1, now + HOUR + 2);
    expect(currentPause(now + HOUR + 2)).toEqual({ reason: 'limit', until: now + 2 * HOUR });
  });

  it('defaults to 300 requests per hour', () => {
    expect(getPaceSettings().hourlyLimit).toBe(300);
  });

  it('gives way to the pause from a failure, which comes first', () => {
    configureBackfillPace({ hourlyLimit: 1 });
    const now = nowSec();
    spendRequests(1, now);
    const until = holdAfterFlood(100, now);
    expect(currentPause(now + 1)).toEqual({ reason: 'flood', until });
  });
});

describe('pause between steps', () => {
  it('delays the next step by the pause plus jitter', () => {
    configureBackfillPace({ gapMs: 10_000, jitterMs: 4_000 });
    const t = 1_000_000;

    expect(msUntilNextStep(t)).toBe(0);
    markStepDone(t);

    const wait = msUntilNextStep(t);
    expect(wait).toBeGreaterThanOrEqual(10_000);
    expect(wait).toBeLessThan(14_000);
    expect(msUntilNextStep(t + wait)).toBe(0);
  });

  it('runs steps back to back without a pause', () => {
    configureBackfillPace({ gapMs: 0, jitterMs: 0 });
    markStepDone(5000);
    expect(msUntilNextStep(5000)).toBe(0);
  });

  it('defaults to a pause of 10–14 seconds', () => {
    expect(getPaceSettings()).toMatchObject({ gapMs: 10_000, jitterMs: 4_000 });
  });
});
