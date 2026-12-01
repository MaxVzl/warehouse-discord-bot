import { describe, expect, it } from 'vitest';
import { openDb } from '../../src/store/db.js';
import { createEventsRepo } from '../../src/store/events-repo.js';
import { createLikesRepo } from '../../src/store/likes-repo.js';
import { makeEvent } from '../helpers/event.js';

function setup() {
  const db = openDb(':memory:');
  createEventsRepo(db).markPosted(makeEvent({ slug: 'a' }), 'm1');
  return createLikesRepo(db);
}

describe('likes repo', () => {
  it('toggle ajoute puis retire un like', () => {
    const likes = setup();
    expect(likes.toggle('a', 'u1', 'Max')).toEqual({ liked: true });
    expect(likes.count('a')).toBe(1);
    expect(likes.toggle('a', 'u1', 'Max')).toEqual({ liked: false });
    expect(likes.count('a')).toBe(0);
  });

  it('renvoie les pseudos dans l’ordre des likes, un like par personne', () => {
    const likes = setup();
    likes.toggle('a', 'u2', 'Léa');
    likes.toggle('a', 'u1', 'Max');
    expect(likes.likers('a')).toEqual(['Léa', 'Max']);
    expect(likes.count('a')).toBe(2);
  });

  it('event sans like → liste vide', () => {
    expect(setup().likers('a')).toEqual([]);
  });
});
