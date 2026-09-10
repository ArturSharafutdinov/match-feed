import { beforeEach, describe, expect, it } from 'vitest';
import { getDb, getState, setState } from '../db/index.js';
import { claimOwner, isOwner } from './bot.js';

beforeEach(() => {
  getDb().exec('DELETE FROM app_state;');
});

/**
 * Имена ботов перебираются, поэтому доставка закрепляется за первым, кто
 * отправил /start. Иначе посторонний перехватил бы чужие уведомления.
 */
describe('владелец бота', () => {
  it('первый /start закрепляет чат', () => {
    expect(claimOwner('111')).toBe(true);
    expect(getState('bot_chat_id')).toBe('111');
  });

  it('повторный /start из того же чата не ломает привязку', () => {
    claimOwner('111');
    expect(claimOwner('111')).toBe(true);
    expect(getState('bot_chat_id')).toBe('111');
  });

  it('посторонний не может перехватить доставку', () => {
    claimOwner('111');
    expect(claimOwner('999')).toBe(false);
    expect(getState('bot_chat_id')).toBe('111');
  });

  it('после отключения бот свободен для нового владельца', () => {
    claimOwner('111');
    setState('bot_chat_id', '');
    expect(claimOwner('999')).toBe(true);
  });

  it('isOwner различает свой и чужой чат', () => {
    claimOwner('111');
    expect(isOwner('111')).toBe(true);
    expect(isOwner('999')).toBe(false);
  });
});
