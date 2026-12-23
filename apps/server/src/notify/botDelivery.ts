import type { Api } from 'grammy';
import { chatIdForUser, localeOfUser } from '../auth/users.js';
import { getMatch } from '../db/matches.js';
import { getSubscription } from '../db/subscriptions.js';
import type { MatchRow } from '../db/types.js';
import type { Locale } from '../i18n/locale.js';
import { matchKeyboard, MAX_MESSAGE } from './botHelpers.js';
import { newMatchMessage } from './botMatches.js';
import type { AddressedEvent } from './feed.js';
import { enqueueSend } from './outbox.js';

/** Delivery of matches and digests to their recipient. */

export async function handleEvent(api: Api, { userId, event }: AddressedEvent): Promise<void> {
  if (event.type !== 'new-match' && event.type !== 'digest') return;
  if (event.type === 'new-match' && !event.notify) return;
  // A notification is always addressed: without a recipient there is no one to send to.
  if (userId === null) return;

  // The recipient is whoever the event is addressed to, not the owner of the
  // subscription: every member has their own chat and language.
  const chatId = chatIdForUser(userId);
  if (!chatId) return;
  const locale = localeOfUser(userId);

  // A digest is a batch of separate messages, so that every match has its own button.
  const ids = event.type === 'digest' ? event.matchIds : [event.matchId];
  const sent = ids.map((id) => {
    const match = getMatch(id);
    return match ? send(api, chatId, match, locale) : Promise.resolve();
  });

  // Bot problems must not take down the poller: reading sources is the main job.
  for (const result of await Promise.allSettled(sent)) {
    if (result.status === 'rejected') {
      console.error('[bot] could not send:', (result.reason as Error).message);
    }
  }
}

function send(api: Api, chatId: string, match: MatchRow, locale: Locale): Promise<void> {
  const message = newMatchMessage(match, getSubscription(match.subscription_id)?.name, locale);
  return enqueueSend(chatId, () =>
    api.sendMessage(chatId, message.text.slice(0, MAX_MESSAGE), {
      reply_markup: matchKeyboard(message),
      link_preview_options: { is_disabled: true },
    }),
  );
}
