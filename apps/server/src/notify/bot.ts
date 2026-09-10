import { Bot, type Context } from 'grammy';
import { getConfig } from '../config.js';
import { getMatch, getSubscription } from '../db/repo.js';
import { chatIdForGroup, registerWithInvite, resolveUser, type Identity } from '../auth/users.js';
import { claimLoginCode } from '../auth/session.js';
import type { MatchRow } from '../db/types.js';
import { subscribe, type AddressedEvent } from './feed.js';

/**
 * Телеграм-бот: вход в приложение и доставка уведомлений.
 *
 * Читать группы бот не может и не должен — этим занимается MTProto-клиент.
 * Здесь только две вещи: подтверждение кода входа и отправка найденного
 * владельцу соответствующей группы поиска.
 */

/** Telegram режет сообщения на 4096 символах; оставляем запас на разметку. */
const MAX_MESSAGE = 3500;

let bot: Bot | null = null;
let unsubscribe: (() => void) | null = null;

export function startBot(): void {
  const token = getConfig().TG_BOT_TOKEN;
  if (!token || bot) return;

  bot = new Bot(token);

  /**
   * /start — вход в систему. Без аргумента отвечает подсказкой, с кодом
   * приглашения создаёт аккаунт. Открытой регистрации нет намеренно: все
   * пользователи делят один аккаунт-парсер и его лимиты.
   */
  bot.command('start', async (ctx) => {
    const identity = identityOf(ctx);
    if (!identity) return;

    const invite = ctx.match?.trim();
    const existing = resolveUser(identity);

    if (existing) {
      await ctx.reply(
        `С возвращением${existing.display_name ? `, ${existing.display_name}` : ''}. ` +
          'Чтобы войти в приложение, отправьте /login и код с экрана.',
      );
      return;
    }

    if (!invite) {
      await ctx.reply(
        'Этот бот работает по приглашению. Попросите ссылку у владельца ' +
          'приложения и откройте её — аккаунт создастся автоматически.',
      );
      return;
    }

    const created = registerWithInvite(invite, identity);
    if (!created) {
      await ctx.reply('Приглашение недействительно или уже использовано.');
      return;
    }

    await ctx.reply(
      'Аккаунт создан. Откройте приложение, нажмите «Войти» и отправьте сюда ' +
        '/login с кодом, который увидите на экране.',
    );
  });

  /** /login <код> — подтверждение входа, показанного в браузере. */
  bot.command('login', async (ctx) => {
    const identity = identityOf(ctx);
    if (!identity) return;

    const user = resolveUser(identity);
    if (!user) {
      await ctx.reply('Сначала нужно зарегистрироваться по ссылке-приглашению.');
      return;
    }

    const code = ctx.match?.trim();
    if (!code) {
      await ctx.reply('Отправьте код с экрана: /login 123456');
      return;
    }

    const ok = claimLoginCode(code, user.id);
    await ctx.reply(
      ok
        ? 'Подтверждено. Возвращайтесь в браузер — вход выполнен.'
        : 'Код не подошёл: он мог устареть или уже быть использован. Запросите новый.',
    );
  });

  bot.command('stop', async (ctx) => {
    await ctx.reply(
      'Чтобы перестать получать уведомления, переведите группы поиска в режим ' +
        '«тихо» в настройках приложения.',
    );
  });

  // Ошибка внутри обработчика не должна ронять опрос обновлений.
  bot.catch((error) => console.error('[bot] ошибка обработчика:', error.message));

  unsubscribe = subscribe((message) => void handleEvent(message));

  // Поллер — основная работа приложения, и проблема с ботом не должна его
  // останавливать. Без этого неверный токен или второй запущенный экземпляр
  // (Telegram отвечает 409) уронили бы весь процесс.
  void bot.start({ onStart: () => console.log('[bot] запущен') }).catch((error: Error) => {
    console.error(`[bot] не удалось запустить: ${error.message}`);
    console.error('[bot] уведомления в телеграм отключены, поиск продолжает работать');
    unsubscribe?.();
    unsubscribe = null;
    bot = null;
  });
}

export async function stopBot(): Promise<void> {
  unsubscribe?.();
  unsubscribe = null;
  if (!bot) return;
  await bot.stop();
  bot = null;
}

function identityOf(ctx: Context): Identity | null {
  if (!ctx.from || !ctx.chat) return null;
  const name = [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ');
  return {
    telegramUserId: String(ctx.from.id),
    telegramChatId: String(ctx.chat.id),
    displayName: name || ctx.from.username || null,
  };
}

async function handleEvent({ event }: AddressedEvent): Promise<void> {
  if (!bot) return;

  try {
    if (event.type === 'new-match' && event.notify) {
      const match = getMatch(event.matchId);
      // Адресат определяется владельцем группы поиска, а не глобальной
      // настройкой: у каждого пользователя свой чат.
      const chatId = match ? chatIdForGroup(match.subscription_id) : null;
      if (match && chatId) await send(chatId, formatMatch(match));
      return;
    }

    if (event.type === 'digest') {
      const chatId = chatIdForGroup(event.subscriptionId);
      if (!chatId) return;

      const matches = event.matchIds
        .map((id) => getMatch(id))
        .filter((match): match is MatchRow => match !== undefined);
      if (matches.length > 0) await send(chatId, formatDigest(event.subscriptionId, matches));
    }
  } catch (error) {
    // Проблемы с ботом не должны ронять поллер: он и есть основная работа.
    console.error('[bot] не удалось отправить:', (error as Error).message);
  }
}

async function send(chatId: string, text: string): Promise<void> {
  await bot?.api.sendMessage(chatId, text.slice(0, MAX_MESSAGE), {
    link_preview_options: { is_disabled: true },
  });
}

function formatMatch(match: MatchRow): string {
  const group = getSubscription(match.subscription_id);
  const terms = (JSON.parse(match.matched_terms) as string[]).join(', ');

  return [
    group ? `🔔 ${group.name}` : '🔔 Новое совпадение',
    terms ? `Сработало: ${terms}` : null,
    '',
    trim(match.text, 600),
    '',
    match.link,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

function formatDigest(subscriptionId: number, matches: MatchRow[]): string {
  const group = getSubscription(subscriptionId);
  const header = `📋 ${group?.name ?? 'Группа поиска'}: ${matches.length} новых`;
  const lines = matches.map((match, index) => `${index + 1}. ${trim(match.text, 160)}\n${match.link}`);
  return [header, '', ...lines].join('\n\n');
}

function trim(text: string, limit: number): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > limit ? `${single.slice(0, limit)}…` : single;
}
