import { Bot, type Api } from 'grammy';
import { getConfig } from '../config.js';
import type { Locale } from '../i18n/locale.js';
import { handleEvent } from './botDelivery.js';
import { localeOf } from './botHelpers.js';
import { registerLoginHandlers } from './botLoginHandlers.js';
import { registerLanguageHandlers } from './botLanguage.js';
import { handleMatchButton } from './botMatchHandlers.js';
import { handleSubscriptionsButton, showSubscriptions } from './botSubscriptionHandlers.js';
import { SUBSCRIPTIONS_BUTTON } from './botSubscriptions.js';
import { subscribe } from './feed.js';

/**
 * The Telegram bot: logging in to the app and delivering notifications.
 *
 * It does not and cannot read the sources; that is the MTProto client's job. The
 * bot does three things: confirms logins, sends each match to its recipient (with
 * a “Mark as read” button under it) and manages subscriptions with buttons. This
 * file starts, stops and wires it up; the handlers live in the files next to it.
 */

const en = {
  stop:
    'To stop getting notifications, set your subscriptions to “silent” ' + 'in the app settings.',
};

const ru: typeof en = {
  stop:
    'Чтобы перестать получать уведомления, переведите подписки в режим ' +
    '«тихо» в настройках приложения.',
};

const stopText = { en, ru };

const commandsEn = {
  subscriptions: 'My subscriptions: status, turn on and off',
  login: 'Sign in to the app: /login and a code',
  start: 'Get started',
  // Bilingual in both menus: whoever cannot read the menu still finds the switch.
  language: 'Language / Язык',
};

const commandsRu: typeof commandsEn = {
  subscriptions: 'Мои подписки: статус и включение',
  login: 'Войти в приложение: /login и код',
  start: 'Начало работы',
  language: 'Language / Язык',
};

const toMenu = (descriptions: typeof commandsEn) =>
  Object.entries(descriptions).map(([command, description]) => ({ command, description }));

/** The command menu. The subscription list goes first: it is used the most. */
export const BOT_COMMANDS: Record<Locale, { command: string; description: string }[]> = {
  en: toMenu(commandsEn),
  ru: toMenu(commandsRu),
};

let bot: Bot | null = null;
let unsubscribe: (() => void) | null = null;

export function startBot(): void {
  const token = getConfig().TG_BOT_TOKEN;
  if (!token || bot) return;

  bot = new Bot(token);
  registerHandlers(bot);

  const { api } = bot;
  unsubscribe = subscribe((message) => void handleEvent(api, message));

  // Reading sources is the app's main job, so a bot problem must not stop it:
  // unhandled, a wrong token or a second running instance (Telegram answers 409)
  // would take down the whole process.
  void bot
    .start({
      onStart: () => {
        console.log('[bot] started');
        void publishCommands(api);
      },
    })
    .catch((error: Error) => {
      console.error(`[bot] could not start: ${error.message}`);
      console.error('[bot] Telegram notifications are off, matching keeps running');
      unsubscribe?.();
      unsubscribe = null;
      bot = null;
    });
}

/**
 * Publishes the command menu: English by default, Russian for Russian Telegram
 * clients. A failure is harmless: the keyboard button and typed commands work
 * without the menu.
 */
export async function publishCommands(api: Api): Promise<void> {
  try {
    await api.setMyCommands(BOT_COMMANDS.en);
    await api.setMyCommands(BOT_COMMANDS.ru, { language_code: 'ru' });
  } catch (error) {
    console.error('[bot] could not update the command menu:', (error as Error).message);
  }
}

/** All bot handlers, separate so that tests can run them on a real `Bot` without a network. */
export function registerHandlers(bot: Bot): void {
  registerLoginHandlers(bot);
  registerLanguageHandlers(bot);

  bot.command('stop', async (ctx) => {
    await ctx.reply(stopText[localeOf(ctx)].stop);
  });

  // The command and the button below the chat show the same list.
  bot.command('subscriptions', showSubscriptions);
  bot.hears(Object.values(SUBSCRIPTIONS_BUTTON), showSubscriptions);

  bot.callbackQuery(/^sub:/, handleSubscriptionsButton);
  bot.callbackQuery(/^match:/, handleMatchButton);

  // An error in a handler must not stop polling for updates.
  bot.catch((error) => console.error('[bot] handler error:', error.message));
}

export async function stopBot(): Promise<void> {
  unsubscribe?.();
  unsubscribe = null;
  if (!bot) return;
  await bot.stop();
  bot = null;
}
