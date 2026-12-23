import type { MatchRow } from '../db/types.js';

/**
 * Сообщение о находке в боте: текст, кнопка под ним и разбор нажатий.
 *
 * Только отрисовка, без Telegram и базы. Сообщение живёт в двух видах: полное с
 * кнопкой «Просмотрено» и свёрнутое в строку с кнопкой «Вернуть».
 */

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
): MatchMessage {
  const terms = (JSON.parse(match.matched_terms) as string[]).join(', ');
  const text = [
    subscriptionName ? `🔔 ${subscriptionName}` : '🔔 Новое совпадение',
    terms ? `Сработало: ${terms}` : null,
    '',
    trim(match.text, 600),
    '',
    match.link,
  ]
    .filter((line) => line !== null)
    .join('\n');

  return { text, button: { text: '✓ Просмотрено', data: `match:read:${match.id}` } };
}

export function viewedMatchMessage(
  match: MatchRow,
  subscriptionName: string | undefined,
): MatchMessage {
  return {
    text: `✓ Просмотрено${subscriptionName ? ` · ${subscriptionName}` : ''}\n${match.link}`,
    button: { text: '↩️ Вернуть', data: `match:unread:${match.id}` },
  };
}

function trim(text: string, limit: number): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > limit ? `${single.slice(0, limit)}…` : single;
}
