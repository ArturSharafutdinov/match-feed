import { getLocale, type Locale } from './i18n/locale';

import type {
  BackfillProgress,
  BulkKeywordsResult,
  BulkSkipReason,
  Consumer,
  DeliveryMode,
  DirectoryUser,
  Invite,
  Keyword,
  KeywordKind,
  KnownSource,
  LoginCode,
  Match,
  MatchPage,
  Me,
  Member,
  Source,
  SourceSet,
  SourceStatus,
  Stats,
  TestHit,
  ListedSubscription,
} from '../../../shared/api';

type Subscription = ListedSubscription;

export type {
  BackfillProgress,
  BulkKeywordsResult,
  BulkSkipReason,
  Consumer,
  DeliveryMode,
  DirectoryUser,
  Invite,
  Keyword,
  KeywordKind,
  KnownSource,
  LoginCode,
  Match,
  MatchPage,
  Me,
  Member,
  Source,
  SourceSet,
  SourceStatus,
  Stats,
  TestHit,
  Subscription,
};

/** Fired on a refusal, so that a demo can say why a button did nothing. */
export const REFUSED_EVENT = 'mf:refused';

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

class ApiError extends Error {}
export class UnauthorizedError extends ApiError {}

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
    if (response.status === 403) window.dispatchEvent(new Event(REFUSED_EVENT));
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
