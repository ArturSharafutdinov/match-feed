import { UserError } from './errors.js';

export interface ParsedSource {
  username: string;
}

export class UnsupportedSourceError extends UserError {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedSourceError';
  }
}

const PRIVATE_INVITE = /(?:^|\/)(?:joinchat\/|\+)/i;
const USERNAME = /^[a-zA-Z][a-zA-Z0-9_]{3,31}$/;

/**
 * Достаёт публичный username из того, что ввёл пользователь.
 * Принимает `https://t.me/name`, `t.me/name`, `@name`, `name`.
 *
 * Приватные ссылки-приглашения отвергаем сразу: читать такие чаты без вступления
 * нельзя, и лучше сказать об этом при добавлении, чем показывать вечный `pending`.
 */
export function parseSourceInput(raw: string): ParsedSource {
  const input = raw.trim();
  if (!input) throw new UnsupportedSourceError('Пустая ссылка');

  if (PRIVATE_INVITE.test(input)) {
    throw new UnsupportedSourceError(
      'Это ссылка-приглашение в приватный чат. Такие источники читать нельзя — ' +
        'нужна публичная группа или канал с адресом вида t.me/name',
    );
  }

  let candidate = input;

  if (/^https?:\/\//i.test(candidate) || /^t\.me\//i.test(candidate)) {
    const url = new URL(candidate.startsWith('http') ? candidate : `https://${candidate}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 't.me' && host !== 'telegram.me' && host !== 'telegram.dog') {
      throw new UnsupportedSourceError(`Не похоже на ссылку Telegram: ${raw}`);
    }
    const segments = url.pathname.split('/').filter(Boolean);
    const first = segments[0];
    if (!first) throw new UnsupportedSourceError(`В ссылке нет имени канала: ${raw}`);
    if (first === 'c') {
      throw new UnsupportedSourceError(
        'Это ссылка на приватный канал (t.me/c/...). Читать такие источники нельзя.',
      );
    }
    if (first === 's') {
      // t.me/s/name — веб-превью публичного канала, имя лежит следующим сегментом.
      candidate = segments[1] ?? '';
    } else {
      candidate = first;
    }
  }

  const username = candidate.replace(/^@/, '');

  if (!USERNAME.test(username)) {
    throw new UnsupportedSourceError(
      `«${raw}» не похоже на публичный адрес Telegram. Ожидается t.me/name или @name`,
    );
  }

  return { username };
}

/**
 * Ссылка на сообщение.
 *
 * В группах с темами («одежда», «мебель», «техника» — это форум внутри одной
 * супергруппы) канонический адрес включает id темы: без него Telegram открывает
 * сообщение вне контекста ветки, а в клиентах это иногда просто не срабатывает.
 */
export function messageLink(username: string, messageId: number, topicId?: number): string {
  return topicId !== undefined
    ? `https://t.me/${username}/${topicId}/${messageId}`
    : `https://t.me/${username}/${messageId}`;
}
