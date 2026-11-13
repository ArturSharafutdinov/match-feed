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
  /** id темы форума, если группа разбита на темы. */
  topicId: number | null;
}

/** Сколько последних сообщений смотрим при первом подключении источника. */
export const INITIAL_SCAN = 50;
/** Потолок за один тик: остаток доберём следующим. */
export const MAX_PER_TICK = 200;

/** Страница стартовой выгрузки: потолок одного запроса истории у Telegram. */
export const HISTORY_PAGE = 100;

export interface FetchResult {
  posts: FetchedPost[];
  /** Упёрлись в потолок — у источника есть ещё непрочитанное. */
  hasMore: boolean;
}

export async function fetchNewPosts(source: SourceRow): Promise<FetchResult> {
  const raw =
    source.last_seen_msg_id === 0
      ? // Первое подключение: берём последние сообщения, чтобы сразу было что показать.
        await getLatest(source, INITIAL_SCAN)
      : await getSince(source, source.last_seen_msg_id, MAX_PER_TICK);

  return { posts: collapseAlbums(raw, source), hasMore: raw.length >= MAX_PER_TICK };
}

export async function fetchRecentPosts(source: SourceRow, limit: number): Promise<FetchedPost[]> {
  return collapseAlbums(await getLatest(source, limit), source);
}

/**
 * Откуда начинать выгрузку окна: id самого нового сообщения, которое старше
 * `sinceDate`. Читать нужно всё, что новее него. 0 — история короче окна,
 * тогда читаем с самого начала.
 */
export async function findHistoryStart(source: SourceRow, sinceDate: number): Promise<number> {
  const peer = inputPeer(source);

  const messages = await enqueue(async () => {
    const client = await getClient();
    return client.getMessages(peer, { limit: 1, offsetDate: sinceDate });
  });

  return (messages as unknown as Api.Message[])[0]?.id ?? 0;
}

/** id самого нового сообщения источника; 0 — источник пуст. */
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
  /** Наибольший id среди прочитанных сообщений: следующая страница идёт после него. */
  lastId: number;
  /** Сколько сообщений вернул Telegram до схлопывания альбомов и отсева пустых. */
  rawCount: number;
}

/**
 * Страница истории вперёд — от `afterId` к новым сообщениям.
 *
 * Идём от старых к новым, как и обычный опрос: так id постов в журнале растут
 * вместе с датой, а при обрыве выгрузка продолжается с последнего id без
 * дыр. Альбом, разрезанный границей страницы, может дать запись со ссылкой на
 * не первое сообщение — на корректность это не влияет, повтор отсеет сверка
 * текста.
 */
export async function fetchHistoryPage(
  source: SourceRow,
  afterId: number,
  limit: number = HISTORY_PAGE,
): Promise<HistoryPage> {
  const raw = await getSince(source, afterId, limit);
  const lastId = raw.reduce((max, message) => Math.max(max, message.id), afterId);
  return { posts: collapseAlbums(raw, source), lastId, rawCount: raw.length };
}

/**
 * Сообщения новее `minId`, начиная с самых старых.
 *
 * Порядок здесь принципиален. При обычной выборке Telegram отдаёт новейшие
 * `limit` сообщений, и если источник успел написать больше потолка, всё, что
 * между ними, потерялось бы навсегда: курсор ушёл бы вперёд по максимальному id.
 * Идя от старых к новым, мы за тик забираем ближайший кусок, двигаем курсор
 * ровно на него, а хвост доберём следующим тиком.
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

/** Последние сообщения источника, в хронологическом порядке. */
async function getLatest(source: SourceRow, limit: number): Promise<Api.Message[]> {
  const peer = inputPeer(source);

  const messages = await enqueue(async () => {
    const client = await getClient();
    return client.getMessages(peer, { limit: Math.min(limit, MAX_PER_TICK) });
  });

  // Здесь Telegram отдаёт от новых к старым — разворачиваем.
  return [...(messages as unknown as Api.Message[])].reverse();
}

/**
 * Пост с несколькими фото приходит как несколько сообщений с общим groupedId.
 * Схлопываем их в одну запись: текст лежит в одном из сообщений альбома,
 * ссылку строим на первое.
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
  // `message.message` — это и текст сообщения, и подпись к медиа. Объявления и
  // новостные посты почти всегда медиа + подпись, так что отдельной ветки не нужно.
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
 * id темы, к которой относится сообщение.
 *
 * Telegram помечает такие сообщения флагом `forumTopic` и кладёт корень ветки в
 * `replyToTopId`. У прямого ответа на первое сообщение темы `replyToTopId` пуст,
 * и корнем выступает `replyToMsgId`. Сообщения в теме General заголовка ответа
 * не имеют вовсе — для них ссылка остаётся обычной.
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
