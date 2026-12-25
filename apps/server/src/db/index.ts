import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { dbPath } from '../config.js';
import { hasTerm, normalize } from '../matching/normalize.js';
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
  // Whole-word comparison by the rules of the keyword matcher, for queries.
  db.function('has_term', { deterministic: true }, (text, term) =>
    Number(hasTerm(normalize(String(text)), String(term))),
  );
  runMigrations(db);
  return db;
}

/**
 * Applies the missing migrations. `upTo` stops after the first N, which lets
 * tests build a database in the “before” state and check how real data is moved
 * by the real code, not a copy of it.
 */
export function runMigrations(target: DB, upTo: number = migrations.length): void {
  const latest = Math.min(upTo, migrations.length);
  const current = target.pragma('user_version', { simple: true }) as number;
  if (current >= latest) return;

  // Migrations rebuild tables by “create new → copy → rename”. Foreign key checks
  // are off meanwhile: when on, they forbid dropping a table others refer to, and
  // they cannot be switched inside a transaction.
  const foreignKeysWereOn = target.pragma('foreign_keys', { simple: true }) === 1;
  target.pragma('foreign_keys = OFF');

  try {
    applyMigrations(target, current, latest);
  } finally {
    target.pragma('legacy_alter_table = OFF');
    if (foreignKeysWereOn) target.pragma('foreign_keys = ON');
  }
}

function applyMigrations(target: DB, current: number, upTo: number): void {
  for (let version = current; version < upTo; version++) {
    const migration = migrations[version];
    // A hole in the array would mean the version numbers no longer match the
    // migrations, and the next one added would silently not run.
    if (!migration?.sql) {
      throw new Error(`Migration ${version + 1} is empty: there is a gap in the list`);
    }

    // The rename mode is per migration: rebuilding a table and really renaming
    // one need opposite behaviour.
    target.pragma(`legacy_alter_table = ${migration.legacyRename ? 'ON' : 'OFF'}`);

    target.exec('BEGIN');
    try {
      target.exec(migration.sql);
      target.pragma(`user_version = ${version + 1}`);
      target.exec('COMMIT');
    } catch (error) {
      target.exec('ROLLBACK');
      throw new Error(`Migration ${version + 1} failed: ${(error as Error).message}`, {
        cause: error,
      });
    }
  }
}

/**
 * Closes the database.
 *
 * Without an explicit close, better-sqlite3 destroys its statements after the
 * Node environment is gone and the process dies on a native assertion. Closing
 * also moves the WAL into the main file.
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
    { value: string } | undefined;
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
