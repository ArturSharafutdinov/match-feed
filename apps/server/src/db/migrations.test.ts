import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { migrations } from './migrations.js';
import { runMigrations } from './index.js';

/**
 * Схема собирается последовательным применением миграций, а номер версии — это
 * их количество. Пустая позиция в массиве сдвигает нумерацию, и следующая
 * добавленная миграция тихо не применяется. Один раз это уже случилось.
 */
describe('список миграций', () => {
  it('не содержит пустых позиций', () => {
    expect(migrations.filter((m) => typeof m?.sql === 'string' && m.sql.trim())).toHaveLength(
      migrations.length,
    );
  });

  /**
   * При legacy_alter_table переименование таблицы не переписывает ссылки в
   * дочерних таблицах, и внешние ключи остаются висеть на исчезнувшем имени.
   * Данные при этом выглядят целыми, поэтому проверять нужно именно схему.
   */
  it('не оставляет висячих внешних ключей', () => {
    const db = applyAll();
    expect(db.pragma('foreign_key_check')).toEqual([]);

    const parents = (table: string) =>
      (db.pragma(`foreign_key_list(${table})`) as { table: string }[]).map((fk) => fk.table);

    for (const child of ['subscription_sources', 'keywords', 'matches']) {
      expect(parents(child)).toContain('subscriptions');
      expect(parents(child)).not.toContain('search_groups');
    }
  });

  it('переживает переименование группы поиска в подписку с данными', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db, 4);

    // До пятой миграции таблица и колонки называются по-старому.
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

  it('применяется на пустой базе целиком', () => {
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

  it('привязывает группу поиска к владельцу', () => {
    const db = applyAll();
    const columns = (
      db.prepare('PRAGMA table_info(subscriptions)').all() as { name: string }[]
    ).map((c) => c.name);
    expect(columns).toContain('user_id');

    // Миграция создаёт запись-заглушку, чтобы уже настроенные группы поиска
    // не осиротели: первый вошедший через бота займёт её.
    expect(db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT telegram_user_id AS t FROM users WHERE id = 1').get()).toEqual({
      t: null,
    });
  });

  it('оставляет источник без привязки к группе, а связь — в отдельной таблице', () => {
    const db = applyAll();
    const columns = (name: string) =>
      (db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((c) => c.name);

    expect(columns('sources')).not.toContain('subscription_id');
    expect(columns('subscription_sources')).toEqual(
      expect.arrayContaining(['subscription_id', 'source_id', 'enabled', 'use_own_keywords_only']),
    );
  });

  it('разрешает одно сообщение в нескольких группах поиска, но не дважды в одной', () => {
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

  it('не теряет данные при переезде на общие источники', () => {
    // Доводим базу до состояния «до переезда», наполняем старыми данными и
    // догоняем последней миграцией — настоящим механизмом, а не его копией.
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
    // Полнотекстовый индекс пересобран и продолжает искать.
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
