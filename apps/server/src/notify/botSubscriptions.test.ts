import { describe, expect, it } from 'vitest';
import type { SubscriptionStatus } from '../subscriptions/state.js';
import { MAX_LISTED, parseAction, renderSubscriptions, setData } from './botSubscriptions.js';

function status(overrides: Partial<SubscriptionStatus> & { id: number }): SubscriptionStatus {
  return {
    name: `Subscription ${overrides.id}`,
    active: true,
    own: true,
    ownerName: null,
    pausedByOwner: false,
    ...overrides,
  };
}

const labels = (rows: { text: string }[][]): string[] => rows.flat().map((button) => button.text);

describe('parsing button presses', () => {
  it('recognizes turn on, turn off and refresh', () => {
    expect(parseAction('sub:set:12:0')).toEqual({ type: 'set', subscriptionId: 12, active: false });
    expect(parseAction('sub:set:12:1')).toEqual({ type: 'set', subscriptionId: 12, active: true });
    expect(parseAction('sub:refresh')).toEqual({ type: 'refresh' });
  });

  it('rejects any other data', () => {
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

  it('keeps button data within the Telegram limit and parses it back', () => {
    const data = setData(999_999_999, false);
    expect(Buffer.byteLength(data)).toBeLessThanOrEqual(64);
    expect(parseAction(data)).toEqual({ type: 'set', subscriptionId: 999_999_999, active: false });
  });
});

describe('subscription list', () => {
  it('without subscriptions invites to create one and leaves only “Refresh”', () => {
    const view = renderSubscriptions([], 'en');

    expect(view.text).toContain('No subscriptions yet');
    expect(labels(view.rows)).toEqual(['🔄 Refresh']);
  });

  it('spells out the status, and the button names the action', () => {
    const view = renderSubscriptions(
      [
        status({ id: 1, name: 'Consoles', active: true }),
        status({ id: 2, name: 'Laptops', active: false }),
      ],
      'en',
    );

    expect(view.text).toContain('🟢 Consoles — Active');
    expect(view.text).toContain('⚪️ Laptops — Inactive');
    expect(labels(view.rows)).toEqual([
      '⏸ Turn off “Consoles”',
      '▶️ Turn on “Laptops”',
      '🔄 Refresh',
    ]);
  });

  it('is written in Russian on request, with the same button data', () => {
    const statuses = [
      status({ id: 1, name: 'Consoles', active: true }),
      status({ id: 2, name: 'Laptops', own: false, ownerName: null, active: false }),
    ];
    const view = renderSubscriptions(statuses, 'ru');

    expect(view.text).toContain('Ваши подписки');
    expect(view.text).toContain('🟢 Consoles — Активна');
    expect(view.text).toContain('⚪️ Laptops (другой участник) — Не активна');
    expect(labels(view.rows)).toEqual([
      '⏸ Выключить «Consoles»',
      '▶️ Включить «Laptops»',
      '🔄 Обновить',
    ]);
    expect(view.rows.flat().map((button) => button.data)).toEqual(
      renderSubscriptions(statuses, 'en')
        .rows.flat()
        .map((button) => button.data),
    );
  });

  it('asks for the target state in the button data rather than a toggle', () => {
    const view = renderSubscriptions(
      [status({ id: 1, active: true }), status({ id: 2, active: false })],
      'en',
    );

    const data = view.rows.flat().map((button) => button.data);
    expect(data).toEqual(['sub:set:1:0', 'sub:set:2:1', 'sub:refresh']);
  });

  it('separates shared subscriptions, names their owner and says turning off is personal', () => {
    const view = renderSubscriptions(
      [
        status({ id: 1, name: 'Mine' }),
        status({ id: 2, name: 'Theirs', own: false, ownerName: 'Alex' }),
      ],
      'en',
    );

    expect(view.text).toContain('Your subscriptions');
    expect(view.text).toContain('Shared with you');
    expect(view.text).toContain('🟢 Theirs (Alex) — Active');
    expect(view.text).toContain('Turning off a shared subscription only affects you.');
  });

  it('has no shared section or note without shared subscriptions', () => {
    const view = renderSubscriptions([status({ id: 1 })], 'en');

    expect(view.text).not.toContain('Shared with you');
    expect(view.text).not.toContain('only affects you');
  });

  it('gives a subscription paused by its owner a reason and no button', () => {
    const view = renderSubscriptions(
      [
        status({
          id: 2,
          name: 'Theirs',
          own: false,
          ownerName: 'Alex',
          active: false,
          pausedByOwner: true,
        }),
      ],
      'en',
    );

    expect(view.text).toContain('⚪️ Theirs (Alex) — Inactive, paused by the owner');
    expect(labels(view.rows)).toEqual(['🔄 Refresh']);
  });

  it('says so when there are shared subscriptions but none of your own', () => {
    const view = renderSubscriptions([status({ id: 2, own: false, ownerName: 'Alex' })], 'en');
    expect(view.text).toContain('None of your own yet.');
  });

  it('copes with an owner that has no name', () => {
    const view = renderSubscriptions(
      [status({ id: 2, name: 'Theirs', own: false, ownerName: null })],
      'en',
    );
    expect(view.text).toContain('Theirs (another member)');
  });

  it('cuts a long name in the button only, keeping it whole in the text', () => {
    const name = 'A very long subscription name about game consoles';
    const view = renderSubscriptions([status({ id: 1, name })], 'en');

    expect(view.text).toContain(name);
    const button = view.rows[0]?.[0]?.text ?? '';
    expect(button).toContain('…');
    expect(button.length).toBeLessThan(name.length);
  });

  it('shows only some of very many subscriptions and says so', () => {
    const many = Array.from({ length: MAX_LISTED + 5 }, (_, index) => status({ id: index + 1 }));
    const view = renderSubscriptions(many, 'en');

    expect(view.text).toContain(`Showing the first ${MAX_LISTED} of ${MAX_LISTED + 5}`);
    // One button per listed subscription plus “Refresh”: within the keyboard limit.
    expect(view.rows.flat()).toHaveLength(MAX_LISTED + 1);
    expect(view.text.length).toBeLessThan(4096);
  });

  it('does not cut an emoji in a name in half', () => {
    const name = '🎮'.repeat(40);
    const view = renderSubscriptions([status({ id: 1, name })], 'en');

    const button = view.rows[0]?.[0]?.text ?? '';
    expect(() => encodeURIComponent(button)).not.toThrow();
  });
});
