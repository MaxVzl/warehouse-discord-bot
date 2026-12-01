import { eventUrl, type WarehouseEvent } from '../types.js';
import type { Db } from './db.js';

export type EventsRepo = {
  isEmpty(): boolean;
  isKnown(slug: string): boolean;
  markSeen(ev: WarehouseEvent, opts: { seeded: boolean }): void;
  markPosted(ev: WarehouseEvent, messageId: string): void;
  /** Slug dont la page ne se parse pas : enregistré pour ne plus être retenté ni posté. */
  markUnparsable(slug: string, opts: { seeded: boolean }): void;
  isSeedDone(): boolean;
  markSeedDone(): void;
};

const SEED_DONE = 'seed_done';

type StoredFields = Pick<WarehouseEvent, 'slug' | 'title' | 'startsAt' | 'type' | 'url'>;

export function createEventsRepo(db: Db): EventsRepo {
  const anyRow = db.prepare('SELECT 1 FROM events LIMIT 1');
  const bySlug = db.prepare('SELECT 1 FROM events WHERE slug = ?');
  const upsert = db.prepare(`
    INSERT INTO events (slug, title, starts_at, type, url, discord_message_id, seeded, first_seen_at, posted_at)
    VALUES (@slug, @title, @startsAt, @type, @url, @messageId, @seeded, @now, @postedAt)
    ON CONFLICT (slug) DO UPDATE SET
      title = excluded.title,
      starts_at = excluded.starts_at,
      type = excluded.type,
      url = excluded.url,
      discord_message_id = excluded.discord_message_id,
      seeded = excluded.seeded,
      posted_at = excluded.posted_at
  `);

  const getMeta = db.prepare('SELECT value FROM meta WHERE key = ?');
  const setMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');

  const save = (ev: StoredFields, seeded: boolean, messageId: string | null) => {
    const now = new Date().toISOString();
    upsert.run({
      slug: ev.slug,
      title: ev.title,
      startsAt: ev.startsAt.toISOString(),
      type: ev.type,
      url: ev.url,
      messageId,
      seeded: seeded ? 1 : 0,
      now,
      postedAt: messageId ? now : null,
    });
  };

  return {
    isEmpty: () => anyRow.get() === undefined,
    isKnown: (slug) => bySlug.get(slug) !== undefined,
    markSeen: (ev, { seeded }) => save(ev, seeded, null),
    markPosted: (ev, messageId) => save(ev, false, messageId),
    markUnparsable: (slug, { seeded }) =>
      save(
        // Placeholder : la page est illisible, on garde le slug comme titre et la date de découverte
        { slug, url: eventUrl(slug), title: slug, startsAt: new Date(), type: null },
        seeded,
        null,
      ),
    isSeedDone: () => getMeta.get(SEED_DONE) !== undefined,
    markSeedDone: () => void setMeta.run(SEED_DONE, new Date().toISOString()),
  };
}
