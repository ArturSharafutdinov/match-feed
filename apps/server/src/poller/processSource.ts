import { activeBindings, clearBackfill } from '../db/sources.js';
import { advanceLastSeen, markSourceError } from '../db/polling.js';
import { findCrossPostOriginal, getMatch, insertMatch } from '../db/matches.js';
import { getSubscription, listKeywords } from '../db/subscriptions.js';
import type { BoundSource, MatchOrigin, SourceRow } from '../db/types.js';
import { buildRuleset, textHash } from '../matching/rules.js';
import { matchCompiled } from '../matching/matcher.js';
import {
  fetchNewPosts,
  fetchRecentPosts,
  INITIAL_SCAN,
  type FetchedPost,
} from '../telegram/fetch.js';
import { dispatchMatch } from '../notify/dispatch.js';
import { storedError } from '../telegram/errors.js';

export interface ProcessResult {
  scanned: number;
  matched: number;
  duplicates: number;
  /** У источника осталось непрочитанное — стоит проверить его снова сразу. */
  hasMore: boolean;
}

/**
 * Читает новые сообщения источника и раскладывает их по группам поиска.
 *
 * Источник общий, поэтому Telegram опрашивается **один раз**, сколько бы групп
 * его ни использовало, а дальше один и тот же набор сообщений прогоняется через
 * правила каждой группы отдельно. Курсор `last_seen_msg_id` тоже общий — он
 * относится к источнику, а не к группе.
 */
export async function processSource(source: SourceRow): Promise<ProcessResult> {
  const bindings = activeBindings(source.id);
  if (bindings.length === 0) return empty();

  const { posts, hasMore } = await fetchNewPosts(source);

  let matched = 0;
  let duplicates = 0;

  for (const binding of bindings) {
    // Источник, только что привязанный к новой группе, не должен молчать до
    // следующего поста: курсор уже далеко впереди, поэтому для такой связи
    // отдельно прогоняем свежую историю.
    const forBinding = binding.backfill_pending
      ? await fetchRecentPosts(source, INITIAL_SCAN)
      : posts;

    // Отсечка по времени возобновления к свежепривязанному источнику не
    // применяется: его историю пользователь хочет видеть именно сейчас.
    const result = applyToSubscription(binding, forBinding, !binding.backfill_pending);
    matched += result.matched;
    duplicates += result.duplicates;

    if (binding.backfill_pending) clearBackfill(binding.binding_id);
  }

  const highestId = posts.reduce(
    (max, post) => Math.max(max, post.messageId),
    source.last_seen_msg_id,
  );
  // Курсор двигаем даже когда ничего не совпало: иначе те же сообщения
  // будут перечитываться на каждом тике.
  if (highestId > source.last_seen_msg_id) advanceLastSeen(source.id, highestId);

  return { scanned: posts.length, matched, duplicates, hasMore };
}

/**
 * Прогоняет сообщения через правила подписки и записывает совпадения.
 *
 * Сообщения стартовой выгрузки (`origin: 'backfill'`) идут тем же путём, но без
 * уведомлений и без отсечки по паузе: это архив, а не новости. Дубли для них
 * ищутся по дате публикации, а в ленте они сразу прочитаны.
 */
export function applyToSubscription(
  binding: BoundSource,
  posts: FetchedPost[],
  applyResumeCutoff = true,
  origin: MatchOrigin = 'live',
): { matched: number; duplicates: number } {
  const subscription = getSubscription(binding.subscription_id);
  if (!subscription) return { matched: 0, duplicates: 0 };

  const archive = origin === 'backfill';
  const cutoff = applyResumeCutoff ? subscription.resumed_at : null;
  const rules = buildRuleset(binding, listKeywords(subscription.id));
  let matched = 0;
  let duplicates = 0;

  for (const post of posts) {
    // Опубликовано, пока подписка стояла на паузе, — пропускаем.
    if (cutoff !== null && post.date < cutoff) continue;

    const result = matchCompiled(post.text, rules);
    if (!result.matched) continue;

    const hash = textHash(post.text);
    // Тот же пост из другого источника внутри окна — сохраняем, но не уведомляем.
    const original = findCrossPostOriginal(
      subscription.id,
      hash,
      subscription.dedup_window_hours,
      archive ? post.date : null,
    );

    const id = insertMatch({
      subscriptionId: subscription.id,
      sourceId: binding.source_id,
      tgMessageId: post.messageId,
      text: post.text,
      textHash: hash,
      messageDate: post.date,
      link: post.link,
      matchedTerms: result.terms,
      senderTitle: post.senderTitle,
      hasMedia: post.hasMedia,
      dupOfMatchId: original?.id ?? null,
      origin,
      isRead: archive,
    });

    // null означает, что это сообщение уже записано в этой группе поиска.
    if (id === null) continue;

    if (original) {
      duplicates++;
      continue;
    }

    matched++;
    if (archive) continue;
    const row = getMatch(id);
    if (row) dispatchMatch(subscription, row);
  }

  return { matched, duplicates };
}

export interface TestHit {
  messageId: number;
  text: string;
  link: string;
  terms: string[];
}

/**
 * Сухой прогон по последним сообщениям: показать, что нашлось бы, ничего не
 * сохраняя. Нужен, чтобы подобрать ключевые слова, не дожидаясь новых сообщений
 * и не засоряя ленту мусорными совпадениями.
 */
export async function testSource(
  source: SourceRow,
  binding: BoundSource,
  limit = INITIAL_SCAN,
): Promise<TestHit[]> {
  const rules = buildRuleset(binding, listKeywords(binding.subscription_id));
  const posts = await fetchRecentPosts(source, limit);

  return posts
    .map((post) => ({ post, result: matchCompiled(post.text, rules) }))
    .filter(({ result }) => result.matched)
    .map(({ post, result }) => ({
      messageId: post.messageId,
      text: post.text,
      link: post.link,
      terms: result.terms,
    }));
}

export function recordSourceFailure(source: SourceRow, error: unknown): void {
  markSourceError(source.id, storedError(error));
}

function empty(): ProcessResult {
  return { scanned: 0, matched: 0, duplicates: 0, hasMore: false };
}
