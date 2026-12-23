import type { Locale } from '../i18n/locale.js';
import type { SubscriptionStatus } from '../subscriptions/state.js';

/**
 * The subscription list in the bot: its text and buttons.
 *
 * Rendering and parsing of button presses only, without Telegram or the database,
 * so it can be tested without a bot. The status is always spelled out and a button
 * names its action (“Turn off”, not “Active”): otherwise it is unclear what
 * pressing it will do.
 */

/**
 * Labels of the persistent button below the chat. The bot recognizes a press by the
 * exact text, and must accept every language: a chat keeps the label it was sent.
 */
export const SUBSCRIPTIONS_BUTTON: Record<Locale, string> = {
  en: '📋 Subscriptions',
  ru: '📋 Подписки',
};

const en = {
  refresh: '🔄 Refresh',
  empty: 'No subscriptions yet. Create your first one in the app.',
  title: 'Your subscriptions',
  noneOwn: 'None of your own yet.',
  sharedTitle: 'Shared with you',
  sharedNote: 'Turning off a shared subscription only affects you.',
  truncated: (shown: number, total: number) =>
    `Showing the first ${shown} of ${total}. See the rest in the app.`,
  anotherMember: 'another member',
  active: 'Active',
  inactive: 'Inactive',
  pausedByOwner: 'paused by the owner',
  turnOff: (name: string) => `⏸ Turn off “${name}”`,
  turnOn: (name: string) => `▶️ Turn on “${name}”`,
};

const ru: typeof en = {
  refresh: '🔄 Обновить',
  empty: 'Подписок пока нет. Создайте первую в приложении.',
  title: 'Ваши подписки',
  noneOwn: 'Своих пока нет.',
  sharedTitle: 'Общие со мной',
  sharedNote: 'Выключение общей подписки действует только для вас.',
  truncated: (shown, total) => `Показаны первые ${shown} из ${total}. Остальные — в приложении.`,
  anotherMember: 'другой участник',
  active: 'Активна',
  inactive: 'Не активна',
  pausedByOwner: 'приостановил владелец',
  turnOff: (name) => `⏸ Выключить «${name}»`,
  turnOn: (name) => `▶️ Включить «${name}»`,
};

const listText = { en, ru };

/** A message lists no more than this: an inline keyboard has a hard limit on buttons. */
export const MAX_LISTED = 30;

/** Long names are cut so that Telegram does not truncate the whole button label. */
const BUTTON_NAME_LIMIT = 24;

const ACTIVE = '🟢';
const INACTIVE = '⚪️';

interface BotButton {
  text: string;
  /** Sent back on a press. Telegram limits it to 64 bytes; it never depends on the language. */
  data: string;
}

export interface SubscriptionsView {
  text: string;
  rows: BotButton[][];
}

export type SubscriptionsAction =
  { type: 'refresh' } | { type: 'set'; subscriptionId: number; active: boolean };

const REFRESH_DATA = 'sub:refresh';

export function setData(subscriptionId: number, active: boolean): string {
  return `sub:set:${subscriptionId}:${active ? 1 : 0}`;
}

/**
 * Parses the data of a press. Anything unexpected gives `null`: the data comes
 * from the client and cannot be trusted.
 */
export function parseAction(data: string): SubscriptionsAction | null {
  if (data === REFRESH_DATA) return { type: 'refresh' };

  const match = /^sub:set:(\d{1,9}):([01])$/.exec(data);
  if (!match) return null;
  return { type: 'set', subscriptionId: Number(match[1]), active: match[2] === '1' };
}

export function renderSubscriptions(
  statuses: SubscriptionStatus[],
  locale: Locale,
): SubscriptionsView {
  const t = listText[locale];
  const refresh: BotButton[] = [{ text: t.refresh, data: REFRESH_DATA }];

  if (statuses.length === 0) return { text: t.empty, rows: [refresh] };

  const shown = statuses.slice(0, MAX_LISTED);
  const own = shown.filter((status) => status.own);
  const shared = shown.filter((status) => !status.own);
  const toLine = (status: SubscriptionStatus): string => line(status, locale);

  const lines: string[] = [t.title, ''];
  if (own.length > 0) lines.push(...own.map(toLine));
  else lines.push(t.noneOwn);

  if (shared.length > 0) {
    lines.push('', t.sharedTitle, '', ...shared.map(toLine));
    lines.push('', t.sharedNote);
  }

  if (statuses.length > shown.length) {
    lines.push('', t.truncated(shown.length, statuses.length));
  }

  const rows = shown.flatMap((status) => {
    const button = actionButton(status, locale);
    return button ? [[button]] : [];
  });
  rows.push(refresh);

  return { text: lines.join('\n'), rows };
}

function line(status: SubscriptionStatus, locale: Locale): string {
  const t = listText[locale];
  const marker = status.active ? ACTIVE : INACTIVE;
  const owner = status.own ? '' : ` (${status.ownerName ?? t.anotherMember})`;
  const state = status.active ? t.active : t.inactive;
  const reason = status.pausedByOwner ? `, ${t.pausedByOwner}` : '';
  return `${marker} ${status.name}${owner} — ${state}${reason}`;
}

/** No button for a subscription its owner paused: a member cannot do anything about it. */
function actionButton(status: SubscriptionStatus, locale: Locale): BotButton | null {
  if (status.pausedByOwner) return null;

  const t = listText[locale];
  const name = shorten(status.name);
  return status.active
    ? { text: t.turnOff(name), data: setData(status.id, false) }
    : { text: t.turnOn(name), data: setData(status.id, true) };
}

function shorten(name: string): string {
  // By code points, so an emoji is not cut in half.
  const chars = [...name];
  return chars.length > BUTTON_NAME_LIMIT
    ? `${chars.slice(0, BUTTON_NAME_LIMIT - 1).join('')}…`
    : name;
}
