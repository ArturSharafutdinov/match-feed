import { UserError } from './errors.js';

export interface ParsedSource {
  username: string;
}

export class UnsupportedSourceError extends UserError {}

const PRIVATE_INVITE = /(?:^|\/)(?:joinchat\/|\+)/i;
const USERNAME = /^[a-zA-Z][a-zA-Z0-9_]{3,31}$/;

/**
 * Extracts the public username from what the user typed.
 * Accepts `https://t.me/name`, `t.me/name`, `@name` and `name`.
 *
 * Private invite links are refused at once: such chats cannot be read without
 * joining, and saying so on adding beats a source that stays `pending` forever.
 */
export function parseSourceInput(raw: string): ParsedSource {
  const input = raw.trim();
  if (!input) throw new UnsupportedSourceError('empty_link');

  if (PRIVATE_INVITE.test(input)) {
    throw new UnsupportedSourceError('invite_link');
  }

  let candidate = input;

  if (/^https?:\/\//i.test(candidate) || /^t\.me\//i.test(candidate)) {
    const url = new URL(candidate.startsWith('http') ? candidate : `https://${candidate}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 't.me' && host !== 'telegram.me' && host !== 'telegram.dog') {
      throw new UnsupportedSourceError('not_telegram_link', raw);
    }
    const segments = url.pathname.split('/').filter(Boolean);
    const first = segments[0];
    if (!first) throw new UnsupportedSourceError('no_channel_name', raw);
    if (first === 'c') {
      throw new UnsupportedSourceError('private_channel_link');
    }
    if (first === 's') {
      // t.me/s/name is the web preview of a public channel; the name comes next.
      candidate = segments[1] ?? '';
    } else {
      candidate = first;
    }
  }

  const username = candidate.replace(/^@/, '');

  if (!USERNAME.test(username)) {
    throw new UnsupportedSourceError('bad_address', raw);
  }

  return { username };
}

/**
 * The link to a message.
 *
 * In groups with topics (a forum inside one supergroup) the canonical address
 * includes the topic id: without it Telegram opens the message out of its
 * thread, and some clients fail to open it at all.
 */
export function messageLink(username: string, messageId: number, topicId?: number): string {
  return topicId !== undefined
    ? `https://t.me/${username}/${topicId}/${messageId}`
    : `https://t.me/${username}/${messageId}`;
}
