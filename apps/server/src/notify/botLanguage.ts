/** `/language`: the same setting the web app has. */
import { InlineKeyboard, type Bot, type Context } from 'grammy';
import { setUserLocale } from '../auth/users.js';
import {
  edit,
  isPrivate,
  localeOf,
  registeredUser,
  sharedText,
  subscriptionsKeyboard,
} from './botHelpers.js';

const en = {
  choose: 'Choose the language of the bot and the app.',
  saved: 'Done: the bot and the app are now in English.',
};

const ru: typeof en = {
  choose: 'Выберите язык бота и приложения.',
  saved: 'Готово: бот и приложение теперь на русском.',
};

const languageText = { en, ru };

export function registerLanguageHandlers(bot: Bot): void {
  bot.command('language', async (ctx) => {
    if (!isPrivate(ctx)) return;
    const locale = localeOf(ctx);
    if (!registeredUser(ctx)) {
      await ctx.reply(sharedText[locale].registerFirst);
      return;
    }
    // Each language is named in itself, so it can be found from either one.
    await ctx.reply(languageText[locale].choose, {
      reply_markup: new InlineKeyboard().text('English', 'lang:en').text('Русский', 'lang:ru'),
    });
  });

  bot.callbackQuery(/^lang:(en|ru)$/, handleLanguageButton);
}

async function handleLanguageButton(ctx: Context): Promise<void> {
  try {
    const user = isPrivate(ctx) ? registeredUser(ctx) : undefined;
    if (!user) return;

    const locale = ctx.callbackQuery?.data === 'lang:ru' ? 'ru' : 'en';
    setUserLocale(user.id, locale);
    await edit(ctx, languageText[locale].saved);
    // An edit cannot replace the keyboard below the chat: its new label needs a new message.
    await ctx.reply(sharedText[locale].subscriptionsHint, {
      reply_markup: subscriptionsKeyboard(locale),
    });
  } finally {
    await ctx.answerCallbackQuery().catch(() => undefined);
  }
}
