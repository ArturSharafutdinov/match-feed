import { describe, expect, it } from 'vitest';
import { pluralEn, pluralRu } from './plural';

describe('pluralRu', () => {
  const sources = (count: number) => pluralRu(count, ['источник', 'источника', 'источников']);

  it('picks one of three forms by the last digits', () => {
    expect([1, 21, 101].map(sources)).toEqual(Array(3).fill('источник'));
    expect([2, 4, 22].map(sources)).toEqual(Array(3).fill('источника'));
    expect([0, 5, 11, 12, 14, 111].map(sources)).toEqual(Array(6).fill('источников'));
  });
});

describe('pluralEn', () => {
  it('uses the singular for one only', () => {
    expect([0, 1, 2].map((n) => pluralEn(n, 'match', 'matches'))).toEqual([
      'matches',
      'match',
      'matches',
    ]);
  });
});
