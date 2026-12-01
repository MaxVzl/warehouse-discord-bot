import type { Db } from './db.js';

export type LikesRepo = {
  /** Ajoute le like de `userId`, ou le retire s'il existait déjà. */
  toggle(slug: string, userId: string, displayName: string): { liked: boolean };
  /** Pseudos de ceux qui ont liké, dans l'ordre des likes. */
  likers(slug: string): string[];
  count(slug: string): number;
};

export function createLikesRepo(db: Db): LikesRepo {
  const remove = db.prepare('DELETE FROM likes WHERE slug = ? AND user_id = ?');
  const insert = db.prepare('INSERT INTO likes (slug, user_id, display_name, liked_at) VALUES (?, ?, ?, ?)');
  const selectLikers = db.prepare('SELECT display_name FROM likes WHERE slug = ? ORDER BY liked_at, rowid').pluck();
  const selectCount = db.prepare('SELECT COUNT(*) FROM likes WHERE slug = ?').pluck();

  const toggle = db.transaction((slug: string, userId: string, displayName: string) => {
    if (remove.run(slug, userId).changes > 0) return { liked: false };
    insert.run(slug, userId, displayName, new Date().toISOString());
    return { liked: true };
  });

  return {
    toggle: (slug, userId, displayName) => toggle(slug, userId, displayName),
    likers: (slug) => selectLikers.all(slug) as string[],
    count: (slug) => selectCount.get(slug) as number,
  };
}
