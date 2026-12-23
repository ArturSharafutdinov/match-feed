import { nowSec } from '../db/types.js';

/**
 * Counts failures per user in a fixed window, in memory. Used to stop someone
 * from trying login codes one after another in the bot.
 */
export function createAttemptLimiter(max: number, windowSec: number) {
  const failures = new Map<number, { resetAt: number; count: number }>();

  const current = (userId: number) => {
    const entry = failures.get(userId);
    return entry && entry.resetAt > nowSec() ? entry : undefined;
  };

  return {
    exhausted: (userId: number): boolean => (current(userId)?.count ?? 0) >= max,
    fail: (userId: number): void => {
      const entry = current(userId);
      if (entry) entry.count++;
      else failures.set(userId, { resetAt: nowSec() + windowSec, count: 1 });
    },
  };
}
