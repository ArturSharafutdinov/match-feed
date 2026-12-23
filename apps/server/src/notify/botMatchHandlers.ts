import type { Context } from 'grammy';
import { markRead, markUnread, readableMatch } from '../db/matchesQuery.js';
import { getSubscription } from '../db/subscriptions.js';
import {
  edit,
  isPrivate,
  localeOf,
  matchKeyboard,
  registeredUser,
  sharedText,
} from './botHelpers.js';
import { newMatchMessage, parseMatchAction, viewedMatchMessage } from './botMatches.js';
import { publish } from './feed.js';

/** The buttons under a match. */

const en = {
  unavailable:
    'This match is no longer available: it was removed from the archive or your access was revoked',
  markedRead: 'Marked as read',
  markedUnread: 'Marked as unread',
};

const ru: typeof en = {
  unavailable: 'Объявление недоступно: его удалили из архива или закрыли доступ',
  markedRead: 'Отмечено просмотренным',
  markedUnread: 'Вернул в новые',
};

const toastText = { en, ru };

export async function handleMatchButton(ctx: Context): Promise<void> {
  let toast: string | undefined;

  try {
    if (!isPrivate(ctx)) return;

    const locale = localeOf(ctx);
    const user = registeredUser(ctx);
    if (!user) {
      toast = sharedText[locale].registerFirst;
      return;
    }

    const action = parseMatchAction(ctx.callbackQuery?.data ?? '');
    if (!action) return;

    // The button data comes from the client: another user's match is never shown by id.
    const match = readableMatch(action.matchId, user.id);
    if (!match) {
      toast = toastText[locale].unavailable;
      return;
    }

    if (action.read) markRead(match.id, user.id);
    else markUnread(match.id, user.id);
    publish({ type: 'read-changed', subscriptionId: match.subscription_id }, user.id);
    toast = action.read ? toastText[locale].markedRead : toastText[locale].markedUnread;

    const name = getSubscription(match.subscription_id)?.name;
    const render = action.read ? viewedMatchMessage : newMatchMessage;
    const message = render(match, name, locale);
    await edit(ctx, message.text, matchKeyboard(message));
  } finally {
    await ctx.answerCallbackQuery({ text: toast }).catch(() => undefined);
  }
}
