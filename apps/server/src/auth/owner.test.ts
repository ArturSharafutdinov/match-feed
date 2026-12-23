import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getConfig } from '../config.js';
import { getDb } from '../db/index.js';
import { ownershipWarning, resolveUser } from './users.js';

const identity = (telegramUserId: string) => ({
  telegramUserId,
  telegramChatId: telegramUserId,
  displayName: null,
});

/** A fresh install: only the unclaimed owner record left by the migration. */
beforeEach(() => {
  const db = getDb();
  db.exec('DELETE FROM sessions; DELETE FROM users;');
  db.prepare('INSERT INTO users (id, is_admin, created_at) VALUES (1, 1, 0)').run();
  getConfig().OWNER_TELEGRAM_ID = '';
});

afterEach(() => {
  getConfig().OWNER_TELEGRAM_ID = '';
});

describe('OWNER_TELEGRAM_ID', () => {
  it('when unset, the first person becomes owner and startup warns about it', () => {
    expect(ownershipWarning()).toContain('OWNER_TELEGRAM_ID');

    expect(resolveUser(identity('111'))).toMatchObject({ id: 1, is_admin: 1 });
    expect(ownershipWarning()).toBeNull();
  });

  it('when set, nobody else can claim ownership', () => {
    getConfig().OWNER_TELEGRAM_ID = '222';

    expect(ownershipWarning()).toBeNull();
    expect(resolveUser(identity('111'))).toBeNull();
    expect(resolveUser(identity('222'))).toMatchObject({
      id: 1,
      is_admin: 1,
      telegram_user_id: '222',
    });
  });

  it('does not touch an install that already has an owner', () => {
    resolveUser(identity('111'));
    getConfig().OWNER_TELEGRAM_ID = '222';

    expect(resolveUser(identity('111'))).toMatchObject({ id: 1, is_admin: 1 });
    expect(resolveUser(identity('222'))).toBeNull();
  });
});
