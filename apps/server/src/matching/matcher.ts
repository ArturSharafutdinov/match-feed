import { normalize, normalizeTerm, hasTerm, type Normalized } from './normalize.js';

export interface Ruleset {
  /** One hit is enough. An empty list means “let everything through”. */
  includes: string[];
  /** All of them must be present. */
  requires: string[];
  /** Any hit cancels the match. */
  excludes: string[];
}

export interface MatchResult {
  matched: boolean;
  /** The terms that hit (include and require), for highlighting in the card. */
  terms: string[];
}

/** A pre-normalised set of rules: built once per source, not per message. */
export interface CompiledRuleset {
  includes: Array<{ raw: string; norm: string }>;
  requires: Array<{ raw: string; norm: string }>;
  excludes: Array<{ raw: string; norm: string }>;
}

export function compileRuleset(rules: Ruleset): CompiledRuleset {
  const compile = (terms: string[]) =>
    terms.map((raw) => ({ raw, norm: normalizeTerm(raw) })).filter((term) => term.norm.length > 0);

  return {
    includes: compile(rules.includes),
    requires: compile(rules.requires),
    excludes: compile(rules.excludes),
  };
}

/**
 * A message passes when all of these hold:
 *   1. no stop word hit;
 *   2. every required term is present;
 *   3. at least one include hit, or there are no includes at all.
 *
 * Point 3 gives the “take everything” mode: a channel without keywords lets every
 * post through, and require and exclude can still filter the noise.
 */
export function matchCompiled(text: string, rules: CompiledRuleset): MatchResult {
  const empty: MatchResult = { matched: false, terms: [] };
  if (!text.trim()) return empty;

  const haystack: Normalized = normalize(text);
  if (!haystack.text) return empty;

  for (const term of rules.excludes) {
    if (hasTerm(haystack, term.norm)) return empty;
  }

  const terms: string[] = [];

  for (const term of rules.requires) {
    if (!hasTerm(haystack, term.norm)) return empty;
    terms.push(term.raw);
  }

  if (rules.includes.length > 0) {
    const hits = rules.includes.filter((term) => hasTerm(haystack, term.norm));
    if (hits.length === 0) return empty;
    terms.push(...hits.map((term) => term.raw));
  }

  return { matched: true, terms: dedupe(terms) };
}

export function match(text: string, rules: Ruleset): MatchResult {
  return matchCompiled(text, compileRuleset(rules));
}

function dedupe(terms: string[]): string[] {
  return [...new Set(terms)];
}
