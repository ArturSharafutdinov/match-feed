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

describe('names with + and #', () => {
  it('keeps the signs that belong to the selected name', () => {
    expect(snapToWords('Senior C++ developer', 7, 10)).toBe('C++');
    expect(snapToWords('Senior C++ developer', 7, 8)).toBe('C++');
    expect(snapToWords('We need C# here', 8, 10)).toBe('C#');
    expect(snapToWords('C++17 only', 0, 3)).toBe('C++');
    expect(snapToWords('salary+bonus', 0, 6)).toBe('salary');
    expect(snapToWords('500+ users', 0, 4)).toBe('500');
  });
});
