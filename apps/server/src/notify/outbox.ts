import { GrammyError } from 'grammy';

/**
 * Очередь отправки в бота: в один чат сообщения уходят по порядку и с паузой.
 *
 * Сводка приходит отдельным сообщением на каждую находку, а Telegram держит
 * около одного сообщения в секунду на чат. Без очереди часть пачки получила бы
 * отказ 429 и пропала: в базе она уже помечена отправленной.
 */

const RETRIES = 5;
let gapMs = 1100;
const tails = new Map<string, Promise<void>>();

/** Пауза между сообщениями в один чат; меняется только в тестах. */
export function setSendGap(ms: number): void {
  gapMs = ms;
}

export function enqueueSend(chatId: string, task: () => Promise<unknown>): Promise<void> {
  const result = (tails.get(chatId) ?? Promise.resolve()).then(() => withRetry(task));
  // Сбой одного сообщения не должен останавливать следующие.
  const tail: Promise<void> = result
    .catch(() => undefined)
    .then(() => sleep(gapMs))
    .then(() => {
      if (tails.get(chatId) === tail) tails.delete(chatId);
    });
  tails.set(chatId, tail);
  return result;
}

async function withRetry(task: () => Promise<unknown>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await task();
      return;
    } catch (error) {
      const wait = error instanceof GrammyError ? error.parameters.retry_after : undefined;
      if (wait === undefined || attempt >= RETRIES) throw error;
      await sleep(wait * 1000);
    }
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
