import type { BulkKeywordsResult, BulkSkipReason, KeywordKind } from '../../../../shared/api.js';
import { getDb, type DB } from './index.js';
import { nowSec, type KeywordRow } from './types.js';
import { normalizeTerm } from '../matching/normalize.js';

/**
 * Keywords of subscriptions. Duplicates are compared as the matcher reads them
 * (“Vue.js” and “vue js” are one keyword), within the same kind and source.
 */

export type BulkKind = KeywordKind;

export const MAX_TERM_LENGTH = 100;
const BULK_KINDS: BulkKind[] = ['require', 'include', 'exclude'];

export function listKeywords(subscriptionId: number, db: DB = getDb()): KeywordRow[] {
  return db
    .prepare('SELECT * FROM keywords WHERE subscription_id = ? ORDER BY created_at')
    .all(subscriptionId) as KeywordRow[];
}

export function getKeyword(id: number, db: DB = getDb()): KeywordRow | undefined {
  return db.prepare('SELECT * FROM keywords WHERE id = ?').get(id) as KeywordRow | undefined;
}

export function hasKeyword(
  subscriptionId: number,
  sourceId: number | null,
  kind: BulkKind,
  term: string,
  db: DB = getDb(),
): boolean {
  const norm = normalizeTerm(term);
  return listKeywords(subscriptionId, db).some(
    (row) => row.source_id === sourceId && row.kind === kind && normalizeTerm(row.term) === norm,
  );
}

export function addKeyword(
  subscriptionId: number,
  sourceId: number | null,
  kind: BulkKind,
  term: string,
  db: DB = getDb(),
): KeywordRow {
  const info = db
    .prepare(
      `INSERT INTO keywords (subscription_id, source_id, term, kind, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(subscriptionId, sourceId, term, kind, nowSec());
  return getKeyword(Number(info.lastInsertRowid), db) as KeywordRow;
}

/**
 * Adds shared keywords of a subscription in one transaction. A bad keyword does
 * not fail the batch: it is listed in `skipped` with a reason.
 */
export function addKeywordsBulk(
  subscriptionId: number,
  lists: Record<BulkKind, string[]>,
  db: DB = getDb(),
): BulkKeywordsResult {
  const known = new Set(
    listKeywords(subscriptionId, db)
      .filter((row) => row.source_id === null)
      .map((row) => `${row.kind}\u0000${normalizeTerm(row.term)}`),
  );
  const added: KeywordRow[] = [];
  const skipped: BulkKeywordsResult['skipped'] = [];

  db.transaction(() => {
    for (const kind of BULK_KINDS) {
      for (const raw of lists[kind]) {
        const term = raw.trim();
        if (!term) continue;

        const norm = normalizeTerm(term);
        const key = `${kind}\u0000${norm}`;
        let reason: BulkSkipReason | null = null;
        if (term.length > MAX_TERM_LENGTH) reason = 'too_long';
        else if (!norm) reason = 'only_punctuation';
        else if (known.has(key)) reason = 'duplicate';

        if (reason) {
          skipped.push({ kind, term, reason });
          continue;
        }

        known.add(key);
        added.push(addKeyword(subscriptionId, null, kind, term, db));
      }
    }
  })();

  return { added, skipped };
}

export function deleteKeyword(id: number, db: DB = getDb()): void {
  db.prepare('DELETE FROM keywords WHERE id = ?').run(id);
}
