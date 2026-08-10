import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import type { Config } from './config.js';

// Node's built-in SQLite module is newer than Vite 5's known-builtins list, so the
// vite/vitest transform chokes on an `import ... from 'node:sqlite'` specifier.
// Load the runtime value via getBuiltinModule instead; the static import remains
// for types only (and is erased before any transform runs). tsx and node execute
// this identically.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as {
  DatabaseSync: typeof DatabaseSyncType;
};

/**
 * Open a SQLite database and make sure the schema exists.
 * Node's built-in `node:sqlite` keeps the "clone to running" story dependency-free:
 * no native compilation, no external services.
 *
 * Concurrency note: writes are wrapped in `BEGIN IMMEDIATE` transactions inside the
 * Redirect/Click module, and this module runs the only writer in the app, so the cap
 * boundary remains atomic even across future multi-process setups (SQLite takes a
 * reserved lock at `BEGIN IMMEDIATE`).
 */
export function openDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  return db;
}

export function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS links (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      slug            TEXT    NOT NULL UNIQUE,
      destination_url TEXT    NOT NULL,
      max_clicks      INTEGER,
      clicks          INTEGER NOT NULL DEFAULT 0,
      enabled         INTEGER NOT NULL DEFAULT 1,
      created_at      TEXT    NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clicks (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      link_id    INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
      referrer   TEXT,
      clicked_at TEXT    NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_links_slug ON links(slug);
    CREATE INDEX IF NOT EXISTS idx_clicks_link_time ON clicks(link_id, clicked_at);
  `);
}

/** Run `fn` inside an atomic immediately-started write transaction. */
export function withImmediateTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export { loadConfig };
export type { Config };