import { beforeEach, describe, expect, it } from 'vitest';
import { deleteState, getState } from '../db/index.js';
import { nowSec } from '../db/types.js';
import {
  configureBackfillPace,
  currentPause,
  getPaceSettings,
  holdAfterFlood,
  markStepDone,
  msUntilNextStep,
  resetBackfillPace,
  spendRequests,
} from './backfillPace.js';
import { enqueue, floodWaitUntil, FloodWaitPause } from './queue.js';

const MIN = 60;
const HOUR = 3600;
const DAY = 24 * HOUR;

beforeEach(() => {
  resetBackfillPace();
  // Глобальная пауза очереди живёт в той же базе: снимаем, чтобы тесты не влияли друг на друга.
  deleteState('flood_wait_until');
});

describe('пауза после FLOOD_WAIT', () => {
  it('выдерживает срок целиком и ещё 15 минут остывания', () => {
    const now = nowSec();
    expect(holdAfterFlood(120, now)).toBe(now + 120 + 15 * MIN);
    expect(currentPause(now + 1)).toEqual({ reason: 'flood', until: now + 120 + 15 * MIN });
  });

  it('срок дольше часа не режется: общая очередь режет его до часа, выгрузка нет', () => {
    const now = nowSec();
    const until = holdAfterFlood(6 * HOUR, now);
    expect(until).toBe(now + 6 * HOUR + 15 * MIN);
  });

  it('повторный срыв за сутки удваивает остывание', () => {
    const now = nowSec();
    expect(holdAfterFlood(10, now)).toBe(now + 10 + 15 * MIN);
    expect(holdAfterFlood(10, now + 1000)).toBe(now + 1000 + 10 + 30 * MIN);
    expect(holdAfterFlood(10, now + 2000)).toBe(now + 2000 + 10 + 60 * MIN);
  });

  it('остывание упирается в потолок в 4 часа', () => {
    const now = nowSec();
    let until = 0;
    for (let i = 0; i < 8; i++) until = holdAfterFlood(0, now + i);
    expect(until).toBe(now + 7 + 4 * HOUR);
  });

  it('срывы старше суток повторными не считаются', () => {
    const now = nowSec();
    holdAfterFlood(10, now - DAY - 5);
    expect(holdAfterFlood(10, now)).toBe(now + 10 + 15 * MIN);
  });

  it('короткий срыв не сокращает уже назначенную длинную паузу', () => {
    const now = nowSec();
    const long = holdAfterFlood(5 * HOUR, now);
    expect(holdAfterFlood(1, now + 10)).toBe(long);
    expect(currentPause(now + 20)?.until).toBe(long);
  });

  it('после срока выгрузка снова может идти', () => {
    const now = nowSec();
    const until = holdAfterFlood(30, now);
    expect(currentPause(until - 1)).not.toBeNull();
    expect(currentPause(until)).toBeNull();
  });

  it('пауза переживает перезапуск: она лежит в базе, а не в памяти', () => {
    holdAfterFlood(300);
    expect(Number(getState('backfill_hold_until'))).toBeGreaterThan(nowSec());
  });

  it('срыв в общей очереди сам останавливает выгрузку', async () => {
    const before = nowSec();
    await expect(
      enqueue(async () => {
        throw new Error('FLOOD_WAIT_7200');
      }),
    ).rejects.toBeInstanceOf(FloodWaitPause);

    // Выгрузка ждёт срок целиком и остывание…
    const hold = currentPause();
    expect(hold?.reason).toBe('flood');
    expect(hold!.until).toBeGreaterThanOrEqual(before + 7200 + 15 * MIN);
    // …а общая очередь, как и прежде, не больше часа.
    expect(floodWaitUntil()!).toBeLessThanOrEqual(nowSec() + HOUR + 5);
  });
});

describe('лимит запросов в час', () => {
  it('до лимита выгрузка идёт, на лимите встаёт до конца окна', () => {
    configureBackfillPace({ hourlyLimit: 5 });
    const now = nowSec();

    spendRequests(4, now);
    expect(currentPause(now)).toBeNull();

    spendRequests(1, now + 60);
    expect(currentPause(now + 60)).toEqual({ reason: 'limit', until: now + HOUR });
  });

  it('окно отсчитывается от первого запроса и после часа обнуляется', () => {
    configureBackfillPace({ hourlyLimit: 3 });
    const now = nowSec();

    spendRequests(3, now);
    expect(currentPause(now + HOUR - 1)?.reason).toBe('limit');
    expect(currentPause(now + HOUR)).toBeNull();

    // Новое окно начинается с нуля, а не с хвоста старого.
    spendRequests(2, now + HOUR);
    expect(currentPause(now + HOUR + 1)).toBeNull();
    spendRequests(1, now + HOUR + 2);
    expect(currentPause(now + HOUR + 2)).toEqual({ reason: 'limit', until: now + 2 * HOUR });
  });

  it('по умолчанию лимит — 300 запросов в час', () => {
    expect(getPaceSettings().hourlyLimit).toBe(300);
  });

  it('паузу от срыва лимит не перекрывает: она приходит первой', () => {
    configureBackfillPace({ hourlyLimit: 1 });
    const now = nowSec();
    spendRequests(1, now);
    const until = holdAfterFlood(100, now);
    expect(currentPause(now + 1)).toEqual({ reason: 'flood', until });
  });
});

describe('пауза между шагами', () => {
  it('после шага следующий не раньше, чем через паузу с добавкой', () => {
    configureBackfillPace({ gapMs: 10_000, jitterMs: 4_000 });
    const t = 1_000_000;

    expect(msUntilNextStep(t)).toBe(0);
    markStepDone(t);

    const wait = msUntilNextStep(t);
    expect(wait).toBeGreaterThanOrEqual(10_000);
    expect(wait).toBeLessThan(14_000);
    expect(msUntilNextStep(t + wait)).toBe(0);
  });

  it('без паузы шаги идут подряд', () => {
    configureBackfillPace({ gapMs: 0, jitterMs: 0 });
    markStepDone(5000);
    expect(msUntilNextStep(5000)).toBe(0);
  });

  it('по умолчанию пауза — 10–14 секунд', () => {
    expect(getPaceSettings()).toMatchObject({ gapMs: 10_000, jitterMs: 4_000 });
  });
});
