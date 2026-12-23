import type { Context } from 'grammy';
import { markRead, markUnread, readableMatch } from '../db/matchesQuery.js';
import { getSubscription } from '../db/subscriptions.js';
import { edit, isPrivate, matchKeyboard, registeredUser } from './botHelpers.js';
import { newMatchMessage, parseMatchAction, viewedMatchMessage } from './botMatches.js';
import { publish } from './feed.js';

/** Кнопки под находкой. */

export async function handleMatchButton(ctx: Context): Promise<void> {
  let toast: string | undefined;

  try {
    if (!isPrivate(ctx)) return;

    const user = registeredUser(ctx);
    if (!user) {
      toast = 'Сначала нужно зарегистрироваться по ссылке-приглашению.';
      return;
    }

    const action = parseMatchAction(ctx.callbackQuery?.data ?? '');
    if (!action) return;

    // Данные кнопки приходят от клиента: чужую находку по номеру не показываем.
    const match = readableMatch(action.matchId, user.id);
    if (!match) {
      toast = 'Объявление недоступно: его удалили из архива или закрыли доступ';
      return;
    }

    if (action.read) markRead(match.id, user.id);
    else markUnread(match.id, user.id);
    publish({ type: 'read-changed', subscriptionId: match.subscription_id }, user.id);
    toast = action.read ? 'Отмечено просмотренным' : 'Вернул в новые';

    const name = getSubscription(match.subscription_id)?.name;
    const message = action.read ? viewedMatchMessage(match, name) : newMatchMessage(match, name);
    await edit(ctx, message.text, matchKeyboard(message));
  } finally {
    await ctx.answerCallbackQuery({ text: toast }).catch(() => undefined);
  }
}
