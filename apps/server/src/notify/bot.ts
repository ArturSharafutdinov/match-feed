import { Bot } from 'grammy';
import { getConfig } from '../config.js';
import { handleEvent } from './botDelivery.js';
import { registerLoginHandlers } from './botLoginHandlers.js';
import { registerLanguageHandlers } from './botLanguage.js';
import { handleMatchButton } from './botMatchHandlers.js';
import { handleSubscriptionsButton, showSubscriptions } from './botSubscriptionHandlers.js';
import { SUBSCRIPTIONS_BUTTON } from './botSubscriptions.js';
import { subscribe } from './feed.js';

/**
 * Телеграм-бот: вход в приложение и доставка уведомлений.
 *
 * Читать группы бот не может и не должен — этим занимается MTProto-клиент.
 * Он делает три вещи: подтверждение входа, отправка найденного адресату (с
 * кнопкой «Просмотрено» под каждой находкой) и управление подписками кнопками.
 * Здесь запуск, остановка и регистрация обработчиков; сами они — в соседних файлах.
 */

let bot: Bot | null = null;
let unsubscribe: (() => void) | null = null;

export function startBot(): void {
  const token = getConfig().TG_BOT_TOKEN;
  if (!token || bot) return;

  bot = new Bot(token);
  registerHandlers(bot);

  const { api } = bot;
  unsubscribe = subscribe((message) => void handleEvent(api, message));

  // Поллер — основная работа приложения, и проблема с ботом не должна его
  // останавливать. Без этого неверный токен или второй запущенный экземпляр
  // (Telegram отвечает 409) уронили бы весь процесс.
  void bot
    .start({
      onStart: () => {
        console.log('[bot] запущен');
        void publishCommands(bot);
      },
    })
    .catch((error: Error) => {
      console.error(`[bot] не удалось запустить: ${error.message}`);
      console.error('[bot] уведомления в телеграм отключены, поиск продолжает работать');
      unsubscribe?.();
      unsubscribe = null;
      bot = null;
    });
}

/** Меню команд бота. Список подписок идёт первым: им пользуются чаще остальных. */
export const BOT_COMMANDS = [
  { command: 'subscriptions', description: 'Мои подписки: статус и включение' },
  { command: 'login', description: 'Войти в приложение: /login и код' },
  { command: 'start', description: 'Начало работы' },
  { command: 'language', description: 'Language / Язык' },
];

/** Команды попадают в меню бота. Сбой здесь не страшен: кнопка и ввод команды работают и без меню. */
async function publishCommands(target: Bot | null): Promise<void> {
  try {
    await target?.api.setMyCommands(BOT_COMMANDS);
  } catch (error) {
    console.error('[bot] не удалось обновить меню команд:', (error as Error).message);
  }
}

/** Все обработчики бота. Отдельной функцией, чтобы их можно было проверить на настоящем `Bot` без сети. */
export function registerHandlers(bot: Bot): void {
  registerLoginHandlers(bot);
  registerLanguageHandlers(bot);

  bot.command('stop', async (ctx) => {
    await ctx.reply(
      'Чтобы перестать получать уведомления, переведите группы поиска в режим ' +
        '«тихо» в настройках приложения.',
    );
  });

  /** Список подписок: команда и постоянная кнопка внизу чата ведут в одно место. */
  bot.command('subscriptions', showSubscriptions);
  bot.hears(SUBSCRIPTIONS_BUTTON, showSubscriptions);

  /** Нажатия на кнопки списка: включить, выключить, обновить. */
  bot.callbackQuery(/^sub:/, handleSubscriptionsButton);

  /** Кнопки под находкой: просмотрено и вернуть. */
  bot.callbackQuery(/^match:/, handleMatchButton);

  // Ошибка внутри обработчика не должна ронять опрос обновлений.
  bot.catch((error) => console.error('[bot] ошибка обработчика:', error.message));
}

export async function stopBot(): Promise<void> {
  unsubscribe?.();
  unsubscribe = null;
  if (!bot) return;
  await bot.stop();
  bot = null;
}
