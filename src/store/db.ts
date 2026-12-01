import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

// Une entrée par version de schéma ; l'index + 1 est stocké dans PRAGMA user_version.
const MIGRATIONS = [
  `CREATE TABLE events (
    slug               TEXT PRIMARY KEY,
    title              TEXT NOT NULL,
    starts_at          TEXT NOT NULL,
    type               TEXT,
    url                TEXT NOT NULL,
    discord_message_id TEXT,
    seeded             INTEGER NOT NULL DEFAULT 0,
    first_seen_at      TEXT NOT NULL,
    posted_at          TEXT
  )`,
  `CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  const version = db.pragma('user_version', { simple: true }) as number;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  return db;
}
