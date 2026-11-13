import { deleteState, getState, setState } from '../db/index.js';
import { nowSec } from '../db/types.js';

/**
 * Темп стартовой выгрузки истории.
 *
 * Общая очередь (queue.ts) уже ставит паузу в 1,5–3 с между любыми запросами к
 * Telegram. Для выгрузки этого мало: она читает сотни страниц подряд и должна
 * быть заметно медленнее живого опроса. Здесь три независимых предохранителя:
 *
 * 1. Пауза между шагами выгрузки поверх паузы очереди.
 * 2. Лимит запросов выгрузки в час.
 * 3. Остывание после FLOOD_WAIT: ждём назначенный Telegram срок целиком (общая
 *    очередь режет его часом) и ещё некоторое время, а при повторных срывах за
 *    сутки пауза растёт. Возвращаться на прежний темп сразу после срыва значит
 *    нарываться на следующий, уже более долгий.
 *
 * Состояние хранится в базе: после перезапуска выгрузка не должна забыть, что
 * Telegram только что просил её не торопиться.
 */

export interface PaceSettings {
  /** Пауза между шагами выгрузки поверх паузы очереди, мс. */
  gapMs: number;
  /** Случайная добавка к паузе, мс. */
  jitterMs: number;
  /** Сколько запросов выгрузка может сделать за час. */
  hourlyLimit: number;
  /** Остывание после первого срыва за сутки, с. Каждый следующий удваивает его. */
  cooldownSec: number;
  /** Потолок остывания, с. */
  maxCooldownSec: number;
}

const DEFAULTS: PaceSettings = {
  gapMs: 10_000,
  jitterMs: 4_000,
  hourlyLimit: 300,
  cooldownSec: 15 * 60,
  maxCooldownSec: 4 * 60 * 60,
};

const HOLD_KEY = 'backfill_hold_until';
const FLOODS_KEY = 'backfill_floods';
const WINDOW_KEY = 'backfill_window';

const HOUR_SEC = 60 * 60;
/** Срывы старше суток не считаются повторными. */
const FLOOD_MEMORY_SEC = 24 * 60 * 60;
/** Хранить больше записей незачем: остывание давно упёрлось в потолок. */
const FLOOD_LOG_SIZE = 20;

let settings: PaceSettings = { ...DEFAULTS };
/** Когда можно делать следующий шаг; в памяти: после перезапуска ждать нечего. */
let stepDueAt = 0;

export type PauseReason = 'flood' | 'limit';

export interface Pause {
  reason: PauseReason;
  /** Unix-время, когда выгрузка может продолжиться. */
  until: number;
}

export function getPaceSettings(): PaceSettings {
  return { ...settings };
}

/** Меняет параметры темпа. Нужна тестам; в работе значения берутся по умолчанию. */
export function configureBackfillPace(patch: Partial<PaceSettings>): void {
  settings = { ...settings, ...patch };
}

/** Возвращает настройки по умолчанию и стирает сохранённое состояние. */
export function resetBackfillPace(): void {
  settings = { ...DEFAULTS };
  stepDueAt = 0;
  deleteState(HOLD_KEY);
  deleteState(FLOODS_KEY);
  deleteState(WINDOW_KEY);
}

/**
 * Telegram потребовал паузу: выгрузка молчит `seconds` целиком плюс остывание.
 * Возвращает время, до которого выгрузка приостановлена. Более длинную паузу
 * короткий срыв не сокращает.
 */
export function holdAfterFlood(seconds: number, now: number = nowSec()): number {
  const floods = [...recentFloods(now), now].slice(-FLOOD_LOG_SIZE);
  setState(FLOODS_KEY, JSON.stringify(floods));

  const cooldown = Math.min(
    settings.cooldownSec * 2 ** (floods.length - 1),
    settings.maxCooldownSec,
  );
  const until = Math.max(readHold(now) ?? 0, now + Math.max(0, Math.ceil(seconds)) + cooldown);
  setState(HOLD_KEY, String(until));
  return until;
}

/** Пауза, которая сейчас не даёт выгрузке идти; `null` — можно работать. */
export function currentPause(now: number = nowSec()): Pause | null {
  const hold = readHold(now);
  if (hold !== null) return { reason: 'flood', until: hold };

  const window = readWindow(now);
  if (window && window.used >= settings.hourlyLimit) {
    return { reason: 'limit', until: window.start + HOUR_SEC };
  }
  return null;
}

/** Записывает запросы, которые выгрузка собирается сделать. */
export function spendRequests(count: number, now: number = nowSec()): void {
  const window = readWindow(now);
  const next = window
    ? { start: window.start, used: window.used + count }
    : { start: now, used: count };
  setState(WINDOW_KEY, JSON.stringify(next));
}

/** Сколько мс осталось до следующего шага; 0 — можно идти. */
export function msUntilNextStep(nowMs: number = Date.now()): number {
  return Math.max(0, stepDueAt - nowMs);
}

/** Шаг закончен: следующий не раньше, чем через паузу со случайной добавкой. */
export function markStepDone(nowMs: number = Date.now()): void {
  stepDueAt = nowMs + settings.gapMs + Math.random() * settings.jitterMs;
}

function recentFloods(now: number): number[] {
  const parsed = parseJson(getState(FLOODS_KEY));
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (value): value is number => typeof value === 'number' && now - value < FLOOD_MEMORY_SEC,
  );
}

function readHold(now: number): number | null {
  const raw = getState(HOLD_KEY);
  if (!raw) return null;
  const until = Number(raw);
  if (!Number.isFinite(until) || until <= now) {
    deleteState(HOLD_KEY);
    return null;
  }
  return until;
}

/** Окно часа с запросами; истёкшее окно не существует. */
function readWindow(now: number): { start: number; used: number } | null {
  const parsed = parseJson(getState(WINDOW_KEY)) as { start?: unknown; used?: unknown } | null;
  if (!parsed || typeof parsed.start !== 'number' || typeof parsed.used !== 'number') return null;
  if (now - parsed.start >= HOUR_SEC) return null;
  return { start: parsed.start, used: parsed.used };
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
