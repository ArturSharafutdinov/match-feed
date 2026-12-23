import { getDb } from '../db/index.js';
import { listAllSubscriptions } from '../db/subscriptions.js';
import { slowestActiveCursor } from '../db/consumers.js';
import { nowSec } from '../db/types.js';

/**
 * Чистка архива. Десяток новостных каналов за пару месяцев раздувает базу,
 * поэтому прочитанные совпадения старше срока хранения удаляются.
 * Непрочитанное не трогаем никогда — это то, что пользователь ещё не видел.
 * Это касается и участников подписки: пока кто-то из них не прочитал
 * совпадение, оно остаётся, даже если владелец давно его закрыл.
 *
 * У подписки с потребителями данных мерка другая: «прочитано» в ленте ничего не
 * значит, держит чистку курсор самого медленного активного потребителя. Всё,
 * что он ещё не подтвердил, остаётся, пока потребитель не заброшен.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
let timer: NodeJS.Timeout | null = null;

export function startRetentionLoop(): void {
  if (timer) return;
  timer = setInterval(() => runRetention(), DAY_MS);
  timer.unref();
  runRetention();
}

export function runRetention(): number {
  const db = getDb();
  let removed = 0;

  for (const subscription of listAllSubscriptions()) {
    if (subscription.retention_days <= 0) continue;
    const cutoff = nowSec() - subscription.retention_days * 24 * 3600;

    const floor = slowestActiveCursor(subscription.id);
    const consumed = floor === null ? 'is_read = 1' : 'id <= ?';
    const params = floor === null ? [subscription.id, cutoff] : [subscription.id, cutoff, floor];

    // Дубли удалятся каскадом вместе с оригиналом.
    const where = `subscription_id = ? AND dup_of_match_id IS NULL AND created_at < ?
            AND ${consumed}
            AND NOT EXISTS (SELECT 1 FROM member_matches mm
                             WHERE mm.match_id = matches.id AND mm.is_read = 0)`;

    removed += db.transaction(() => {
      const top = db.prepare(`SELECT MAX(id) AS id FROM matches WHERE ${where}`).get(...params) as {
        id: number | null;
      };
      const result = db.prepare(`DELETE FROM matches WHERE ${where}`).run(...params);

      // По этой отметке вернувшийся потребитель узнаёт, что часть постов потеряна.
      if (result.changes > 0 && top.id !== null) {
        db.prepare(
          'UPDATE subscriptions SET purged_through_id = MAX(purged_through_id, ?) WHERE id = ?',
        ).run(top.id, subscription.id);
      }
      return result.changes;
    })();
  }

  if (removed > 0) {
    console.log(`[retention] удалено ${removed} старых совпадений`);
    db.exec('VACUUM');
  }
  return removed;
}
