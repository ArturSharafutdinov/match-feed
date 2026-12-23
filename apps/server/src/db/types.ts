export type DeliveryMode = 'instant' | 'digest' | 'silent';
export type SourceStatus = 'pending' | 'ok' | 'needs_join' | 'error';
export type SourceKind = 'channel' | 'supergroup';
type KeywordKind = 'include' | 'require' | 'exclude';
/** Ход стартовой выгрузки истории для связи подписки с источником. */
type BackfillState = 'none' | 'pending' | 'running' | 'done' | 'failed';
/** Откуда пост: из обычного опроса или из стартовой выгрузки истории. */
export type MatchOrigin = 'live' | 'backfill';

export interface QuietHours {
  /** Час начала тишины, 0–23. */
  from: number;
  /** Час окончания тишины, 0–23. Окно может пересекать полночь. */
  to: number;
}

export interface UserRow {
  id: number;
  /** NULL у записи-заглушки, пока её не занял первый вошедший через бота. */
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
   * Момент последнего включения после паузы. Сообщения старше него не считаются
   * совпадениями: возобновление означает «ловим новое», а не «разгребаем архив».
   * NULL — подписка ни разу не выключалась.
   */
  resumed_at: number | null;
  /** Глубина стартовой выгрузки для новых источников подписки; 0 — без выгрузки. */
  backfill_days: number;
  /** Наибольший id, удалённый чисткой: по нему потребитель узнаёт о потерянных постах. */
  purged_through_id: number;
  created_at: number;
}

/**
 * Источник — одна телеграм-группа или канал. Общий для всех групп поиска:
 * канал, добавленный в три группы, читается один раз за тик, а найденное
 * прогоняется через правила каждой группы отдельно.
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

/** Связь источника с группой поиска и настройки, специфичные для этой пары. */
interface SubscriptionSourceRow {
  id: number;
  subscription_id: number;
  source_id: number;
  enabled: number;
  use_own_keywords_only: number;
  /** Источник только что привязан к группе — прогнать по нему свежую историю. */
  backfill_pending: number;
  backfill_state: BackfillState;
  /** Последний прочитанный id: следующая страница начинается после него. */
  backfill_min_id: number;
  /** Курсор источника на старте выгрузки: выше читает обычный опрос. */
  backfill_upper_id: number;
  backfill_loaded: number;
  /** Дата последнего загруженного сообщения, unix-секунды. */
  backfill_reached: number | null;
  backfill_error: string | null;
  created_at: number;
}

/** Источник вместе с настройками его связи с конкретной группой поиска. */
export interface BoundSource extends SourceRow, Omit<SubscriptionSourceRow, 'id' | 'created_at'> {
  /** id связи, а не источника — нужен для отвязки. */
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
  /** id последнего подтверждённого потребителем поста. */
  cursor: number;
  created_at: number;
  last_seen_at: number | null;
  revoked_at: number | null;
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}
