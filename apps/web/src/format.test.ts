import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { highlight, timeAgo } from './format';
import { setLocale } from './i18n/locale';

describe('timeAgo', () => {
  const now = Date.UTC(2026, 0, 15, 12) / 1000;

  beforeEach(() => {
    vi.useFakeTimers({ now: now * 1000 });
  });
  afterEach(() => {
    vi.useRealTimers();
    setLocale('en');
  });

  it('counts in minutes, hours and days', () => {
    expect(timeAgo(now - 30)).toBe('just now');
    expect(timeAgo(now - 5 * 60)).toBe('5 min ago');
    expect(timeAgo(now - 3 * 3600)).toBe('3 h ago');
    expect(timeAgo(now - 2 * 86400)).toBe('2 d ago');
  });

  it('follows the interface language', () => {
    setLocale('ru');
    expect(timeAgo(now - 5 * 60)).toBe('5 мин назад');
  });
});

describe('highlight', () => {
  it('marks the matched terms whatever their case', () => {
    expect(highlight('Sell PS5 now', ['ps5'])).toEqual([
      { text: 'Sell ', hit: false },
      { text: 'PS5', hit: true },
      { text: ' now', hit: false },
    ]);
  });

  it('treats a term as text, not as a pattern', () => {
    expect(highlight('C++ developer', ['c++']).filter((part) => part.hit)).toEqual([
      { text: 'C++', hit: true },
    ]);
  });
});

// The marks follow the matcher, or a post looks matched for no visible reason.
describe('highlight, by the rules of the matcher', () => {
  const hits = (text: string, term: string) =>
    highlight(text, [term])
      .filter((part) => part.hit)
      .map((part) => part.text);

  it('marks whole words only', () => {
    expect(hits('A discount on a disc', 'disc')).toEqual(['disc']);
  });

  it('accepts any punctuation between the words of a phrase', () => {
    expect(hits('Selling a PlayStation-5 today', 'playstation 5')).toEqual(['PlayStation-5']);
  });

  it('does not tell ё from е', () => {
    expect(hits('Новая ёлка', 'елка')).toEqual(['ёлка']);
    expect(hits('Новая елка', 'ёлка')).toEqual(['елка']);
  });
});

describe('highlight of names with + and #', () => {
  const hits = (text: string, term: string) =>
    highlight(text, [term])
      .filter((part) => part.hit)
      .map((part) => part.text);

  it('tells C, C++ and C# apart, as the matcher does', () => {
    expect(hits('C, C++ and C#', 'c')).toEqual(['C']);
    expect(hits('C, C++ and C#', 'c#')).toEqual(['C#']);
    expect(hits('500+ users', '500')).toEqual(['500']);
    expect(hits('salary+bonus', 'salary')).toEqual(['salary']);
  });
});

describe('highlight of versioned names', () => {
  const hits = (text: string, term: string) =>
    highlight(text, [term])
      .filter((part) => part.hit)
      .map((part) => part.text);

  it('marks the name before a version number', () => {
    expect(hits('C++17 and C#10', 'c++')).toEqual(['C++']);
    expect(hits('C++17 and C#10', 'c#')).toEqual(['C#']);
    expect(hits('C++17', 'c')).toEqual([]);
    expect(hits('salary+100', 'salary')).toEqual(['salary']);
  });
});
