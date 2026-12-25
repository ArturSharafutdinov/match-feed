import { describe, expect, it } from 'vitest';
import { match } from './matcher.js';
import { normalize, normalizeTerm, hasTerm } from './normalize.js';
import { textHash } from './rules.js';

const rules = (partial: Partial<Parameters<typeof match>[1]>) => ({
  includes: [],
  requires: [],
  excludes: [],
  ...partial,
});

describe('normalize', () => {
  it('brings case, ё and punctuation to one form', () => {
    expect(normalize('Плейстейшён-5, СРОЧНО!!!').text).toBe('плейстейшен 5 срочно');
  });

  it('treats emoji as separators, not as parts of a word', () => {
    expect(normalize('продам🔥PS5').tokens).toEqual(new Set(['продам', 'ps5']));
  });
});

describe('word boundaries', () => {
  it('does not match a one-word term inside another word', () => {
    const text = normalize('продам сковородку');
    expect(hasTerm(text, normalizeTerm('овор'))).toBe(false);
  });

  it('looks for a phrase as a whole, on word boundaries', () => {
    const text = normalize('Продам Steam Deck OLED, 512 гб');
    expect(hasTerm(text, normalizeTerm('steam deck'))).toBe(true);
    expect(hasTerm(text, normalizeTerm('deck steam'))).toBe(false);
  });
});

describe('classified ads scenario', () => {
  const ads = rules({
    includes: ['PlayStation', 'PS5', 'Xbox', 'Steam Deck', 'плейстейшен'],
    excludes: ['куплю', 'ищу', 'обмен'],
  });

  it('passes an ad that offers something for sale', () => {
    const result = match('Продам приставку PS5 Slim, комплект полный', ads);
    expect(result.matched).toBe(true);
    expect(result.terms).toEqual(['PS5']);
  });

  it('catches the Russian spelling', () => {
    expect(match('отдам плейстейшён 4 недорого', ads).matched).toBe(true);
  });

  it('rejects a request to buy through a stop word', () => {
    expect(match('Куплю Xbox Series X в любом состоянии', ads).matched).toBe(false);
  });

  it('ignores unrelated messages', () => {
    expect(match('Продам велосипед', ads).matched).toBe(false);
  });
});

describe('news scenario', () => {
  const news = rules({
    requires: ['apple'],
    includes: ['чип', 'процессор'],
  });

  it('wants the required word and one of the include words together', () => {
    expect(match('Apple представила новый чип M5', news).matched).toBe(true);
  });

  it('rejects a post without the required word', () => {
    expect(match('Qualcomm представила новый процессор', news).matched).toBe(false);
  });

  it('rejects a post without any include word', () => {
    expect(match('Apple открыла магазин в Индии', news).matched).toBe(false);
  });

  it('returns both the required terms and the include terms that hit', () => {
    expect(match('Apple: новый чип и новый процессор', news).terms).toEqual([
      'apple',
      'чип',
      'процессор',
    ]);
  });
});

describe('source without keywords', () => {
  it('lets everything through when there are no include words', () => {
    expect(match('любой пост канала', rules({})).matched).toBe(true);
  });

  it('still applies stop words as a noise filter', () => {
    expect(match('#реклама партнёрский пост', rules({ excludes: ['реклама'] })).matched).toBe(
      false,
    );
  });

  it('makes no matches from empty text', () => {
    expect(match('   ', rules({})).matched).toBe(false);
  });
});

describe('textHash', () => {
  it('is the same for one post formatted differently', () => {
    expect(textHash('Срочная новость: ЦБ поднял ставку!')).toBe(
      textHash('срочная  новость — ЦБ поднял ставку'),
    );
  });

  it('ignores differences past the first 400 characters', () => {
    const body = 'а'.repeat(400);
    expect(textHash(`${body} подпись канала А`)).toBe(textHash(`${body} подпись канала Б`));
  });

  it('tells different posts apart', () => {
    expect(textHash('ставка поднята')).not.toBe(textHash('ставка снижена'));
  });
});

describe('names with + and #', () => {
  const found = (text: string, term: string) =>
    match(text, { includes: [term], requires: [], excludes: [] }).matched;

  it('tells C, C++ and C# apart', () => {
    expect(found('Senior C++ developer', 'c++')).toBe(true);
    expect(found('Senior C# developer', 'c++')).toBe(false);
    expect(found('Senior C# developer', 'c')).toBe(false);
    expect(found('C#/.NET, remote', 'c#')).toBe(true);
    expect(found('Plan C is ready', 'c++')).toBe(false);
  });

  it('keeps them as punctuation anywhere else', () => {
    expect(found('#remote position', 'remote')).toBe(true);
    expect(found('500+ users', '500')).toBe(true);
    expect(found('PS5+games for sale', 'ps5')).toBe(true);
    expect(found('salary+bonus', 'bonus')).toBe(true);
  });
});

describe('versioned names', () => {
  const found = (text: string, term: string) =>
    match(text, { includes: [term], requires: [], excludes: [] }).matched;

  it('are found by the name', () => {
    expect(found('Senior C++17 developer', 'c++')).toBe(true);
    expect(found('C++20/Qt', 'c++')).toBe(true);
    expect(found('C#10 and .NET', 'c#')).toBe(true);
    expect(found('C++17', 'c')).toBe(false);
    expect(found('salary+100', 'salary')).toBe(true);
    expect(found('task#5', 'task')).toBe(true);
  });
});
