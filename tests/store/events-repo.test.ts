import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { openDb } from '../../src/store/db.js';
import { createEventsRepo } from '../../src/store/events-repo.js';
import { makeEvent } from '../helpers/event.js';

const row = (db: ReturnType<typeof openDb>, slug: string) =>
  db.prepare('SELECT * FROM events WHERE slug = ?').get(slug) as Record<string, unknown> | undefined;

describe('events repo', () => {
  it('est vide au départ', () => {
    const repo = createEventsRepo(openDb(':memory:'));
    expect(repo.isEmpty()).toBe(true);
    expect(repo.isKnown('x')).toBe(false);
  });

  it('markSeen seeded → connu, seeded=1, sans post', () => {
    const db = openDb(':memory:');
    const repo = createEventsRepo(db);
    repo.markSeen(makeEvent(), { seeded: true });
    expect(repo.isEmpty()).toBe(false);
    expect(repo.isKnown('trip-to-core')).toBe(true);
    expect(row(db, 'trip-to-core')).toMatchObject({
      title: 'Trip To Core',
      starts_at: '2026-12-03T22:59:00.000Z',
      type: 'Soirée',
      seeded: 1,
      discord_message_id: null,
      posted_at: null,
    });
    expect(row(db, 'trip-to-core')?.first_seen_at).toEqual(expect.any(String));
  });

  it('markPosted renseigne discord_message_id et posted_at sans écraser first_seen_at', () => {
    const db = openDb(':memory:');
    const repo = createEventsRepo(db);
    repo.markSeen(makeEvent(), { seeded: false });
    db.prepare("UPDATE events SET first_seen_at = '2020-01-01T00:00:00.000Z'").run();
    repo.markPosted(makeEvent(), '123456');
    expect(row(db, 'trip-to-core')).toMatchObject({
      discord_message_id: '123456',
      seeded: 0,
      first_seen_at: '2020-01-01T00:00:00.000Z',
    });
    expect(row(db, 'trip-to-core')?.posted_at).toEqual(expect.any(String));
  });

  it('conserve les lignes quand on rouvre le fichier (migration non rejouée)', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'wh-')), 'nested', 'bot.db');
    const db1 = openDb(path);
    createEventsRepo(db1).markSeen(makeEvent(), { seeded: true });
    db1.close();
    const db2 = openDb(path);
    expect(createEventsRepo(db2).isKnown('trip-to-core')).toBe(true);
    expect(db2.pragma('user_version', { simple: true })).toBe(3);
    db2.close();
  });

  it('mémorise la fin du seed (persistant)', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'wh-')), 'bot.db');
    const db1 = openDb(path);
    const repo1 = createEventsRepo(db1);
    expect(repo1.isSeedDone()).toBe(false);
    repo1.markSeedDone();
    expect(repo1.isSeedDone()).toBe(true);
    db1.close();
    const db2 = openDb(path);
    expect(createEventsRepo(db2).isSeedDone()).toBe(true);
    db2.close();
  });

  it('markUnparsable enregistre un placeholder connu', () => {
    const db = openDb(':memory:');
    const repo = createEventsRepo(db);
    repo.markUnparsable('cassé', { seeded: true });
    expect(repo.isKnown('cassé')).toBe(true);
    expect(row(db, 'cassé')).toMatchObject({
      title: 'cassé',
      url: 'https://www.warehouse-nantes.fr/event/cassé',
      seeded: 1,
      discord_message_id: null,
    });
  });

  it('stocke ends_at et retrouve un event par l’un ou l’autre de ses messages', () => {
    const repo = createEventsRepo(openDb(':memory:'));
    repo.markPosted(makeEvent(), 'm1');
    repo.setLikedMessageId('trip-to-core', 'm2');
    expect(repo.findSlugByMessageId('m1')).toBe('trip-to-core');
    expect(repo.findSlugByMessageId('m2')).toBe('trip-to-core');
    expect(repo.findSlugByMessageId('zz')).toBeNull();
    expect(repo.getPosted('trip-to-core')).toEqual({
      slug: 'trip-to-core',
      startsAt: new Date('2026-12-03T22:59:00.000Z'),
      endsAt: new Date('2026-12-04T04:30:00.000Z'),
      messageId: 'm1',
      likedMessageId: 'm2',
      likesClosed: false,
    });
    repo.setLikedMessageId('trip-to-core', null);
    expect(repo.findSlugByMessageId('m2')).toBeNull();
  });

  it('getPosted renvoie null pour un event seedé ou inconnu', () => {
    const repo = createEventsRepo(openDb(':memory:'));
    repo.markSeen(makeEvent(), { seeded: true });
    expect(repo.getPosted('trip-to-core')).toBeNull();
    expect(repo.getPosted('nope')).toBeNull();
  });

  it('listPosted ignore les events sans message et trie par date', () => {
    const repo = createEventsRepo(openDb(':memory:'));
    repo.markPosted(makeEvent({ slug: 'late', startsAt: new Date('2027-01-10T20:00:00Z') }), 'm2');
    repo.markSeen(makeEvent({ slug: 'seeded' }), { seeded: true });
    repo.markPosted(makeEvent({ slug: 'early', startsAt: new Date('2026-12-10T20:00:00Z'), endsAt: null }), 'm1');
    const posted = repo.listPosted();
    expect(posted.map((p) => p.slug)).toEqual(['early', 'late']);
    expect(posted[0].endsAt).toBeNull();
  });

  it('markLikesClosed', () => {
    const repo = createEventsRepo(openDb(':memory:'));
    repo.markPosted(makeEvent(), 'm1');
    repo.markLikesClosed('trip-to-core');
    expect(repo.getPosted('trip-to-core')?.likesClosed).toBe(true);
  });

  it('migre une base v2 existante en v3 sans perdre les lignes', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'wh-')), 'bot.db');
    const v2 = new Database(path);
    v2.exec(`CREATE TABLE events (slug TEXT PRIMARY KEY, title TEXT NOT NULL, starts_at TEXT NOT NULL, type TEXT,
      url TEXT NOT NULL, discord_message_id TEXT, seeded INTEGER NOT NULL DEFAULT 0, first_seen_at TEXT NOT NULL, posted_at TEXT);
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO events VALUES ('old', 'Old', '2027-01-01T20:00:00.000Z', 'Soirée', 'u', 'm9', 0, 'x', 'y');
      PRAGMA user_version = 2;`);
    v2.close();
    const db = openDb(path);
    expect(db.pragma('user_version', { simple: true })).toBe(3);
    expect(createEventsRepo(db).getPosted('old')).toMatchObject({ messageId: 'm9', endsAt: null, likedMessageId: null });
    db.close();
  });
});
