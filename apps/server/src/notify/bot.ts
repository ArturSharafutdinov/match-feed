import { Bot } from 'grammy';
import { getConfig } from '../config.js';
import { getState, setState } from '../db/index.js';
import { getMatch, getSearchGroup } from '../db/repo.js';
import type { MatchRow } from '../db/types.js';
import { subscribe, type FeedEvent } from './feed.js';

/**
 * Доставка уведомлений в личку телеграм-ботом.
 *
 * Бот не читает чужие группы — этого он и не может; он только отправляет то,
 * что нашёл поллер. Подписывается на те же события, что и интерфейс, поэтому
 * логика режимов доставки живёт в одном месте и здесь не дублируется.
 */

const CHAT_ID_KEY = 'bot_chat_id';
/** Telegram режет сообщения на 4096 символах; оставляем запас на разметку. */
const MAX_MESSAGE = 3500;

let bot: Bot | null = null;
let unsubscribe: (() => void) | null = null;

export function startBot(): void {
  const token = getConfig().TG_BOT_TOKEN;
  if (!token || bot) return;

  bot = new Bot(token);

  bot.command('start', async (ctx) => {
    setState(CHAT_ID_KEY, String(ctx.chat.id));
    await ctx.reply(
      'Готово. Буду присылать сюда совпадения из ваших групп поиска.\n' +
        'Режим доставки настраивается в приложении для каждой группы отдельно.',
    );
  });

  bot.command('stop', async (ctx) => {
    setState(CHAT_ID_KEY, '');
    await ctx.reply('Отключил уведомления. Отправьте /start, чтобы включить снова.');
  });

  unsubscribe = subscribe((event) => void handleEvent(event));

  void bot.start({ onStart: () => console.log('[bot] запущен') });
}

export async function stopBot(): Promise<void> {
  unsubscribe?.();
  unsubscribe = null;
  if (!bot) return;
  await bot.stop();
  bot = null;
}

async function handleEvent(event: FeedEvent): Promise<void> {
  const chatId = getState(CHAT_ID_KEY);
  if (!bot || !chatId) return;

  try {
    if (event.type === 'new-match' && event.notify) {
      const match = getMatch(event.matchId);
      if (match) await send(chatId, formatMatch(match));
      return;
    }

    if (event.type === 'digest') {
      const matches = event.matchIds
        .map((id) => getMatch(id))
        .filter((match): match is MatchRow => match !== undefined);
      if (matches.length > 0) await send(chatId, formatDigest(event.searchGroupId, matches));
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
  const group = getSearchGroup(match.search_group_id);
  const terms = (JSON.parse(match.matched_terms) as string[]).join(', ');
  const excerpt = trim(match.text, 600);

  return [
    group ? `🔔 ${group.name}` : '🔔 Новое совпадение',
    terms ? `Сработало: ${terms}` : null,
    '',
    excerpt,
    '',
    match.link,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

function formatDigest(searchGroupId: number, matches: MatchRow[]): string {
  const group = getSearchGroup(searchGroupId);
  const header = `📋 ${group?.name ?? 'Группа поиска'}: ${matches.length} новых`;

  const lines = matches.map((match, index) => `${index + 1}. ${trim(match.text, 160)}\n${match.link}`);

  return [header, '', ...lines].join('\n\n');
}

function trim(text: string, limit: number): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > limit ? `${single.slice(0, limit)}…` : single;
}
