import { getBoundSource, getSource, getSubscription } from '../db/repo.js';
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
import { applyToGroup } from './processSource.js';

/**
 * Стартовая выгрузка истории за N дней.
 *
 * Идёт в тех же тиках планировщика, но только после обычного опроса и в рамках
 * бюджета времени: живые новости не должны ждать, пока догрузится архив.
 * Читаем от начала окна к новым сообщениям, поэтому id постов растут вместе с
 * датой, а граница с обычным опросом проходит по курсору источника на старте:
 * выше него читает опрос, ниже — выгрузка. Возможное перекрытие безвредно, пост
 * уникален по подписке, источнику и номеру сообщения.
 */

const DAY_SEC = 24 * 60 * 60;
const BUDGET_MS = 20_000;

export async function runBackfill(budgetMs: number = BUDGET_MS): Promise<void> {
  const deadline = Date.now() + budgetMs;

  while (Date.now() < deadline) {
    const bindingId = nextBackfillBindingId();
    if (bindingId === undefined) return;

    const binding = getBoundSource(bindingId);
    if (!binding) return;

    try {
      await backfillStep(binding);
    } catch (error) {
      // Пауза у Telegram общая для всей очереди — выгрузка не виновата, и
      // помечать связь сбойной нельзя: после паузы она продолжится сама.
      if (error instanceof FloodWaitPause) throw error;
      failBackfill(binding.binding_id, (error as Error).message);
      console.error(
        `[backfill] ${binding.username ?? binding.source_id}:`,
        (error as Error).message,
      );
    }
  }
}

/** Один шаг выгрузки: подготовка окна или одна страница истории. */
export async function backfillStep(binding: BoundSource): Promise<void> {
  const source = getSource(binding.source_id);
  const subscription = getSubscription(binding.subscription_id);
  if (!source || !subscription) return;

  if (binding.backfill_state === 'pending') {
    const since = nowSec() - subscription.backfill_days * DAY_SEC;
    const minId = await findHistoryStart(source, since);
    // Курсор источника — граница с обычным опросом. У источника, который ещё
    // не опрашивался, его нет: берём самое новое сообщение.
    const upper = source.last_seen_msg_id > 0 ? source.last_seen_msg_id : await latestMessageId(source);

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
  const { matched } = applyToGroup(binding, posts, false, 'backfill');

  const reached = posts.length > 0 ? (posts[posts.length - 1]?.date ?? null) : null;
  advanceBackfill(binding.binding_id, { minId: page.lastId, loaded: matched, reached });

  if (page.rawCount < HISTORY_PAGE || page.lastId >= binding.backfill_upper_id) {
    finishBackfill(binding.binding_id);
  }
}
