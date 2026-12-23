import { createHash } from 'node:crypto';
import type { BoundSource, KeywordRow } from '../db/types.js';
import { compileRuleset, type CompiledRuleset } from './matcher.js';
import { normalize } from './normalize.js';

/**
 * The set of rules for a source.
 *
 * `include` comes from the subscription’s shared keywords plus the source’s own,
 * or only its own when `use_own_keywords_only` is on. `require` and `exclude` are
 * always combined: they are restrictions, and overriding them per source would
 * behave in surprising ways.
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
 * A fingerprint of a text, used to merge cross-posts.
 *
 * Only the beginning of the message is used: news and classified posts differ in
 * their tails (signatures, links, ads) while being the same post.
 */
const HASH_PREFIX_CHARS = 400;

export function textHash(text: string): string {
  const normalized = normalize(text).text.slice(0, HASH_PREFIX_CHARS);
  return createHash('sha1').update(normalized).digest('hex');
}
