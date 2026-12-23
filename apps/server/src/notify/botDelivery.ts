import type { Api } from 'grammy';
import { chatIdForUser } from '../auth/users.js';
import { getMatch } from '../db/matches.js';
import { getSubscription } from '../db/subscriptions.js';
import type { MatchRow } from '../db/types.js';
import { matchKeyboard, MAX_MESSAGE } from './botHelpers.js';
import { newMatchMessage } from './botMatches.js';
import type { AddressedEvent } from './feed.js';
import { enqueueSend } from './outbox.js';

/** Доставка находок и сводок адресату. */

export async function handleEvent(api: Api, { userId, event }: AddressedEvent): Promise<void> {
  if (event.type !== 'new-match' && event.type !== 'digest') return;
  if (event.type === 'new-match' && !event.notify) return;
  // Уведомления всегда адресные: без получателя слать некому.
  if (userId === null) return;

  // Адресат — тот, кому адресовано событие: у владельца и у каждого участника
  // подписки свой чат и свои настройки доставки.
  const chatId = chatIdForUser(userId);
  if (!chatId) return;

  // Сводка — это пачка отдельных сообщений: у каждой находки своя кнопка.
  const ids = event.type === 'digest' ? event.matchIds : [event.matchId];
  const sent = ids.map((id) => {
    const match = getMatch(id);
    return match ? send(api, chatId, match) : Promise.resolve();
  });

  // Проблемы с ботом не должны ронять поллер: он и есть основная работа.
  for (const result of await Promise.allSettled(sent)) {
    if (result.status === 'rejected') {
      console.error('[bot] не удалось отправить:', (result.reason as Error).message);
    }
  }
}

function send(api: Api, chatId: string, match: MatchRow): Promise<void> {
  const message = newMatchMessage(match, getSubscription(match.subscription_id)?.name);
  return enqueueSend(chatId, () =>
    api.sendMessage(chatId, message.text.slice(0, MAX_MESSAGE), {
      reply_markup: matchKeyboard(message),
      link_preview_options: { is_disabled: true },
    }),
  );
}
