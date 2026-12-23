import type { MatchRow } from '../db/types.js';
import type { Locale } from '../i18n/locale.js';

/**
 * The bot message about a match: its text, the button under it and parsing of
 * button presses.
 *
 * Rendering only, without Telegram or the database. A message has two forms: the
 * full one with a “Mark as read” button and a collapsed one with “Mark as unread”.
 */

const en = {
  newMatch: '🔔 New match',
  matched: (terms: string) => `Matched: ${terms}`,
  markRead: '✓ Mark as read',
  read: (subscriptionName: string | undefined) =>
    subscriptionName ? `✓ Read · ${subscriptionName}` : '✓ Read',
  markUnread: '↩️ Mark as unread',
};

const ru: typeof en = {
  newMatch: '🔔 Новое совпадение',
  matched: (terms) => `Сработало: ${terms}`,
  markRead: '✓ Просмотрено',
  read: (subscriptionName) =>
    subscriptionName ? `✓ Просмотрено · ${subscriptionName}` : '✓ Просмотрено',
  markUnread: '↩️ Вернуть',
};

const matchText = { en, ru };

export interface MatchMessage {
  text: string;
  button: { text: string; data: string };
}

export interface MatchAction {
  matchId: number;
  read: boolean;
}

export function parseMatchAction(data: string): MatchAction | null {
  const match = /^match:(read|unread):(\d{1,15})$/.exec(data);
  if (!match) return null;
  return { matchId: Number(match[2]), read: match[1] === 'read' };
}

export function newMatchMessage(
  match: MatchRow,
  subscriptionName: string | undefined,
  locale: Locale,
): MatchMessage {
  const t = matchText[locale];
  const terms = (JSON.parse(match.matched_terms) as string[]).join(', ');
  const text = [
    subscriptionName ? `🔔 ${subscriptionName}` : t.newMatch,
    terms ? t.matched(terms) : null,
    '',
    trim(match.text, 600),
    '',
    match.link,
  ]
    .filter((line) => line !== null)
    .join('\n');

  return { text, button: { text: t.markRead, data: `match:read:${match.id}` } };
}

export function viewedMatchMessage(
  match: MatchRow,
  subscriptionName: string | undefined,
  locale: Locale,
): MatchMessage {
  const t = matchText[locale];
  return {
    text: `${t.read(subscriptionName)}\n${match.link}`,
    button: { text: t.markUnread, data: `match:unread:${match.id}` },
  };
}

function trim(text: string, limit: number): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > limit ? `${single.slice(0, limit)}…` : single;
}
