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
  it('приводит регистр, ё и пунктуацию к общему виду', () => {
    expect(normalize('Плейстейшён-5, СРОЧНО!!!').text).toBe('плейстейшен 5 срочно');
  });

  it('режет эмодзи как разделители, а не как символы слова', () => {
    expect(normalize('продам🔥PS5').tokens).toEqual(new Set(['продам', 'ps5']));
  });
});

describe('границы слов', () => {
  it('однословный термин не срабатывает на части слова', () => {
    const text = normalize('продам сковородку');
    expect(hasTerm(text, normalizeTerm('овор'))).toBe(false);
  });

  it('фраза ищется целиком и по границам', () => {
    const text = normalize('Продам Steam Deck OLED, 512 гб');
    expect(hasTerm(text, normalizeTerm('steam deck'))).toBe(true);
    expect(hasTerm(text, normalizeTerm('deck steam'))).toBe(false);
  });
});

describe('сценарий объявлений', () => {
  const ads = rules({
    includes: ['PlayStation', 'PS5', 'Xbox', 'Steam Deck', 'плейстейшен'],
    excludes: ['куплю', 'ищу', 'обмен'],
  });

  it('пропускает объявление о продаже', () => {
    const result = match('Продам приставку PS5 Slim, комплект полный', ads);
    expect(result.matched).toBe(true);
    expect(result.terms).toEqual(['PS5']);
  });

  it('ловит русское написание', () => {
    expect(match('отдам плейстейшён 4 недорого', ads).matched).toBe(true);
  });

  it('отсекает запрос на покупку стоп-словом', () => {
    expect(match('Куплю Xbox Series X в любом состоянии', ads).matched).toBe(false);
  });

  it('игнорирует посторонние сообщения', () => {
    expect(match('Продам велосипед', ads).matched).toBe(false);
  });
});

describe('сценарий новостей', () => {
  const news = rules({
    requires: ['apple'],
    includes: ['чип', 'процессор'],
  });

  it('требует одновременно обязательное слово и одно из include', () => {
    expect(match('Apple представила новый чип M5', news).matched).toBe(true);
  });

  it('не пропускает пост без обязательного слова', () => {
    expect(match('Qualcomm представила новый процессор', news).matched).toBe(false);
  });

  it('не пропускает пост без единого include', () => {
    expect(match('Apple открыла магазин в Индии', news).matched).toBe(false);
  });

  it('возвращает и обязательные, и сработавшие include-термины', () => {
    expect(match('Apple: новый чип и новый процессор', news).terms).toEqual([
      'apple',
      'чип',
      'процессор',
    ]);
  });
});

describe('источник без ключевых слов', () => {
  it('пропускает всё, когда includes пуст', () => {
    expect(match('любой пост канала', rules({})).matched).toBe(true);
  });

  it('но стоп-слова продолжают работать как фильтр шума', () => {
    expect(match('#реклама партнёрский пост', rules({ excludes: ['реклама'] })).matched).toBe(
      false,
    );
  });

  it('не создаёт совпадений на пустом тексте', () => {
    expect(match('   ', rules({})).matched).toBe(false);
  });
});

describe('textHash', () => {
  it('одинаков для одного поста с разным оформлением', () => {
    expect(textHash('Срочная новость: ЦБ поднял ставку!')).toBe(
      textHash('срочная  новость — ЦБ поднял ставку'),
    );
  });

  it('игнорирует расхождения за пределами первых 400 символов', () => {
    const body = 'а'.repeat(400);
    expect(textHash(`${body} подпись канала А`)).toBe(textHash(`${body} подпись канала Б`));
  });

  it('различает разные посты', () => {
    expect(textHash('ставка поднята')).not.toBe(textHash('ставка снижена'));
  });
});
