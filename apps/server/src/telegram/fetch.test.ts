import { describe, expect, it, vi } from 'vitest';
import type { SourceRow } from '../db/types.js';

const history = vi.hoisted(() => ({ messages: [] as { id: number; message: string }[] }));

// No pauses between requests and no network: the queue only runs the task.
vi.mock('./queue.js', () => ({ enqueue: <T>(task: () => Promise<T>) => task() }));
vi.mock('./client.js', () => ({
  getClient: async () => ({ getMessages: async () => history.messages }),
}));

const { fetchNewPosts } = await import('./fetch.js');

const source = {
  username: 'photos',
  tg_peer_id: '1',
  access_hash: '1',
  last_seen_msg_id: 100,
} as SourceRow;

describe('reading past messages without text', () => {
  it('reports the last id read even when no message makes a post', async () => {
    history.messages = Array.from({ length: 200 }, (_, i) => ({ id: 101 + i, message: '' }));

    const result = await fetchNewPosts(source);

    // Without this the cursor stays put and the same page is requested for ever.
    expect(result).toEqual({ posts: [], lastId: 300, hasMore: true });
  });

  it('keeps the cursor when nothing new arrived', async () => {
    history.messages = [];

    expect(await fetchNewPosts(source)).toEqual({ posts: [], lastId: 100, hasMore: false });
  });
});
