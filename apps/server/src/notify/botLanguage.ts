/** `/language`: the same setting the web app has. */
import { InlineKeyboard, type Bot, type Context } from 'grammy';
import { setUserLocale } from '../auth/users.js';
import type { Locale } from '../i18n/locale.js';
import { edit, isPrivate, localeOf, registeredUser } from './botHelpers.js';

const text: Record<Locale, { choose: string; saved: string; register: string }> = {
  en: {
    choose: 'Choose the language of the bot and the app.',
    saved: 'Done: the bot and the app are now in English.',
    register: 'Register with an invite link first.',
  },
  ru: {
    choose: 'Выберите язык бота и приложения.',
    saved: 'Готово: бот и приложение теперь на русском.',
    register: 'Сначала нужно зарегистрироваться по ссылке-приглашению.',
  },
};

export function registerLanguageHandlers(bot: Bot): void {
  bot.command('language', async (ctx) => {
    if (!isPrivate(ctx)) return;
    const locale = localeOf(ctx);
    if (!registeredUser(ctx)) {
      await ctx.reply(text[locale].register);
      return;
    }
    await ctx.reply(text[locale].choose, {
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
    await edit(ctx, text[locale].saved);
  } finally {
    await ctx.answerCallbackQuery().catch(() => undefined);
  }
}
