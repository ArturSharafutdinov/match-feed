import type { SubscriptionStatus } from '../subscriptions/state.js';

/**
 * Список подписок для бота: текст и кнопки.
 *
 * Здесь только отрисовка и разбор нажатий, без обращений к Telegram и к базе, —
 * так её можно проверить без бота. Статус всегда написан словами, а кнопка
 * называет действие: «Выключить», а не «Активна». Иначе непонятно, что случится
 * после нажатия.
 */

/** Подпись постоянной кнопки внизу чата. Бот узнаёт нажатие по точному совпадению текста. */
export const SUBSCRIPTIONS_BUTTON = '📋 Подписки';

/** Больше подписок в одном сообщении не показываем: у клавиатуры жёсткий предел кнопок. */
export const MAX_LISTED = 30;

/** Длинное название режется, чтобы кнопка не превращалась в многоточие целиком. */
const BUTTON_NAME_LIMIT = 24;

const ACTIVE = '🟢';
const INACTIVE = '⚪️';

interface BotButton {
  text: string;
  /** Данные, которые вернутся при нажатии. Лимит Telegram — 64 байта. */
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
 * Разбирает данные нажатия. Всё, что не похоже на ожидаемое, даёт `null`:
 * данные приходят от клиента и доверять им нельзя.
 */
export function parseAction(data: string): SubscriptionsAction | null {
  if (data === REFRESH_DATA) return { type: 'refresh' };

  const match = /^sub:set:(\d{1,9}):([01])$/.exec(data);
  if (!match) return null;
  return { type: 'set', subscriptionId: Number(match[1]), active: match[2] === '1' };
}

export function renderSubscriptions(statuses: SubscriptionStatus[]): SubscriptionsView {
  const refresh: BotButton[] = [{ text: '🔄 Обновить', data: REFRESH_DATA }];

  if (statuses.length === 0) {
    return {
      text: 'Подписок пока нет. Создайте первую в приложении.',
      rows: [refresh],
    };
  }

  const shown = statuses.slice(0, MAX_LISTED);
  const own = shown.filter((status) => status.own);
  const shared = shown.filter((status) => !status.own);

  const lines: string[] = ['Ваши подписки', ''];
  if (own.length > 0) lines.push(...own.map(line));
  else lines.push('Своих пока нет.');

  if (shared.length > 0) {
    lines.push('', 'Общие со мной', '', ...shared.map(line));
    lines.push('', 'Выключение общей подписки действует только для вас.');
  }

  if (statuses.length > shown.length) {
    lines.push(
      '',
      `Показаны первые ${shown.length} из ${statuses.length}. Остальные — в приложении.`,
    );
  }

  const rows = shown.flatMap((status) => {
    const button = actionButton(status);
    return button ? [[button]] : [];
  });
  rows.push(refresh);

  return { text: lines.join('\n'), rows };
}

function line(status: SubscriptionStatus): string {
  const marker = status.active ? ACTIVE : INACTIVE;
  const owner = status.own ? '' : ` (${status.ownerName ?? 'другой участник'})`;
  const state = status.active ? 'Активна' : 'Не активна';
  const reason = status.pausedByOwner ? ', приостановил владелец' : '';
  return `${marker} ${status.name}${owner} — ${state}${reason}`;
}

/** Кнопка действия. У подписки, которую остановил владелец, её нет: участник ничего не может сделать. */
function actionButton(status: SubscriptionStatus): BotButton | null {
  if (status.pausedByOwner) return null;

  const name = shorten(status.name);
  return status.active
    ? { text: `⏸ Выключить «${name}»`, data: setData(status.id, false) }
    : { text: `▶️ Включить «${name}»`, data: setData(status.id, true) };
}

function shorten(name: string): string {
  const chars = [...name];
  return chars.length > BUTTON_NAME_LIMIT
    ? `${chars.slice(0, BUTTON_NAME_LIMIT - 1).join('')}…`
    : name;
}
