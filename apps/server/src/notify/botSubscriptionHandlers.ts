import { InlineKeyboard, type Context } from 'grammy';
import { listStatuses, setActive, type SetActiveResult } from '../subscriptions/state.js';
import { edit, isPrivate, registeredUser } from './botHelpers.js';
import { parseAction, renderSubscriptions, type SubscriptionsView } from './botSubscriptions.js';

/** Список подписок в боте и его кнопки. */

export async function showSubscriptions(ctx: Context): Promise<void> {
  if (!isPrivate(ctx)) return;

  const user = registeredUser(ctx);
  if (!user) {
    await ctx.reply('Сначала нужно зарегистрироваться по ссылке-приглашению.');
    return;
  }

  const view = renderSubscriptions(listStatuses(user.id));
  await ctx.reply(view.text, { reply_markup: keyboardOf(view) });
}

export async function handleSubscriptionsButton(ctx: Context): Promise<void> {
  // Нажатие нужно подтверждать всегда: иначе у кнопки в клиенте крутится индикатор.
  let toast: string | undefined;

  try {
    if (!isPrivate(ctx)) return;

    const user = registeredUser(ctx);
    if (!user) {
      toast = 'Сначала нужно зарегистрироваться по ссылке-приглашению.';
      return;
    }

    const action = parseAction(ctx.callbackQuery?.data ?? '');
    if (!action) return;

    if (action.type === 'set') {
      toast = describe(setActive(user.id, action.subscriptionId, action.active), action.active);
    }

    // Сообщение перерисовывается всегда, а не только после изменения: после устаревшей
    // кнопки или удалённой подписки человек должен увидеть, как всё есть на самом деле.
    const view = renderSubscriptions(listStatuses(user.id));
    await edit(ctx, view.text, keyboardOf(view));
  } finally {
    await ctx.answerCallbackQuery({ text: toast }).catch(() => undefined);
  }
}

function describe(result: SetActiveResult, wanted: boolean): string {
  if (!result.ok) {
    return result.reason === 'paused_by_owner'
      ? 'Подписку приостановил владелец'
      : 'Подписка не найдена: её могли удалить или закрыть доступ';
  }
  if (!result.changed) return wanted ? 'Подписка уже включена' : 'Подписка уже выключена';
  return wanted ? 'Подписка включена' : 'Подписка выключена';
}

function keyboardOf(view: SubscriptionsView): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  view.rows.forEach((row, index) => {
    if (index > 0) keyboard.row();
    for (const button of row) keyboard.text(button.text, button.data);
  });
  return keyboard;
}
