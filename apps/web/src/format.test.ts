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
