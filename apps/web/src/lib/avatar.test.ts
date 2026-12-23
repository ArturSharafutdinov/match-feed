import { describe, expect, it } from 'vitest';
import { monogram, toneFor } from './avatar';

describe('monogram', () => {
  it('takes the initials of the first two meaningful words', () => {
    expect(monogram('Flea Market')).toBe('FM');
    expect(monogram('Барахолка на Юге')).toBe('БЮ');
  });

  it('takes two letters of a single word, preferring its capitals', () => {
    expect(monogram('MacBook')).toBe('MB');
    expect(monogram('consoles')).toBe('CO');
  });

  it('falls back to a question mark when there is nothing to show', () => {
    expect(monogram('— !')).toBe('?');
  });
});

describe('toneFor', () => {
  it('gives the same name the same tone', () => {
    expect(toneFor('Console Deals')).toBe(toneFor('Console Deals'));
  });
});
