import { describe, expect, it } from 'vitest';
import { snapToWords } from './selection';

describe('snapToWords', () => {
  const text = 'Selling a PlayStation 5, boxed.';
  const at = (fragment: string) => [
    text.indexOf(fragment),
    text.indexOf(fragment) + fragment.length,
  ];

  it('stretches a fragment to whole words', () => {
    const [start, end] = at('ayStat') as [number, number];
    expect(snapToWords(text, start, end)).toBe('PlayStation');
  });

  it('drops the punctuation and spaces around the selection', () => {
    const [start, end] = at(' 5, ') as [number, number];
    expect(snapToWords(text, start, end)).toBe('5');
  });

  it('accepts a selection made right to left', () => {
    const [start, end] = at('boxed') as [number, number];
    expect(snapToWords(text, end, start)).toBe('boxed');
  });

  it('returns nothing when there is no word', () => {
    expect(snapToWords(' — ', 0, 3)).toBe('');
  });
});
