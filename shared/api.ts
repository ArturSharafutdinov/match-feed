/**
 * The shapes of the web API, written once for both sides: the server annotates
 * what it returns with them and the web app what it receives, so a change on one
 * side that the other does not follow fails the type check.
 *
 * Types only: nothing here exists at run time. The export API for consumers is
 * separate and described in docs/consumer-contract.md.
 */

export type Locale = 'en' | 'ru';
export type DeliveryMode = 'instant' | 'digest' | 'silent';
export type KeywordKind = 'include' | 'require' | 'exclude';
export type SourceStatus = 'pending' | 'ok' | 'needs_join' | 'error';
export type SourceKind = 'channel' | 'supergroup';

export interface Me {
  id: number;
  name: string | null;
  isAdmin: boolean;
  telegramLinked: boolean;
  locale: Locale;
  /** The experimental export API and history loading are switched on. */
  exportApi: boolean;
  /** A public demo: the server refuses every change. */
  readOnly: boolean;
}

export interface LoginCode {
  code: string;
  expiresAt: number;
  /** Proves to the server that the poll comes from the browser that got the code. */
  secret: string;
  botUsername: string | null;
}

export interface Invite {
  code: string;
  expires_at: number;
  used_by: number | null;
  link: string | null;
}

export interface Subscription {
  id: number;
  name: string;
  enabled: number;
  poll_interval_sec: number;
  delivery_mode: DeliveryMode;
  digest_interval_min: number;
  quiet_hours: string | null;
  dedup_window_hours: number;
  retention_days: number;
  /** Last time it was turned back on; older matches are not collected. */
  resumed_at: number | null;
  /**
   * 1: the user owns the subscription. 0: the user is a member of someone else’s,
   * can read the feed, sources and keywords, and edits only their own notifications.
   */
  is_own: number;
  /** Owner of someone else’s subscription; null for your own. */
  owner_name: string | null;
  /**
   * For a member, `enabled`, the delivery mode and quiet hours are personal settings.
   * This flag says whether the owner has paused the subscription.
   */
  paused_by_owner: number;
  /** How many people use your subscription as members. */
  member_count: number;
  /** Days of history to load from new sources for consumer services; 0 loads none. */
  backfill_days: number;
}

/** A subscription in the list, which also carries the viewer’s unread count. */
export interface ListedSubscription extends Subscription {
  unread: number;
}

/** A source with the settings of its link to one subscription. */
export interface Source {
  id: number;
  /** Id of the link to the subscription; settings and unlinking use it. */
  binding_id: number;
  subscription_id: number;
  source_id: number;
  input: string;
  username: string | null;
  title: string | null;
  kind: SourceKind | null;
  enabled: number;
  status: SourceStatus;
  last_error: string | null;
  last_checked_at: number | null;
  use_own_keywords_only: number;
  catch_up_pending: number;
}

/** A known source and the subscriptions that already use it. */
export interface KnownSource {
  id: number;
  input: string;
  username: string | null;
  title: string | null;
  status: SourceStatus;
  subscription_names: string;
}

export interface Keyword {
  id: number;
  subscription_id: number;
  source_id: number | null;
  term: string;
  kind: KeywordKind;
}

/** Why a term from a bulk list was not added. */
export type BulkSkipReason = 'duplicate' | 'too_long' | 'only_punctuation';

export interface BulkKeywordsResult {
  added: Keyword[];
  skipped: Array<{ kind: KeywordKind; term: string; reason: BulkSkipReason }>;
}

export interface Match {
  id: number;
  subscription_id: number;
  source_id: number;
  text: string;
  message_date: number;
  link: string;
  matched_terms: string;
  sender_title: string | null;
  has_media: number;
  is_read: number;
  source_title: string | null;
  source_username: string | null;
  subscription_name: string;
  duplicate_count: number;
}

export interface MatchPage {
  items: Match[];
  nextCursor: string | null;
}

export interface Stats {
  unreadBySubscription: Record<number, number>;
  unreadTotal: number;
  floodWaitUntil: number | null;
  hasSession: boolean;
}

export interface TestHit {
  messageId: number;
  text: string;
  link: string;
  terms: string[];
}

export interface SourceSet {
  id: number;
  name: string;
  source_count: number;
  /** How many of **your** subscriptions use the set. */
  subscription_count: number;
  /** Shared: visible to every user. */
  is_shared: number;
  /** 0: someone else’s set, which can only be read and attached. */
  is_own: number;
  owner_name: string | null;
  /** Your shared sets only: how many other people’s subscriptions use it. */
  used_by_others: number;
}

/** A member of your subscription: someone with read access. */
export interface Member {
  user_id: number;
  name: string | null;
  joined_at: number;
}

/** A user who can be added to a subscription. */
export interface DirectoryUser {
  id: number;
  name: string | null;
}

/** An external service that pulls a subscription’s posts with a token. */
export interface Consumer {
  id: number;
  name: string;
  /** Posts the service has not acknowledged yet. */
  lag: number;
  created_at: number;
  last_seen_at: number | null;
  revoked_at: number | null;
  /** Not revoked and seen within a month. A forgotten token does not block cleanup. */
  active: boolean;
}

/** History backfill summary: sources needed, done, in progress and failed. */
export interface BackfillProgress {
  total: number;
  done: number;
  active: number;
  failed: number;
}

/** What the live stream sends: a reason to reload, not the data itself. */
export type FeedEvent =
  /** `notify` tells “just refresh the feed” from “show a notification”. */
  | { type: 'new-match'; subscriptionId: number; matchId: number; notify: boolean }
  | { type: 'digest'; subscriptionId: number; count: number; matchIds: number[] }
  | { type: 'source-status'; sourceId: number; status: string }
  | { type: 'flood-wait'; until: number | null }
  | { type: 'throttled'; subscriptionId: number }
  /** The viewer marked a match as read (or unread) outside the web app. */
  | { type: 'read-changed'; subscriptionId: number }
  /** A subscription was turned on or off outside the web app, e.g. in the bot. */
  | { type: 'subscription-changed'; subscriptionId: number };
