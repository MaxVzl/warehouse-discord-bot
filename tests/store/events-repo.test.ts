import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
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
    expect(db2.pragma('user_version', { simple: true })).toBe(2);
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
});
