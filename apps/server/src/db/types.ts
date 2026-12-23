export type DeliveryMode = 'instant' | 'digest' | 'silent';
export type SourceStatus = 'pending' | 'ok' | 'needs_join' | 'error';
export type SourceKind = 'channel' | 'supergroup';
type KeywordKind = 'include' | 'require' | 'exclude';
/** Progress of the history backfill for a subscription’s link to a source. */
type BackfillState = 'none' | 'pending' | 'running' | 'done' | 'failed';
/** Where a post came from: regular polling or the history backfill. */
export type MatchOrigin = 'live' | 'backfill';

export interface QuietHours {
  /** Hour the quiet period starts, 0–23. */
  from: number;
  /** Hour the quiet period ends, 0–23. The window may cross midnight. */
  to: number;
}

export interface UserRow {
  id: number;
  /** NULL for the placeholder record until the first person to sign in claims it. */
  telegram_user_id: string | null;
  telegram_chat_id: string | null;
  display_name: string | null;
  is_admin: number;
  created_at: number;
  last_seen_at: number | null;
  /** `en` or `ru`; NULL until Telegram tells us or the user chooses. */
  locale: string | null;
}

export interface InviteRow {
  code: string;
  created_by: number | null;
  used_by: number | null;
  used_at: number | null;
  expires_at: number;
  created_at: number;
}

export interface SubscriptionRow {
  id: number;
  user_id: number;
  name: string;
  enabled: number;
  poll_interval_sec: number;
  delivery_mode: DeliveryMode;
  digest_interval_min: number;
  quiet_hours: string | null;
  dedup_window_hours: number;
  retention_days: number;
  /**
   * When the subscription was last turned on after a pause. Older messages are not
   * matches: resuming means “catch what is new”, not “work through the backlog”.
   * NULL if the subscription has never been turned off.
   */
  resumed_at: number | null;
  /** How far back to load history for new sources, in days; 0 turns it off. */
  backfill_days: number;
  /** Highest id deleted by retention or with a removed source: what a consumer may have lost. */
  purged_through_id: number;
  created_at: number;
}

/**
 * A source is one Telegram group or channel, shared by all subscriptions: a
 * channel added to three of them is read once per tick, and what it yields is run
 * through the rules of each subscription separately.
 */
export interface SourceRow {
  id: number;
  input: string;
  username: string | null;
  tg_peer_id: string | null;
  access_hash: string | null;
  title: string | null;
  kind: SourceKind | null;
  status: SourceStatus;
  last_error: string | null;
  last_seen_msg_id: number;
  last_checked_at: number | null;
  next_check_at: number;
  created_at: number;
}

/** The link between a source and a subscription, with the settings of that pair. */
interface SubscriptionSourceRow {
  id: number;
  subscription_id: number;
  source_id: number;
  enabled: number;
  use_own_keywords_only: number;
  /** Just added to the subscription: run its recent history through the rules. */
  backfill_pending: number;
  backfill_state: BackfillState;
  /** Last id read: the next page starts after it. */
  backfill_min_id: number;
  /** The source’s cursor when the backfill began: regular polling reads above it. */
  backfill_upper_id: number;
  backfill_loaded: number;
  /** Date of the last loaded message, in Unix seconds. */
  backfill_reached: number | null;
  backfill_error: string | null;
  created_at: number;
}

/** A source together with the settings of its link to one subscription. */
export interface BoundSource extends SourceRow, Omit<SubscriptionSourceRow, 'id' | 'created_at'> {
  /** Id of the link, not of the source; needed to remove it. */
  binding_id: number;
}

export interface KeywordRow {
  id: number;
  subscription_id: number;
  source_id: number | null;
  term: string;
  kind: KeywordKind;
  created_at: number;
}

export interface MatchRow {
  id: number;
  subscription_id: number;
  source_id: number;
  tg_message_id: number;
  text: string;
  text_hash: string;
  message_date: number;
  link: string;
  matched_terms: string;
  sender_title: string | null;
  has_media: number;
  is_read: number;
  notified_at: number | null;
  dup_of_match_id: number | null;
  origin: MatchOrigin;
  created_at: number;
}

export interface ConsumerRow {
  id: number;
  subscription_id: number;
  name: string;
  token_hash: string;
  /** Id of the last post the consumer acknowledged. */
  cursor: number;
  created_at: number;
  last_seen_at: number | null;
  revoked_at: number | null;
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}
