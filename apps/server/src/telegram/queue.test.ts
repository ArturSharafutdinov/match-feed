import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteState, getDb } from '../db/index.js';
import { nowSec, type SourceRow } from '../db/types.js';
import { resetBackfillPace } from './backfillPace.js';

const telegram = vi.hoisted(() => ({ getMessages: async (): Promise<unknown[]> => [{}] }));

vi.mock('./client.js', () => ({
  getClient: async () => ({
    getEntity: async () => ({}),
    getMessages: () => telegram.getMessages(),
  }),
}));
vi.mock('./peer.js', () => ({
  describeEntity: () => ({ peerId: '1', accessHash: '1', title: 'Alpha', kind: 'channel' }),
}));

const { enqueue, floodWaitSeconds, floodWaitUntil, FloodWaitPause } = await import('./queue.js');
const { resolveSource } = await import('./resolve.js');

const flood = (seconds: number) =>
  enqueue(async () => {
    throw new Error(`FLOOD_WAIT_${seconds}`);
  });

beforeEach(() => {
  resetBackfillPace();
  deleteState('flood_wait_until');
});

describe('pause after FLOOD_WAIT', () => {
  it('lasts as long as Telegram asked, however long that is', async () => {
    const before = nowSec();
    await expect(flood(7200)).rejects.toBeInstanceOf(FloodWaitPause);

    expect(floodWaitUntil()).toBeGreaterThanOrEqual(before + 7200);
  });

  it('refuses further requests at once instead of holding them', async () => {
    await expect(flood(600)).rejects.toBeInstanceOf(FloodWaitPause);
    const task = vi.fn(async () => 1);

    await expect(enqueue(task)).rejects.toBeInstanceOf(FloodWaitPause);

    expect(task).not.toHaveBeenCalled();
  });

  it('does not extend itself by refusing requests', async () => {
    await expect(flood(600)).rejects.toBeInstanceOf(FloodWaitPause);
    const until = floodWaitUntil();

    await expect(enqueue(async () => 1)).rejects.toBeInstanceOf(FloodWaitPause);

    expect(floodWaitUntil()).toBe(until);
  });

  it('is recognised in the error it raises', () => {
    expect(floodWaitSeconds(new FloodWaitPause(120))).toBe(120);
  });
});

describe('adding a source when Telegram asks to wait', () => {
  it('keeps a resolved source working if only the trial read was stopped', async () => {
    getDb().exec('DELETE FROM sources');
    const id = Number(
      getDb().prepare("INSERT INTO sources (input, created_at) VALUES ('t.me/alpha', 0)").run()
        .lastInsertRowid,
    );
    telegram.getMessages = async () => {
      throw new Error('FLOOD_WAIT_90');
    };

    const source = getDb().prepare('SELECT * FROM sources WHERE id = ?').get(id) as SourceRow;

    expect(await resolveSource(source)).toEqual({ status: 'ok', error: null });
    // Longer than usual: the queue keeps its real pauses between the two requests.
  }, 15_000);
});
