import { getDb } from '../db/index.js';
import { listAllSubscriptions } from '../db/repo.js';
import { nowSec } from '../db/types.js';

/**
 * Чистка архива. Десяток новостных каналов за пару месяцев раздувает базу,
 * поэтому прочитанные совпадения старше срока хранения удаляются.
 * Непрочитанное не трогаем никогда — это то, что пользователь ещё не видел.
 * Это касается и участников подписки: пока кто-то из них не прочитал
 * совпадение, оно остаётся, даже если владелец давно его закрыл.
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

  for (const group of listAllSubscriptions()) {
    if (group.retention_days <= 0) continue;
    const cutoff = nowSec() - group.retention_days * 24 * 3600;
    // Дубли удалятся каскадом вместе с оригиналом.
    const result = db
      .prepare(
        `DELETE FROM matches
          WHERE subscription_id = ? AND is_read = 1 AND dup_of_match_id IS NULL AND created_at < ?
            AND NOT EXISTS (SELECT 1 FROM member_matches mm
                             WHERE mm.match_id = matches.id AND mm.is_read = 0)`,
      )
      .run(group.id, cutoff);
    removed += result.changes;
  }

  if (removed > 0) {
    console.log(`[retention] удалено ${removed} старых совпадений`);
    db.exec('VACUUM');
  }
  return removed;
}
