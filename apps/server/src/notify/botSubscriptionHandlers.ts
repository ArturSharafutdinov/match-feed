import { InlineKeyboard, type Context } from 'grammy';
import type { Locale } from '../i18n/locale.js';
import { listStatuses, setActive, type SetActiveResult } from '../subscriptions/state.js';
import { edit, isPrivate, localeOf, registeredUser, sharedText } from './botHelpers.js';
import { parseAction, renderSubscriptions, type SubscriptionsView } from './botSubscriptions.js';

/** The subscription list in the bot and its buttons. */

const en = {
  pausedByOwner: 'The owner has paused this subscription',
  notFound: 'Subscription not found: it may have been deleted or your access revoked',
  alreadyOn: 'The subscription is already on',
  alreadyOff: 'The subscription is already off',
  turnedOn: 'Subscription turned on',
  turnedOff: 'Subscription turned off',
};

const ru: typeof en = {
  pausedByOwner: 'Подписку приостановил владелец',
  notFound: 'Подписка не найдена: её могли удалить или закрыть доступ',
  alreadyOn: 'Подписка уже включена',
  alreadyOff: 'Подписка уже выключена',
  turnedOn: 'Подписка включена',
  turnedOff: 'Подписка выключена',
};

const toastText = { en, ru };

export async function showSubscriptions(ctx: Context): Promise<void> {
  if (!isPrivate(ctx)) return;

  const locale = localeOf(ctx);
  const user = registeredUser(ctx);
  if (!user) {
    await ctx.reply(sharedText[locale].registerFirst);
    return;
  }

  const view = renderSubscriptions(listStatuses(user.id), locale);
  await ctx.reply(view.text, { reply_markup: keyboardOf(view) });
}

export async function handleSubscriptionsButton(ctx: Context): Promise<void> {
  // Every press must be answered, or the button keeps spinning in the client.
  let toast: string | undefined;

  try {
    if (!isPrivate(ctx)) return;

    const locale = localeOf(ctx);
    const user = registeredUser(ctx);
    if (!user) {
      toast = sharedText[locale].registerFirst;
      return;
    }

    const action = parseAction(ctx.callbackQuery?.data ?? '');
    if (!action) return;

    if (action.type === 'set') {
      const result = setActive(user.id, action.subscriptionId, action.active);
      toast = describe(result, action.active, locale);
    }

    // Redrawn even when nothing changed: after a stale button or a deleted
    // subscription the user has to see how things really are.
    const view = renderSubscriptions(listStatuses(user.id), locale);
    await edit(ctx, view.text, keyboardOf(view));
  } finally {
    await ctx.answerCallbackQuery({ text: toast }).catch(() => undefined);
  }
}

function describe(result: SetActiveResult, wanted: boolean, locale: Locale): string {
  const t = toastText[locale];
  if (!result.ok) return result.reason === 'paused_by_owner' ? t.pausedByOwner : t.notFound;
  if (!result.changed) return wanted ? t.alreadyOn : t.alreadyOff;
  return wanted ? t.turnedOn : t.turnedOff;
}

function keyboardOf(view: SubscriptionsView): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  view.rows.forEach((row, index) => {
    if (index > 0) keyboard.row();
    for (const button of row) keyboard.text(button.text, button.data);
  });
  return keyboard;
}
