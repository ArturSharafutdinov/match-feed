import { getLocale, type Locale } from './i18n/locale';

export type DeliveryMode = 'instant' | 'digest' | 'silent';
export type KeywordKind = 'include' | 'require' | 'exclude';
export type SourceStatus = 'pending' | 'ok' | 'needs_join' | 'error';

const apiText = {
  en: {
    signInRequired: 'Sign in to continue',
    requestFailed: (status: number) => `Request failed (${status})`,
  },
  ru: {
    signInRequired: 'Требуется вход',
    requestFailed: (status: number) => `Ошибка запроса (${status})`,
  },
};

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
  unread: number;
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

/**
 * Fields accepted by the subscription PATCH. Mirrors the server schema rather than
 * `Partial<Subscription>`: `enabled` is stored as a number but sent as a boolean.
 */
export interface SubscriptionPatch {
  name?: string;
  enabled?: boolean;
  poll_interval_sec?: number;
  delivery_mode?: DeliveryMode;
  digest_interval_min?: number;
  quiet_hours?: { from: number; to: number } | null;
  dedup_window_hours?: number;
  retention_days?: number;
  backfill_days?: number;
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
  kind: 'channel' | 'supergroup' | null;
  enabled: number;
  status: SourceStatus;
  last_error: string | null;
  last_checked_at: number | null;
  use_own_keywords_only: number;
  backfill_pending: number;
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

/** Why a term from a bulk list was not added (`routes/keywords.ts`). */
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
  nextCursor: number | null;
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

class ApiError extends Error {}
export class UnauthorizedError extends ApiError {}

export interface Me {
  id: number;
  name: string | null;
  isAdmin: boolean;
  telegramLinked: boolean;
  locale: Locale;
}

export interface LoginCode {
  code: string;
  expiresAt: number;
  /** Proves to the server that the poll comes from the browser that got the code. */
  secret: string;
  botUsername: string | null;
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

/** A user who can be added to a subscription. */
export interface DirectoryUser {
  id: number;
  name: string | null;
}

export interface Invite {
  code: string;
  expires_at: number;
  used_by: number | null;
  link: string | null;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    // The session is a cookie and must be sent with the request.
    credentials: 'include',
    headers: {
      'X-Locale': getLocale(),
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  if (response.status === 401) throw new UnauthorizedError(apiText[getLocale()].signInRequired);

  if (!response.ok) {
    // The server replies with a readable, localized error: show it as is.
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? apiText[getLocale()].requestFailed(response.status));
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

export const api = {
  me: () => request<Me>('/api/auth/me'),
  saveLocale: (locale: Locale) =>
    request<void>('/api/me/locale', { method: 'PUT', ...json({ locale }) }),
  requestLoginCode: () => request<LoginCode>('/api/auth/login-code', { method: 'POST' }),
  pollLogin: ({ code, secret }: LoginCode) =>
    request<{ status: 'pending' | 'ok'; user?: Me }>(`/api/auth/poll?code=${code}`, {
      headers: { 'X-Login-Secret': secret },
    }),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),

  invites: () => request<{ invites: Invite[]; users: Me[] }>('/api/invites'),
  createInvite: () => request<Invite>('/api/invites', { method: 'POST' }),
  revokeInvite: (code: string) => request<void>(`/api/invites/${code}`, { method: 'DELETE' }),

  subscriptions: () => request<Subscription[]>('/api/subscriptions'),
  createSubscription: (name: string) =>
    request<Subscription>('/api/subscriptions', { method: 'POST', ...json({ name }) }),
  updateSubscription: (id: number, patch: SubscriptionPatch) =>
    request<Subscription>(`/api/subscriptions/${id}`, { method: 'PATCH', ...json(patch) }),
  deleteSubscription: (id: number) =>
    request<void>(`/api/subscriptions/${id}`, { method: 'DELETE' }),

  members: (subscriptionId: number) =>
    request<Member[]>(`/api/subscriptions/${subscriptionId}/members`),
  addMember: (subscriptionId: number, userId: number) =>
    request<{ user_id: number; name: string | null }>(
      `/api/subscriptions/${subscriptionId}/members`,
      {
        method: 'POST',
        ...json({ user_id: userId }),
      },
    ),
  removeMember: (subscriptionId: number, userId: number) =>
    request<void>(`/api/subscriptions/${subscriptionId}/members/${userId}`, { method: 'DELETE' }),
  /** A member leaves someone else’s subscription. */
  leaveSubscription: (subscriptionId: number) =>
    request<void>(`/api/subscriptions/${subscriptionId}/membership`, { method: 'DELETE' }),
  users: () => request<DirectoryUser[]>('/api/users'),

  consumers: (subscriptionId: number) =>
    request<{ consumers: Consumer[]; backfill: BackfillProgress }>(
      `/api/subscriptions/${subscriptionId}/consumers`,
    ),
  /** The token is returned once: the server keeps only its hash. */
  createConsumer: (subscriptionId: number, name: string) =>
    request<{ consumer: Consumer; token: string }>(
      `/api/subscriptions/${subscriptionId}/consumers`,
      {
        method: 'POST',
        ...json({ name }),
      },
    ),
  revokeConsumer: (id: number) => request<void>(`/api/consumers/${id}/revoke`, { method: 'POST' }),
  deleteConsumer: (id: number) => request<void>(`/api/consumers/${id}`, { method: 'DELETE' }),
  retryBackfill: (subscriptionId: number) =>
    request<{ queued: number }>(`/api/subscriptions/${subscriptionId}/backfill`, {
      method: 'POST',
    }),

  sources: (subscriptionId: number) =>
    request<Source[]>(`/api/subscriptions/${subscriptionId}/sources`),
  allSources: () => request<KnownSource[]>('/api/sources'),
  addSource: (subscriptionId: number, input: string) =>
    request<Source>(`/api/subscriptions/${subscriptionId}/sources`, {
      method: 'POST',
      ...json({ input }),
    }),
  /** Links a source that another subscription already has. */
  linkSource: (subscriptionId: number, sourceId: number) =>
    request<Source>(`/api/subscriptions/${subscriptionId}/sources`, {
      method: 'POST',
      ...json({ source_id: sourceId }),
    }),
  updateBinding: (
    bindingId: number,
    patch: { enabled?: boolean; use_own_keywords_only?: boolean },
  ) => request<Source>(`/api/bindings/${bindingId}`, { method: 'PATCH', ...json(patch) }),
  unlinkSource: (bindingId: number) =>
    request<void>(`/api/bindings/${bindingId}`, { method: 'DELETE' }),
  resolveSource: (id: number) => request<Source>(`/api/sources/${id}/resolve`, { method: 'POST' }),
  testSource: (bindingId: number) =>
    request<{ hits: TestHit[] }>(`/api/bindings/${bindingId}/test`, { method: 'POST' }),
  checkNow: (id: number) => request<unknown>(`/api/sources/${id}/check-now`, { method: 'POST' }),

  keywords: (subscriptionId: number) =>
    request<Keyword[]>(`/api/subscriptions/${subscriptionId}/keywords`),
  addKeyword: (
    subscriptionId: number,
    body: { term: string; kind: KeywordKind; source_id?: number | null },
  ) =>
    request<Keyword>(`/api/subscriptions/${subscriptionId}/keywords`, {
      method: 'POST',
      ...json(body),
    }),
  addKeywordsBulk: (subscriptionId: number, lists: Record<KeywordKind, string[]>) =>
    request<BulkKeywordsResult>(`/api/subscriptions/${subscriptionId}/keywords/bulk`, {
      method: 'POST',
      ...json(lists),
    }),
  deleteKeyword: (id: number) => request<void>(`/api/keywords/${id}`, { method: 'DELETE' }),

  sourceSets: () => request<SourceSet[]>('/api/source-sets'),
  createSourceSet: (name: string) =>
    request<SourceSet>('/api/source-sets', { method: 'POST', ...json({ name }) }),
  deleteSourceSet: (id: number) => request<void>(`/api/source-sets/${id}`, { method: 'DELETE' }),
  updateSourceSet: (id: number, patch: { name?: string; is_shared?: boolean }) =>
    request<SourceSet>(`/api/source-sets/${id}`, { method: 'PATCH', ...json(patch) }),
  sourcesInSet: (id: number) => request<Source[]>(`/api/source-sets/${id}/sources`),
  addToSet: (setId: number, sourceId: number) =>
    request<Source[]>(`/api/source-sets/${setId}/sources`, {
      method: 'POST',
      ...json({ source_id: sourceId }),
    }),
  removeFromSet: (setId: number, sourceId: number) =>
    request<void>(`/api/source-sets/${setId}/sources/${sourceId}`, { method: 'DELETE' }),

  setsOfSubscription: (id: number) => request<SourceSet[]>(`/api/subscriptions/${id}/source-sets`),
  attachSet: (subscriptionId: number, setId: number) =>
    request<SourceSet[]>(`/api/subscriptions/${subscriptionId}/source-sets`, {
      method: 'POST',
      ...json({ source_set_id: setId }),
    }),
  detachSet: (subscriptionId: number, setId: number) =>
    request<void>(`/api/subscriptions/${subscriptionId}/source-sets/${setId}`, {
      method: 'DELETE',
    }),

  matches: (params: Record<string, string | number | undefined>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') query.set(key, String(value));
    }
    return request<MatchPage>(`/api/matches?${query.toString()}`);
  },
  duplicates: (matchId: number) => request<Match[]>(`/api/matches/${matchId}/duplicates`),
  markRead: (id: number) => request<void>(`/api/matches/${id}/read`, { method: 'POST' }),
  readAll: (subscriptionId?: number) =>
    request<{ updated: number }>(
      `/api/matches/read-all${subscriptionId ? `?subscriptionId=${subscriptionId}` : ''}`,
      {
        method: 'POST',
      },
    ),
  stats: () => request<Stats>('/api/stats'),
};
