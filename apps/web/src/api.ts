export type DeliveryMode = 'instant' | 'digest' | 'silent';
export type KeywordKind = 'include' | 'require' | 'exclude';
export type SourceStatus = 'pending' | 'ok' | 'needs_join' | 'error';

export interface SearchGroup {
  id: number;
  name: string;
  enabled: number;
  poll_interval_sec: number;
  delivery_mode: DeliveryMode;
  digest_interval_min: number;
  quiet_hours: string | null;
  dedup_window_hours: number;
  retention_days: number;
  unread: number;
}

/** Источник вместе с настройками его связи с конкретной группой поиска. */
export interface Source {
  id: number;
  /** id связи с группой поиска — им адресуются настройки и отвязка. */
  binding_id: number;
  search_group_id: number;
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

/** Известный источник и перечень групп поиска, где он уже используется. */
export interface KnownSource {
  id: number;
  input: string;
  username: string | null;
  title: string | null;
  status: SourceStatus;
  group_names: string;
}

export interface Keyword {
  id: number;
  search_group_id: number;
  source_id: number | null;
  term: string;
  kind: KeywordKind;
}

export interface Match {
  id: number;
  search_group_id: number;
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
  group_name: string;
  duplicate_count: number;
}

export interface MatchPage {
  items: Match[];
  nextCursor: number | null;
}

export interface Stats {
  unreadByGroup: Record<number, number>;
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

export class ApiError extends Error {}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });

  if (!response.ok) {
    // Сервер отвечает понятным текстом ошибки — показываем его как есть.
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? `Ошибка запроса (${response.status})`);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

export const api = {
  groups: () => request<SearchGroup[]>('/api/search-groups'),
  createGroup: (name: string) =>
    request<SearchGroup>('/api/search-groups', { method: 'POST', ...json({ name }) }),
  updateGroup: (id: number, patch: Partial<SearchGroup> & { quiet_hours?: unknown }) =>
    request<SearchGroup>(`/api/search-groups/${id}`, { method: 'PATCH', ...json(patch) }),
  deleteGroup: (id: number) => request<void>(`/api/search-groups/${id}`, { method: 'DELETE' }),

  sources: (groupId: number) => request<Source[]>(`/api/search-groups/${groupId}/sources`),
  allSources: () => request<KnownSource[]>('/api/sources'),
  addSource: (groupId: number, input: string) =>
    request<Source>(`/api/search-groups/${groupId}/sources`, { method: 'POST', ...json({ input }) }),
  /** Привязывает к группе поиска источник, уже заведённый в другой группе. */
  linkSource: (groupId: number, sourceId: number) =>
    request<Source>(`/api/search-groups/${groupId}/sources`, {
      method: 'POST',
      ...json({ source_id: sourceId }),
    }),
  updateBinding: (bindingId: number, patch: { enabled?: boolean; use_own_keywords_only?: boolean }) =>
    request<Source>(`/api/bindings/${bindingId}`, { method: 'PATCH', ...json(patch) }),
  unlinkSource: (bindingId: number) => request<void>(`/api/bindings/${bindingId}`, { method: 'DELETE' }),
  resolveSource: (id: number) => request<Source>(`/api/sources/${id}/resolve`, { method: 'POST' }),
  testSource: (bindingId: number) =>
    request<{ hits: TestHit[] }>(`/api/bindings/${bindingId}/test`, { method: 'POST' }),
  checkNow: (id: number) => request<unknown>(`/api/sources/${id}/check-now`, { method: 'POST' }),

  keywords: (groupId: number) => request<Keyword[]>(`/api/search-groups/${groupId}/keywords`),
  addKeyword: (groupId: number, body: { term: string; kind: KeywordKind; source_id?: number | null }) =>
    request<Keyword>(`/api/search-groups/${groupId}/keywords`, { method: 'POST', ...json(body) }),
  deleteKeyword: (id: number) => request<void>(`/api/keywords/${id}`, { method: 'DELETE' }),

  matches: (params: Record<string, string | number | undefined>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') query.set(key, String(value));
    }
    return request<MatchPage>(`/api/matches?${query.toString()}`);
  },
  duplicates: (matchId: number) => request<Match[]>(`/api/matches/${matchId}/duplicates`),
  markRead: (id: number) => request<void>(`/api/matches/${id}/read`, { method: 'POST' }),
  readAll: (groupId?: number) =>
    request<{ updated: number }>(
      `/api/matches/read-all${groupId ? `?groupId=${groupId}` : ''}`,
      { method: 'POST' },
    ),
  stats: () => request<Stats>('/api/stats'),
};
