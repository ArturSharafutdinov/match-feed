import { describe, expect, it } from 'vitest';
import type { SubscriptionStatus } from '../subscriptions/state.js';
import { MAX_LISTED, parseAction, renderSubscriptions, setData } from './botSubscriptions.js';

function status(overrides: Partial<SubscriptionStatus> & { id: number }): SubscriptionStatus {
  return {
    name: `Подписка ${overrides.id}`,
    active: true,
    own: true,
    ownerName: null,
    pausedByOwner: false,
    ...overrides,
  };
}

const labels = (rows: { text: string }[][]): string[] => rows.flat().map((button) => button.text);

describe('разбор нажатий', () => {
  it('узнаёт включение, выключение и обновление', () => {
    expect(parseAction('sub:set:12:0')).toEqual({ type: 'set', subscriptionId: 12, active: false });
    expect(parseAction('sub:set:12:1')).toEqual({ type: 'set', subscriptionId: 12, active: true });
    expect(parseAction('sub:refresh')).toEqual({ type: 'refresh' });
  });

  it('любые другие данные отбрасывает', () => {
    for (const data of [
      '',
      'sub:set',
      'sub:set:abc:1',
      'sub:set:1:2',
      'sub:set:-1:0',
      'sub:set:1:0:x',
      'sub:set:1234567890:0',
      'x:set:1:0',
      ' sub:refresh',
    ]) {
      expect(parseAction(data), data).toBeNull();
    }
  });

  it('данные кнопки укладываются в лимит Telegram и разбираются обратно', () => {
    const data = setData(999_999_999, false);
    expect(Buffer.byteLength(data)).toBeLessThanOrEqual(64);
    expect(parseAction(data)).toEqual({ type: 'set', subscriptionId: 999_999_999, active: false });
  });
});

describe('список подписок', () => {
  it('без подписок зовёт создать первую и оставляет только «Обновить»', () => {
    const view = renderSubscriptions([]);

    expect(view.text).toContain('Подписок пока нет');
    expect(labels(view.rows)).toEqual(['🔄 Обновить']);
  });

  it('статус написан словами, а кнопка называет действие', () => {
    const view = renderSubscriptions([
      status({ id: 1, name: 'Приставки', active: true }),
      status({ id: 2, name: 'Ноутбуки', active: false }),
    ]);

    expect(view.text).toContain('🟢 Приставки — Активна');
    expect(view.text).toContain('⚪️ Ноутбуки — Не активна');
    expect(labels(view.rows)).toEqual([
      '⏸ Выключить «Приставки»',
      '▶️ Включить «Ноутбуки»',
      '🔄 Обновить',
    ]);
  });

  it('кнопка просит целевое состояние, а не «переключить»', () => {
    const view = renderSubscriptions([
      status({ id: 1, active: true }),
      status({ id: 2, active: false }),
    ]);

    const data = view.rows.flat().map((button) => button.data);
    expect(data).toEqual(['sub:set:1:0', 'sub:set:2:1', 'sub:refresh']);
  });

  it('общие подписки отделены, у них виден владелец и пояснение про «только для вас»', () => {
    const view = renderSubscriptions([
      status({ id: 1, name: 'Моя' }),
      status({ id: 2, name: 'Чужая', own: false, ownerName: 'Артур' }),
    ]);

    expect(view.text).toContain('Ваши подписки');
    expect(view.text).toContain('Общие со мной');
    expect(view.text).toContain('🟢 Чужая (Артур) — Активна');
    expect(view.text).toContain('Выключение общей подписки действует только для вас.');
  });

  it('без общих подписок раздела и пояснения нет', () => {
    const view = renderSubscriptions([status({ id: 1 })]);

    expect(view.text).not.toContain('Общие со мной');
    expect(view.text).not.toContain('только для вас');
  });

  it('подписка, которую остановил владелец, без кнопки и с причиной', () => {
    const view = renderSubscriptions([
      status({
        id: 2,
        name: 'Чужая',
        own: false,
        ownerName: 'Артур',
        active: false,
        pausedByOwner: true,
      }),
    ]);

    expect(view.text).toContain('⚪️ Чужая (Артур) — Не активна, приостановил владелец');
    expect(labels(view.rows)).toEqual(['🔄 Обновить']);
  });

  it('если своих подписок нет, а общие есть, это сказано прямо', () => {
    const view = renderSubscriptions([status({ id: 2, own: false, ownerName: 'Артур' })]);
    expect(view.text).toContain('Своих пока нет.');
  });

  it('участник без имени владельца не ломает вывод', () => {
    const view = renderSubscriptions([
      status({ id: 2, name: 'Чужая', own: false, ownerName: null }),
    ]);
    expect(view.text).toContain('Чужая (другой участник)');
  });

  it('длинное название режется только в кнопке, а в тексте остаётся целиком', () => {
    const name = 'Очень длинное название подписки про игровые приставки';
    const view = renderSubscriptions([status({ id: 1, name })]);

    expect(view.text).toContain(name);
    const button = view.rows[0]?.[0]?.text ?? '';
    expect(button).toContain('…');
    expect(button.length).toBeLessThan(name.length);
  });

  it('при очень большом числе подписок показывает часть и говорит об этом', () => {
    const many = Array.from({ length: MAX_LISTED + 5 }, (_, index) => status({ id: index + 1 }));
    const view = renderSubscriptions(many);

    expect(view.text).toContain(`Показаны первые ${MAX_LISTED} из ${MAX_LISTED + 5}`);
    // Кнопка на каждую показанную подписку и «Обновить»: предел клавиатуры не превышен.
    expect(view.rows.flat()).toHaveLength(MAX_LISTED + 1);
    expect(view.text.length).toBeLessThan(4096);
  });

  it('эмодзи в названии не рвётся посередине', () => {
    const name = '🎮'.repeat(40);
    const view = renderSubscriptions([status({ id: 1, name })]);

    const button = view.rows[0]?.[0]?.text ?? '';
    expect(() => encodeURIComponent(button)).not.toThrow();
  });
});
