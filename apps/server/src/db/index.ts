import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { dbPath } from '../config.js';
import { migrations } from './migrations.js';

export type DB = Database.Database;

let db: DB | null = null;

export function getDb(): DB {
  if (db) return db;
  const path = dbPath();
  mkdirSync(dirname(path), { recursive: true });
  db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  return db;
}

/** Только для тестов: изолированная база в памяти. */
export function createMemoryDb(): DB {
  const memory = new Database(':memory:');
  memory.pragma('foreign_keys = ON');
  runMigrations(memory);
  return memory;
}

/**
 * Применяет недостающие миграции. `upTo` ограничивает применение первыми N —
 * это нужно тестам, чтобы получить базу в состоянии «до» и проверить переезд
 * данных на настоящем коде, а не на его копии.
 */
export function runMigrations(target: DB, upTo: number = migrations.length): void {
  const target_ = Math.min(upTo, migrations.length);
  const current = target.pragma('user_version', { simple: true }) as number;
  if (current >= target_) return;

  // Миграции пересобирают таблицы через «создать новую → скопировать → переименовать».
  // Проверку внешних ключей на это время снимаем: включённой она запрещает удалять
  // таблицу, на которую ссылаются другие (и внутри транзакции переключаться нельзя).
  const foreignKeysWereOn = target.pragma('foreign_keys', { simple: true }) === 1;
  target.pragma('foreign_keys = OFF');

  try {
    applyMigrations(target, current, target_);
  } finally {
    target.pragma('legacy_alter_table = OFF');
    if (foreignKeysWereOn) target.pragma('foreign_keys = ON');
  }
}

function applyMigrations(target: DB, current: number, upTo: number): void {
  for (let version = current; version < upTo; version++) {
    const migration = migrations[version];
    // Пустая позиция в массиве означала бы, что номера версий разъехались с
    // реальными миграциями, и следующая добавленная тихо не применилась бы.
    if (!migration?.sql) {
      throw new Error(`Миграция ${version + 1} пуста — в списке миграций дырка`);
    }

    // Режим переименования у каждой миграции свой: пересборка таблицы и
    // настоящее переименование требуют противоположного поведения.
    target.pragma(`legacy_alter_table = ${migration.legacyRename ? 'ON' : 'OFF'}`);

    target.exec('BEGIN');
    try {
      target.exec(migration.sql);
      target.pragma(`user_version = ${version + 1}`);
      target.exec('COMMIT');
    } catch (error) {
      target.exec('ROLLBACK');
      throw new Error(`Миграция ${version + 1} упала: ${(error as Error).message}`);
    }
  }
}

/**
 * Закрывает базу, дожидаясь завершения незакрытых запросов.
 *
 * Без явного закрытия better-sqlite3 разрушает свои Statement уже после того,
 * как окружение Node уничтожено, и процесс падает на утверждении в нативном
 * коде. Заодно WAL переносится в основной файл.
 */
export function closeDb(): void {
  if (!db) return;
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.close();
  } finally {
    db = null;
  }
}

export function getState(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM app_state WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setState(key: string, value: string): void {
  getDb()
    .prepare(
      'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    .run(key, value);
}

export function deleteState(key: string): void {
  getDb().prepare('DELETE FROM app_state WHERE key = ?').run(key);
}
