import { createHash } from 'node:crypto';
import type { BoundSource, KeywordRow } from '../db/types.js';
import { compileRuleset, type CompiledRuleset } from './matcher.js';
import { normalize } from './normalize.js';

/**
 * Набор правил для источника.
 *
 * `include` берётся из общих слов группы поиска плюс собственных слов источника,
 * либо только из собственных, если включено `use_own_keywords_only`.
 * `require` и `exclude` всегда объединяются: это ограничители, и переопределение
 * их на уровне источника давало бы неочевидное поведение.
 */
export function buildRuleset(source: BoundSource, keywords: KeywordRow[]): CompiledRuleset {
  const shared = keywords.filter((k) => k.source_id === null);
  const own = keywords.filter((k) => k.source_id === source.source_id);

  const includeScope = source.use_own_keywords_only ? own : [...shared, ...own];
  const pick = (rows: KeywordRow[], kind: KeywordRow['kind']) =>
    rows.filter((row) => row.kind === kind).map((row) => row.term);

  return compileRuleset({
    includes: pick(includeScope, 'include'),
    requires: pick([...shared, ...own], 'require'),
    excludes: pick([...shared, ...own], 'exclude'),
  });
}

/**
 * Отпечаток текста для схлопывания кросс-постинга.
 *
 * Берём только начало сообщения: хвост новостных постов и объявлений различается
 * подписями, ссылками и рекламой, хотя сам пост тот же самый.
 */
const HASH_PREFIX_CHARS = 400;

export function textHash(text: string): string {
  const normalized = normalize(text).text.slice(0, HASH_PREFIX_CHARS);
  return createHash('sha1').update(normalized).digest('hex');
}
