import type { Api } from 'telegram';
import { getClient } from './client.js';
import { enqueue } from './queue.js';
import { inputPeer } from './peer.js';
import { messageLink } from './link.js';
import type { SourceRow } from '../db/types.js';

export interface FetchedPost {
  messageId: number;
  text: string;
  date: number;
  link: string;
  senderTitle: string | null;
  hasMedia: boolean;
  /** Id of the forum topic, if the group is split into topics. */
  topicId: number | null;
}

/** How many recent messages are read when a source is first polled. */
export const INITIAL_SCAN = 50;
/** Upper bound per tick: the rest is picked up by the next one. */
const MAX_PER_TICK = 200;

/** A backfill page: the limit of one history request to Telegram. */
export const HISTORY_PAGE = 100;

export interface FetchResult {
  posts: FetchedPost[];
  /**
   * Highest id read, which may be above that of the last post: messages without
   * text make no post but have been read all the same.
   */
  lastId: number;
  /** The limit was hit: the source has more unread. */
  hasMore: boolean;
}

export async function fetchNewPosts(source: SourceRow): Promise<FetchResult> {
  const raw =
    source.last_seen_msg_id === 0
      ? // First poll: take the latest messages so there is something to show at once.
        await getLatest(source, INITIAL_SCAN)
      : await getSince(source, source.last_seen_msg_id, MAX_PER_TICK);

  return {
    posts: collapseAlbums(raw, source),
    lastId: highestId(raw, source.last_seen_msg_id),
    hasMore: raw.length >= MAX_PER_TICK,
  };
}

export async function fetchRecentPosts(source: SourceRow, limit: number): Promise<FetchedPost[]> {
  return collapseAlbums(await getLatest(source, limit), source);
}

/**
 * Where a backfill window starts: the id of the newest message older than
 * `sinceDate`; everything newer has to be read. 0 means the history is shorter
 * than the window, so reading starts from the very beginning.
 */
export async function findHistoryStart(source: SourceRow, sinceDate: number): Promise<number> {
  const peer = inputPeer(source);

  const messages = await enqueue(async () => {
    const client = await getClient();
    return client.getMessages(peer, { limit: 1, offsetDate: sinceDate });
  });

  return (messages as unknown as Api.Message[])[0]?.id ?? 0;
}

/** Id of the newest message of a source; 0 if the source is empty. */
export async function latestMessageId(source: SourceRow): Promise<number> {
  const peer = inputPeer(source);

  const messages = await enqueue(async () => {
    const client = await getClient();
    return client.getMessages(peer, { limit: 1 });
  });

  return (messages as unknown as Api.Message[])[0]?.id ?? 0;
}

export interface HistoryPage {
  posts: FetchedPost[];
  /** Highest id read: the next page follows it. */
  lastId: number;
  /** How many messages Telegram returned, before merging albums and dropping empty ones. */
  rawCount: number;
}

/**
 * A page of history going forward, from `afterId` towards newer messages.
 *
 * Reading goes from old to new, like regular polling: post ids in the journal
 * then grow with the date, and an interrupted backfill resumes from the last id
 * with no gaps. An album cut by a page boundary may yield a record linking to a
 * message that is not its first; that is harmless, and the repeat is caught by
 * the text comparison.
 */
export async function fetchHistoryPage(
  source: SourceRow,
  afterId: number,
  limit: number = HISTORY_PAGE,
): Promise<HistoryPage> {
  const raw = await getSince(source, afterId, limit);
  return {
    posts: collapseAlbums(raw, source),
    lastId: highestId(raw, afterId),
    rawCount: raw.length,
  };
}

/** The highest message id in a page, or `floor` if the page holds nothing newer. */
function highestId(messages: Api.Message[], floor: number): number {
  return messages.reduce((max, message) => Math.max(max, message.id), floor);
}

/**
 * Messages newer than `minId`, oldest first.
 *
 * The order matters. A plain request gives the newest `limit` messages, and if
 * the source wrote more than that, everything in between would be lost for good:
 * the cursor would move to the highest id. Going from old to new, a tick takes
 * the nearest chunk, moves the cursor exactly past it and leaves the tail for the
 * next tick.
 */
async function getSince(source: SourceRow, minId: number, limit: number): Promise<Api.Message[]> {
  const peer = inputPeer(source);

  const messages = await enqueue(async () => {
    const client = await getClient();
    return client.getMessages(peer, {
      limit: Math.min(limit, MAX_PER_TICK),
      minId,
      reverse: true,
    });
  });

  return messages as unknown as Api.Message[];
}

/** The latest messages of a source, in chronological order. */
async function getLatest(source: SourceRow, limit: number): Promise<Api.Message[]> {
  const peer = inputPeer(source);

  const messages = await enqueue(async () => {
    const client = await getClient();
    return client.getMessages(peer, { limit: Math.min(limit, MAX_PER_TICK) });
  });

  // Telegram returns newest first here, so reverse.
  return [...(messages as unknown as Api.Message[])].reverse();
}

/**
 * A post with several photos arrives as several messages sharing a groupedId.
 * They are merged into one record: the text is in one message of the album, and
 * the link points to the first.
 */
function collapseAlbums(messages: Api.Message[], source: SourceRow): FetchedPost[] {
  const username = source.username;
  if (!username) return [];

  const albums = new Map<string, Api.Message[]>();
  const posts: FetchedPost[] = [];

  for (const message of messages) {
    const groupedId = message.groupedId?.toString();
    if (!groupedId) {
      const post = toPost(message, username);
      if (post) posts.push(post);
      continue;
    }
    const bucket = albums.get(groupedId);
    if (bucket) bucket.push(message);
    else albums.set(groupedId, [message]);
  }

  for (const group of albums.values()) {
    const sorted = [...group].sort((a, b) => a.id - b.id);
    const withText = sorted.find((message) => (message.message ?? '').trim().length > 0);
    const anchor = sorted[0];
    if (!withText || !anchor) continue;
    const post = toPost(withText, username);
    if (post) {
      posts.push({
        ...post,
        messageId: anchor.id,
        link: messageLink(username, anchor.id, post.topicId ?? undefined),
      });
    }
  }

  return posts.sort((a, b) => a.messageId - b.messageId);
}

function toPost(message: Api.Message, username: string): FetchedPost | null {
  // `message.message` is both the text and the caption of media. Ads and news
  // posts are almost always media plus caption, so no separate branch is needed.
  const text = (message.message ?? '').trim();
  if (!text) return null;

  const topicId = forumTopicId(message);

  return {
    messageId: message.id,
    text,
    date: message.date,
    link: messageLink(username, message.id, topicId ?? undefined),
    senderTitle: senderTitle(message),
    hasMedia: Boolean(message.media),
    topicId,
  };
}

/**
 * Id of the forum topic a message belongs to.
 *
 * Telegram flags such messages with `forumTopic` and puts the root of the thread
 * in `replyToTopId`. For a direct reply to the first message of a topic it is
 * empty, and `replyToMsgId` is the root. Messages in the General topic have no
 * reply header at all, so their link stays plain.
 */
function forumTopicId(message: Api.Message): number | null {
  const replyTo = message.replyTo;
  if (!replyTo || !('forumTopic' in replyTo) || !replyTo.forumTopic) return null;
  return replyTo.replyToTopId ?? replyTo.replyToMsgId ?? null;
}

function senderTitle(message: Api.Message): string | null {
  const forwarded = message.fwdFrom;
  if (forwarded?.fromName) return forwarded.fromName;
  if (message.postAuthor) return message.postAuthor;
  return null;
}
