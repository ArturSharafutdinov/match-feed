import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteState, getDb, setState } from '../db/index.js';
import { nowSec, type SourceRow } from '../db/types.js';
import type { ProcessResult } from './processSource.js';

const poller = vi.hoisted(() => ({
  session: true,
  processSource: vi.fn<(source: SourceRow) => Promise<ProcessResult>>(),
  recordSourceFailure: vi.fn(),
  runBackfill: vi.fn(async () => {}),
}));

vi.mock('../telegram/client.js', () => ({ hasSession: () => poller.session }));
vi.mock('./processSource.js', () => ({
  processSource: poller.processSource,
  recordSourceFailure: poller.recordSourceFailure,
}));
vi.mock('./backfill.js', () => ({ runBackfill: poller.runBackfill }));

const { tick } = await import('./scheduler.js');
const { FloodWaitPause } = await import('../telegram/queue.js');

const quiet: ProcessResult = { matched: 0, duplicates: 0, scanned: 0, hasMore: false };

const nextCheckIn = (id: number) =>
  (getDb().prepare('SELECT next_check_at FROM sources WHERE id = ?').get(id) as SourceRow)
    .next_check_at - nowSec();

/** Two sources of one subscription; the first is polled first. */
beforeEach(() => {
  vi.clearAllMocks();
  poller.session = true;
  poller.processSource.mockResolvedValue(quiet);
  deleteState('flood_wait_until');
  getDb().exec(`
    DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM users;
    INSERT INTO users (id, created_at) VALUES (9, 0);
    INSERT INTO subscriptions (id, user_id, name, poll_interval_sec, created_at)
      VALUES (1, 9, 'Jobs', 600, 0);
    INSERT INTO sources (id, input, username, tg_peer_id, status, next_check_at, created_at)
      VALUES (1, 'a', 'a', '1', 'ok', 0, 0), (2, 'b', 'b', '2', 'ok', 1, 0);
    INSERT INTO subscription_sources (subscription_id, source_id, created_at)
      VALUES (1, 1, 0), (1, 2, 0);
  `);
});

describe('a polling tick', () => {
  it('reads the sources that are due and schedules the next check', async () => {
    await tick();

    expect(poller.processSource).toHaveBeenCalledTimes(2);
    expect(nextCheckIn(1)).toBeGreaterThanOrEqual(599);
    expect(poller.runBackfill).toHaveBeenCalledOnce();
  });

  it('comes back at once to a source with more unread', async () => {
    poller.processSource.mockResolvedValueOnce({ ...quiet, hasMore: true });

    await tick();

    expect(nextCheckIn(1)).toBeLessThan(10);
    expect(nextCheckIn(2)).toBeGreaterThanOrEqual(599);
  });

  it('records a failing source and goes on to the next', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    poller.processSource.mockRejectedValueOnce(new Error('CHANNEL_PRIVATE'));

    await tick();

    expect(poller.recordSourceFailure).toHaveBeenCalledOnce();
    expect(poller.processSource).toHaveBeenCalledTimes(2);
  });

  it('stops altogether when Telegram asks to wait, without blaming the source', async () => {
    poller.processSource.mockRejectedValueOnce(new FloodWaitPause(60));

    await tick();

    expect(poller.processSource).toHaveBeenCalledOnce();
    expect(poller.recordSourceFailure).not.toHaveBeenCalled();
    expect(poller.runBackfill).not.toHaveBeenCalled();
  });

  it('does nothing during a pause or without a session', async () => {
    setState('flood_wait_until', String(nowSec() + 60));
    await tick();
    deleteState('flood_wait_until');
    poller.session = false;
    await tick();

    expect(poller.processSource).not.toHaveBeenCalled();
  });
});
