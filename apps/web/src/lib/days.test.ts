import { describe, expect, it } from 'vitest';
import { dateRange } from './days';

describe('the date filter', () => {
  it('covers whole days of the reader’s own time zone', () => {
    expect(dateRange('2026-03-10', '2026-03-10')).toEqual({
      from: new Date(2026, 2, 10, 0, 0, 0).getTime() / 1000,
      to: new Date(2026, 2, 10, 23, 59, 59).getTime() / 1000,
    });
  });

  it('leaves an empty bound open', () => {
    expect(dateRange('', '')).toEqual({ from: undefined, to: undefined });
  });
});
