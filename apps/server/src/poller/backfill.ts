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
 * Стартовая выгрузка истории за N дней.
 *
 * Идёт в тех же тиках планировщика, но только после обычного опроса и в рамках
 * бюджета времени: живые новости не должны ждать, пока догрузится архив.
 * Темп намеренно неспешный (backfillPace.ts): пауза между шагами, лимит запросов
 * в час и остывание после FLOOD_WAIT. Выгрузка не горит, а аккаунт у парсера один.
 *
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

    const pause = currentPause();
    if (pause) {
      announcePause(pause);
      return;
    }

    // Пауза между шагами. Не влезает в бюджет тика — не ждём, следующий тик придёт
    // уже после неё; влезает — ждём здесь, а потом всё проверяем заново: пока мы
    // спали, могла прийти пауза от Telegram или смениться набор связей.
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
      // Пауза у Telegram общая для всей очереди — выгрузка не виновата, и
      // помечать связь сбойной нельзя: после паузы она продолжится сама.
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
 * Сколько запросов к Telegram сделает шаг. Подготовка окна — один (ещё один, если
 * у источника нет курсора и надо узнать его последнее сообщение), страница — один.
 */
function stepCost(binding: BoundSource): number {
  if (binding.backfill_state !== 'pending') return 1;
  return (getSource(binding.source_id)?.last_seen_msg_id ?? 0) > 0 ? 1 : 2;
}

let announced = '';

/** Одна строка в лог на каждую паузу: тик идёт каждые полминуты, повторять незачем. */
function announcePause(pause: Pause): void {
  const key = `${pause.reason}:${pause.until}`;
  if (key === announced) return;
  announced = key;

  const at = new Date(pause.until * 1000).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });
  console.log(
    pause.reason === 'flood'
      ? `[backfill] выгрузка ждёт до ${at}: Telegram просил подождать, после срока ещё остываем`
      : `[backfill] исчерпан лимит выгрузки (${getPaceSettings().hourlyLimit} запросов в час), продолжим в ${at}`,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
