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
  ])('разбирает %s', (input, expected) => {
    expect(parseSourceInput(input).username).toBe(expected);
  });

  it.each([
    ['https://t.me/joinchat/AAAAAE', 'приглашение'],
    ['https://t.me/+abcdef', 'приглашение по плюсу'],
    ['https://t.me/c/123456/1', 'приватный канал'],
    ['https://example.com/durov', 'чужой домен'],
    ['@a', 'слишком короткое имя'],
    ['', 'пустая строка'],
  ])('отвергает %s (%s)', (input) => {
    expect(() => parseSourceInput(input)).toThrow(UnsupportedSourceError);
  });
});

describe('messageLink', () => {
  it('собирает ссылку на сообщение', () => {
    expect(messageLink('durov', 42)).toBe('https://t.me/durov/42');
  });

  it('включает id темы для групп с форумом', () => {
    expect(messageLink('baraholka', 42, 7)).toBe('https://t.me/baraholka/7/42');
  });
});
