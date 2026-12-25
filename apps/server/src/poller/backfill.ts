import { exportEnabled } from '../config.js';
import { getBoundSource, getSource } from '../db/sources.js';
import { getSubscription } from '../db/subscriptions.js';
import {
  advanceBackfill,
  failBackfill,
  finishBackfill,
  nextBackfillBindingId,
  startBackfill,
} from '../db/backfill.js';
import { nowSec, type BoundSource } from '../db/types.js';
import {
  fetchHistoryPage,
  findHistoryStart,
  HISTORY_PAGE,
  latestMessageId,
} from '../telegram/fetch.js';
import { FloodWaitPause } from '../telegram/queue.js';
import {
  currentPause,
  getPaceSettings,
  markStepDone,
  msUntilNextStep,
  spendRequests,
  type Pause,
} from '../telegram/backfillPace.js';
import { applyToSubscription } from './processSource.js';
import { storedError } from '../telegram/errors.js';

/**
 * The history backfill for the last N days.
 *
 * It runs within the scheduler’s ticks, but only after regular polling and within
 * a time budget: live news must not wait for the archive. The pace is
 * deliberately slow (backfillPace.ts): a pause between steps, a limit of requests
 * per hour and a cool-down after FLOOD_WAIT. The backfill is not urgent, and
 * there is only one reader account.
 *
 * Reading goes from the start of the window towards new messages, so post ids
 * grow with the date. The border with regular polling is the source’s cursor at
 * the start: polling reads above it, the backfill below. An overlap is harmless,
 * as a post is unique by subscription, source and message number.
 */

const DAY_SEC = 24 * 60 * 60;
const BUDGET_MS = 20_000;

export async function runBackfill(budgetMs: number = BUDGET_MS): Promise<void> {
  if (!exportEnabled()) return;

  const deadline = Date.now() + budgetMs;

  while (Date.now() < deadline) {
    const bindingId = nextBackfillBindingId();
    if (bindingId === undefined) return;

    const pause = currentPause();
    if (pause) {
      announcePause(pause);
      return;
    }

    // The pause between steps. If it does not fit the tick budget, leave it to the
    // next tick; otherwise wait here and check everything again, because a
    // Telegram pause may have arrived or the set of links changed meanwhile.
    const wait = msUntilNextStep();
    if (wait > 0) {
      if (Date.now() + wait >= deadline) return;
      await sleep(wait);
      continue;
    }

    const binding = getBoundSource(bindingId);
    if (!binding) return;

    spendRequests(stepCost(binding));
    try {
      await backfillStep(binding);
    } catch (error) {
      // A Telegram pause hits the whole queue: the backfill is not at fault and the
      // link must not be marked failed. It continues by itself after the pause.
      if (error instanceof FloodWaitPause) throw error;
      failBackfill(binding.binding_id, storedError(error));
      console.error(
        `[backfill] ${binding.username ?? binding.source_id}:`,
        (error as Error).message,
      );
    } finally {
      markStepDone();
    }
  }
}

/**
 * How many Telegram requests a step makes. Preparing the window takes one (one
 * more if the source has no cursor and its last message must be found), a page one.
 */
function stepCost(binding: BoundSource): number {
  if (binding.backfill_state !== 'pending') return 1;
  return (getSource(binding.source_id)?.last_seen_msg_id ?? 0) > 0 ? 1 : 2;
}

let announced = '';

/** One log line per pause: ticks come every half minute, no need to repeat. */
function announcePause(pause: Pause): void {
  const key = `${pause.reason}:${pause.until}`;
  if (key === announced) return;
  announced = key;

  const at = new Date(pause.until * 1000).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
  console.log(
    pause.reason === 'flood'
      ? `[backfill] paused until ${at}: Telegram asked to wait, then an extra cool-down`
      : `[backfill] hourly limit of ${getPaceSettings().hourlyLimit} requests reached, resuming at ${at}`,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One step of the backfill: preparing the window or one page of history. */
export async function backfillStep(binding: BoundSource): Promise<void> {
  const source = getSource(binding.source_id);
  const subscription = getSubscription(binding.subscription_id);
  if (!source || !subscription) return;

  if (binding.backfill_state === 'pending') {
    const since = nowSec() - subscription.backfill_days * DAY_SEC;
    const minId = await findHistoryStart(source, since);
    // The source’s cursor is the border with regular polling. A source never
    // polled has none, so take its newest message.
    const upper =
      source.last_seen_msg_id > 0 ? source.last_seen_msg_id : await latestMessageId(source);

    if (upper === 0 || upper <= minId) {
      startBackfill(binding.binding_id, minId, upper);
      finishBackfill(binding.binding_id);
      return;
    }
    startBackfill(binding.binding_id, minId, upper);
    return;
  }

  const page = await fetchHistoryPage(source, binding.backfill_min_id);
  const posts = page.posts.filter((post) => post.messageId <= binding.backfill_upper_id);
  const { matched } = applyToSubscription(binding, posts, false, 'backfill');

  const reached = posts.length > 0 ? (posts[posts.length - 1]?.date ?? null) : null;
  advanceBackfill(binding.binding_id, { minId: page.lastId, loaded: matched, reached });

  if (page.rawCount < HISTORY_PAGE || page.lastId >= binding.backfill_upper_id) {
    finishBackfill(binding.binding_id);
  }
}
