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
  hasMeta(key: string): boolean;
  setMeta(key: string): void;
  /** Event dont un des messages (#warehouse ou #warehouse-likés) a cet id. */
  findSlugByMessageId(messageId: string): string | null;
  getPosted(slug: string): PostedEvent | null;
  /** Events postés dans #warehouse, triés par date de début. */
  listPosted(): PostedEvent[];
  setLikedMessageId(slug: string, messageId: string | null): void;
  markLikesClosed(slug: string): void;
};

export type PostedEvent = {
  slug: string;
  startsAt: Date;
  endsAt: Date | null;
  messageId: string;
  likedMessageId: string | null;
  likesClosed: boolean;
};

type PostedRow = {
  slug: string;
  starts_at: string;
  ends_at: string | null;
  discord_message_id: string;
  liked_message_id: string | null;
  likes_closed: number;
};

const toPosted = (row: PostedRow): PostedEvent => ({
  slug: row.slug,
  startsAt: new Date(row.starts_at),
  endsAt: row.ends_at ? new Date(row.ends_at) : null,
  messageId: row.discord_message_id,
  likedMessageId: row.liked_message_id,
  likesClosed: row.likes_closed === 1,
});

const SEED_DONE = 'seed_done';

type StoredFields = Pick<WarehouseEvent, 'slug' | 'title' | 'startsAt' | 'type' | 'url'> & { endsAt?: Date | null };

export function createEventsRepo(db: Db): EventsRepo {
  const anyRow = db.prepare('SELECT 1 FROM events LIMIT 1');
  const bySlug = db.prepare('SELECT 1 FROM events WHERE slug = ?');
  const upsert = db.prepare(`
    INSERT INTO events (slug, title, starts_at, ends_at, type, url, discord_message_id, seeded, first_seen_at, posted_at)
    VALUES (@slug, @title, @startsAt, @endsAt, @type, @url, @messageId, @seeded, @now, @postedAt)
    ON CONFLICT (slug) DO UPDATE SET
      title = excluded.title,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      type = excluded.type,
      url = excluded.url,
      discord_message_id = excluded.discord_message_id,
      seeded = excluded.seeded,
      posted_at = excluded.posted_at
  `);

  const getMeta = db.prepare('SELECT value FROM meta WHERE key = ?');
  const setMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');

  const POSTED_COLUMNS = 'slug, starts_at, ends_at, discord_message_id, liked_message_id, likes_closed';
  const bySlugPosted = db.prepare(`SELECT ${POSTED_COLUMNS} FROM events WHERE slug = ? AND discord_message_id IS NOT NULL`);
  const allPosted = db.prepare(`SELECT ${POSTED_COLUMNS} FROM events WHERE discord_message_id IS NOT NULL ORDER BY starts_at`);
  const byMessageId = db
    .prepare('SELECT slug FROM events WHERE discord_message_id = @id OR liked_message_id = @id')
    .pluck();
  const updateLikedMessageId = db.prepare('UPDATE events SET liked_message_id = ? WHERE slug = ?');
  const closeLikes = db.prepare('UPDATE events SET likes_closed = 1 WHERE slug = ?');

  const save = (ev: StoredFields, seeded: boolean, messageId: string | null) => {
    const now = new Date().toISOString();
    upsert.run({
      slug: ev.slug,
      title: ev.title,
      startsAt: ev.startsAt.toISOString(),
      endsAt: ev.endsAt?.toISOString() ?? null,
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
    hasMeta: (key) => getMeta.get(key) !== undefined,
    setMeta: (key) => void setMeta.run(key, new Date().toISOString()),
    findSlugByMessageId: (messageId) => (byMessageId.get({ id: messageId }) as string | undefined) ?? null,
    getPosted: (slug) => {
      const row = bySlugPosted.get(slug) as PostedRow | undefined;
      return row ? toPosted(row) : null;
    },
    listPosted: () => (allPosted.all() as PostedRow[]).map(toPosted),
    setLikedMessageId: (slug, messageId) => void updateLikedMessageId.run(messageId, slug),
    markLikesClosed: (slug) => void closeLikes.run(slug),
  };
}
