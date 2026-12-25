import { describe, expect, it } from 'vitest';
import { findConflicts, reportTerms, splitTerms } from './termList';

describe('splitTerms', () => {
  it('splits on newlines, commas and semicolons and drops empty pieces', () => {
    expect(splitTerms('react, vue;\n\n node js ')).toEqual(['react', 'vue', 'node js']);
  });
});

describe('reportTerms', () => {
  it('treats case, punctuation and ё as the server does', () => {
    const report = reportTerms(['vue js', 'Ёлка', 'елка'], ['Vue.js']);
    expect(report.duplicates).toEqual(['vue js', 'елка']);
    expect(report.fresh).toEqual(['Ёлка']);
  });

  it('rejects terms the server would not accept', () => {
    const long = 'a'.repeat(101);
    expect(reportTerms([long, '!!!'], []).invalid).toEqual([
      { term: long, reason: 'too_long' },
      { term: '!!!', reason: 'only_punctuation' },
    ]);
  });
});

describe('findConflicts', () => {
  const none = { include: [], require: [], exclude: [] };

  it('reports a new word that is also a stop word', () => {
    const fresh = { ...none, include: ['Remote'] };
    expect(findConflicts(fresh, { ...none, exclude: ['remote'] })).toEqual(['Remote']);
  });

  it('ignores conflicts that no new word is part of', () => {
    const saved = { include: ['react'], require: [], exclude: ['react'] };
    expect(findConflicts(none, saved)).toEqual([]);
  });
});

describe('names with + and #', () => {
  it('are different words, as for the server', () => {
    expect(reportTerms(['C', 'C++', 'C#'], []).fresh).toEqual(['C', 'C++', 'C#']);
    expect(
      findConflicts(
        { require: [], include: ['C#'], exclude: ['C++'] },
        {
          require: [],
          include: [],
          exclude: [],
        },
      ),
    ).toEqual([]);
  });
});
