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
  /** The source has more unread, so it is worth checking again right away. */
  hasMore: boolean;
}

/**
 * Reads the new messages of a source and spreads them over subscriptions.
 *
 * A source is shared, so Telegram is polled **once** however many subscriptions
 * use it, and the same messages are then run through the rules of each one. The
 * `last_seen_msg_id` cursor is shared too: it belongs to the source, not to a
 * subscription.
 */
export async function processSource(source: SourceRow): Promise<ProcessResult> {
  const bindings = activeBindings(source.id);
  if (bindings.length === 0) return empty();

  const { posts, hasMore } = await fetchNewPosts(source);

  let matched = 0;
  let duplicates = 0;

  for (const binding of bindings) {
    // A source just added to a subscription must not stay silent until the next
    // post: the cursor is far ahead, so recent history is run for this link.
    const forBinding = binding.backfill_pending
      ? await fetchRecentPosts(source, INITIAL_SCAN)
      : posts;

    // The resume cutoff does not apply to a newly added source: the user wants to
    // see its history right now.
    const result = applyToSubscription(binding, forBinding, !binding.backfill_pending);
    matched += result.matched;
    duplicates += result.duplicates;

    if (binding.backfill_pending) clearBackfill(binding.binding_id);
  }

  const highestId = posts.reduce(
    (max, post) => Math.max(max, post.messageId),
    source.last_seen_msg_id,
  );
  // Move the cursor even when nothing matched, or the same messages would be
  // read again on every tick.
  if (highestId > source.last_seen_msg_id) advanceLastSeen(source.id, highestId);

  return { scanned: posts.length, matched, duplicates, hasMore };
}

/**
 * Runs messages through the rules of a subscription and records the matches.
 *
 * Backfilled messages (`origin: 'backfill'`) take the same path but without
 * notifications or the pause cutoff: they are an archive, not news. Their
 * duplicates are found by publication date, and they show as read in the feed.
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
    // Published while the subscription was paused: skip.
    if (cutoff !== null && post.date < cutoff) continue;

    const result = matchCompiled(post.text, rules);
    if (!result.matched) continue;

    const hash = textHash(post.text);
    // The same post from another source within the window: keep it, do not notify.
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

    // null means the subscription already has this message.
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
 * A dry run over recent messages: shows what would be found without saving
 * anything, so keywords can be tuned without waiting for new messages or filling
 * the feed with junk.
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
