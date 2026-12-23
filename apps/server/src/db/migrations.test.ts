import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { migrations } from './migrations.js';
import { runMigrations } from './index.js';

/**
 * The schema is built by applying migrations in order, and the version number is
 * their count. A hole in the array shifts the numbering, and the next migration
 * added silently does not run. This has happened once.
 */
describe('list of migrations', () => {
  it('has no holes', () => {
    expect(migrations.filter((m) => typeof m?.sql === 'string' && m.sql.trim())).toHaveLength(
      migrations.length,
    );
  });

  /**
   * With legacy_alter_table, renaming a table does not rewrite references in
   * child tables, and their foreign keys point at a name that is gone. The data
   * still looks intact, so it is the schema that has to be checked.
   */
  it('leaves no dangling foreign keys', () => {
    const db = applyAll();
    expect(db.pragma('foreign_key_check')).toEqual([]);

    const parents = (table: string) =>
      (db.pragma(`foreign_key_list(${table})`) as { table: string }[]).map((fk) => fk.table);

    for (const child of ['subscription_sources', 'keywords', 'matches']) {
      expect(parents(child)).toContain('subscriptions');
      expect(parents(child)).not.toContain('search_groups');
    }
  });

  it('survives renaming search groups to subscriptions with data in place', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db, 4);

    // Before migration 005 the table and columns have their old names.
    db.exec(`
      INSERT INTO search_groups (id, user_id, name, created_at) VALUES (7, 1, 'MacBook', 0);
      INSERT INTO sources (id, input, username, created_at) VALUES (3, 't.me/a', 'a', 0);
      INSERT INTO group_sources (search_group_id, source_id, created_at) VALUES (7, 3, 0);
      INSERT INTO keywords (search_group_id, source_id, term, kind, created_at)
        VALUES (7, NULL, 'macbook', 'include', 0);
      INSERT INTO matches (search_group_id, source_id, tg_message_id, text, text_hash,
                           message_date, link, created_at)
        VALUES (7, 3, 1, 'продам macbook', 'h', 0, 'https://t.me/a/1', 0);
    `);

    runMigrations(db);

    expect(db.prepare('SELECT name FROM subscriptions WHERE id = 7').get()).toEqual({
      name: 'MacBook',
    });
    expect(db.prepare('SELECT subscription_id AS s FROM keywords').all()).toEqual([{ s: 7 }]);
    expect(db.prepare('SELECT subscription_id AS s FROM matches').all()).toEqual([{ s: 7 }]);
    expect(db.prepare('SELECT subscription_id AS s FROM subscription_sources').all()).toEqual([
      { s: 7 },
    ]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('applies to an empty database as a whole', () => {
    const db = applyAll();
    expect(db.pragma('user_version', { simple: true })).toBe(migrations.length);

    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
        name: string;
      }[]
    ).map((row) => row.name);

    expect(tables).toEqual(
      expect.arrayContaining([
        'subscriptions',
        'sources',
        'subscription_sources',
        'keywords',
        'matches',
      ]),
    );
  });

  it('binds a search group to the owner', () => {
    const db = applyAll();
    const columns = (
      db.prepare('PRAGMA table_info(subscriptions)').all() as { name: string }[]
    ).map((c) => c.name);
    expect(columns).toContain('user_id');

    // The migration creates a placeholder record so that groups already set up are
    // not orphaned: the first person to sign in through the bot claims it.
    expect(db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT telegram_user_id AS t FROM users WHERE id = 1').get()).toEqual({
      t: null,
    });
  });

  it('leaves a source not bound to a group, with the link in its own table', () => {
    const db = applyAll();
    const columns = (name: string) =>
      (db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((c) => c.name);

    expect(columns('sources')).not.toContain('subscription_id');
    expect(columns('subscription_sources')).toEqual(
      expect.arrayContaining(['subscription_id', 'source_id', 'enabled', 'use_own_keywords_only']),
    );
  });

  it('allows one message in several groups, but not twice in one', () => {
    const db = applyAll();
    db.exec(`
      INSERT INTO subscriptions (id, user_id, name, created_at) VALUES (1, 1, 'A', 0), (2, 1, 'B', 0);
      INSERT INTO sources (id, input, created_at) VALUES (1, 't.me/x', 0);
    `);

    const insert = (groupId: number) =>
      db
        .prepare(
          `INSERT INTO matches (subscription_id, source_id, tg_message_id, text, text_hash,
                                message_date, link, created_at)
           VALUES (?, 1, 100, 'текст', 'h', 0, 'https://t.me/x/100', 0)`,
        )
        .run(groupId);

    expect(() => insert(1)).not.toThrow();
    expect(() => insert(2)).not.toThrow();
    expect(() => insert(1)).toThrow(/UNIQUE/);
  });

  it('loses no data when moving to shared sources', () => {
    // Bring the database to the “before” state, fill it with old data and finish
    // with the latest migration, using the real mechanism rather than a copy.
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db, 2);

    db.exec(`
      INSERT INTO search_groups (id, name, created_at) VALUES (1, 'Gaming console', 0);
      INSERT INTO sources (id, search_group_id, input, username, status, created_at)
        VALUES (1, 1, 't.me/baraholka', 'baraholka', 'ok', 0);
      INSERT INTO keywords (id, search_group_id, source_id, term, kind, created_at)
        VALUES (1, 1, NULL, 'PS5', 'include', 0), (2, 1, 1, 'стилбук', 'include', 0);
      INSERT INTO matches (search_group_id, source_id, tg_message_id, text, text_hash,
                           message_date, link, created_at)
        VALUES (1, 1, 5, 'продам PS5', 'h', 0, 'https://t.me/baraholka/5', 0);
    `);

    runMigrations(db);

    expect(db.prepare('SELECT COUNT(*) AS n FROM keywords').get()).toEqual({ n: 2 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM matches').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT username FROM sources WHERE id = 1').get()).toEqual({
      username: 'baraholka',
    });
    expect(db.prepare('SELECT subscription_id, source_id FROM subscription_sources').all()).toEqual(
      [{ subscription_id: 1, source_id: 1 }],
    );
    // The full-text index is rebuilt and still finds things.
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM matches_fts WHERE matches_fts MATCH 'ps5'").get(),
    ).toEqual({ n: 1 });
  });
});

function applyAll(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  return db;
}

describe('source ids', () => {
  const add = (db: Database.Database, input: string) =>
    Number(
      db.prepare('INSERT INTO sources (input, created_at) VALUES (?, 0)').run(input)
        .lastInsertRowid,
    );

  // Consumers of the export API tell posts apart by (source id, message id).
  it('are never given out twice', () => {
    const db = applyAll();
    add(db, 'first');
    const second = add(db, 'second');

    db.prepare('DELETE FROM sources WHERE id = ?').run(second);

    expect(add(db, 'third')).toBeGreaterThan(second);
  });

  it('survive the upgrade together with everything that refers to them', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db, 12);
    db.exec(`
      INSERT INTO users (id, created_at) VALUES (9, 0);
      INSERT INTO subscriptions (id, user_id, name, created_at) VALUES (1, 9, 'Jobs', 0);
      INSERT INTO sources (id, input, username, created_at) VALUES (7, 't.me/a', 'a', 0);
      INSERT INTO subscription_sources (subscription_id, source_id, created_at) VALUES (1, 7, 0);
    `);

    runMigrations(db);

    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.prepare('SELECT id, username FROM sources').all()).toEqual([
      { id: 7, username: 'a' },
    ]);
    expect(db.prepare('SELECT source_id FROM subscription_sources').all()).toEqual([
      { source_id: 7 },
    ]);
    expect(add(db, 'next')).toBe(8);
  });
});
