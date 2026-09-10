import { normalize, normalizeTerm, hasTerm, type Normalized } from './normalize.js';

export interface Ruleset {
  /** Достаточно одного попадания. Пустой список означает «пропускать всё». */
  includes: string[];
  /** Должны присутствовать все — это логика «И». */
  requires: string[];
  /** Любое попадание отменяет совпадение. */
  excludes: string[];
}

export interface MatchResult {
  matched: boolean;
  /** Сработавшие термины (include + require) — для подсветки в карточке. */
  terms: string[];
}

/** Предварительно нормализованный набор правил: считаем один раз на источник, а не на сообщение. */
export interface CompiledRuleset {
  includes: Array<{ raw: string; norm: string }>;
  requires: Array<{ raw: string; norm: string }>;
  excludes: Array<{ raw: string; norm: string }>;
}

export function compileRuleset(rules: Ruleset): CompiledRuleset {
  const compile = (terms: string[]) =>
    terms
      .map((raw) => ({ raw, norm: normalizeTerm(raw) }))
      .filter((term) => term.norm.length > 0);

  return {
    includes: compile(rules.includes),
    requires: compile(rules.requires),
    excludes: compile(rules.excludes),
  };
}

/**
 * Сообщение проходит, когда выполнено всё сразу:
 *   1. не сработало ни одно стоп-слово;
 *   2. присутствуют все обязательные термины;
 *   3. сработал хотя бы один include — либо includes вообще не заданы.
 *
 * Пункт 3 и даёт режим «забирать из источника всё»: канал без ключевых слов
 * пропускает любые посты, а require/exclude при желании работают как фильтр шума.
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
