import type { WarehouseEvent } from '../types.js';
import type { Db } from './db.js';

export type EventsRepo = {
  isEmpty(): boolean;
  isKnown(slug: string): boolean;
  markSeen(ev: WarehouseEvent, opts: { seeded: boolean }): void;
  markPosted(ev: WarehouseEvent, messageId: string): void;
};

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

  const save = (ev: WarehouseEvent, seeded: boolean, messageId: string | null) => {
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
  };
}
