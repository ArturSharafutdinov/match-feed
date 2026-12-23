import { GrammyError } from 'grammy';

/**
 * The bot’s send queue: messages to one chat go out in order, with a pause.
 *
 * A digest is one message per match, while Telegram allows about one message a
 * second per chat. Without the queue part of a batch would be rejected with 429
 * and lost, because the database already marks it as sent.
 */

const RETRIES = 5;
let gapMs = 1100;
const tails = new Map<string, Promise<void>>();

/** The pause between messages to one chat; only tests change it. */
export function setSendGap(ms: number): void {
  gapMs = ms;
}

export function enqueueSend(chatId: string, task: () => Promise<unknown>): Promise<void> {
  const result = (tails.get(chatId) ?? Promise.resolve()).then(() => withRetry(task));
  // A failed message must not hold back the ones after it.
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
