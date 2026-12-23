import { describe, expect, it } from 'vitest';
import { parseSourceInput, messageLink, UnsupportedSourceError } from './link.js';

describe('parseSourceInput', () => {
  it.each([
    ['https://t.me/durov', 'durov'],
    ['http://t.me/durov/', 'durov'],
    ['t.me/durov', 'durov'],
    ['@durov', 'durov'],
    ['durov', 'durov'],
    ['https://t.me/s/durov', 'durov'],
    ['https://t.me/durov/123', 'durov'],
    ['https://telegram.me/durov', 'durov'],
  ])('parses %s', (input, expected) => {
    expect(parseSourceInput(input).username).toBe(expected);
  });

  it.each([
    ['https://t.me/joinchat/AAAAAE', 'invite link'],
    ['https://t.me/+abcdef', 'plus-style invite link'],
    ['https://t.me/c/123456/1', 'private channel'],
    ['https://example.com/durov', 'foreign domain'],
    ['@a', 'name too short'],
    ['', 'empty string'],
  ])('rejects %s (%s)', (input) => {
    expect(() => parseSourceInput(input)).toThrow(UnsupportedSourceError);
  });
});

describe('messageLink', () => {
  it('builds a link to a message', () => {
    expect(messageLink('durov', 42)).toBe('https://t.me/durov/42');
  });

  it('includes the topic id for groups with a forum', () => {
    expect(messageLink('baraholka', 42, 7)).toBe('https://t.me/baraholka/7/42');
  });
});
