import { describe, expect, it } from 'vitest';
import { createLikesService, MessageNotFoundError, type LikesPort } from '../../src/likes/likes-service.js';
import type { LikeView } from '../../src/likes/view.js';
import { openDb } from '../../src/store/db.js';
import { createEventsRepo } from '../../src/store/events-repo.js';
import { createLikesRepo } from '../../src/store/likes-repo.js';
import { makeEvent } from '../helpers/event.js';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const silent = { info() {}, warn() {}, error() {} };

/** Faux Discord : #warehouse (messages `src-<slug>`) et #warehouse-likés (ids croissants). */
function fakePort() {
  const events = new Map<string, LikeView>();
  const liked = new Map<string, { source: string; view: LikeView }>();
  const failPostFor = new Set<string>();
  const failDelete = { on: false };
  let nextId = 100;
  const calls: string[] = [];
  const port: LikesPort = {
    async editLikes(channel, messageId, view) {
      calls.push(`edit:${channel}:${messageId}`);
      if (channel === 'events') {
        events.set(messageId, view);
        return;
      }
      const card = liked.get(messageId);
      if (!card) throw new MessageNotFoundError(messageId);
      card.view = view;
    },
    async postCard(sourceMessageId, view) {
      calls.push(`post:${sourceMessageId}`);
      if (failPostFor.has(sourceMessageId)) throw new Error('source introuvable');
      const id = String(nextId++);
      liked.set(id, { source: sourceMessageId, view });
      return id;
    },
    async deleteCard(messageId) {
      calls.push(`delete:${messageId}`);
      if (failDelete.on) throw new Error('Missing Permissions');
      liked.delete(messageId);
    },
  };
  /** Contenu de #warehouse-likés de haut en bas. */
  const likedChannel = () =>
    [...liked.entries()]
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([, card]) => `${card.source} ${card.view.count}`);
  return { port, events, liked, failPostFor, failDelete, calls, likedChannel };
}

function setup(now = () => NOW) {
  const db = openDb(':memory:');
  const eventsRepo = createEventsRepo(db);
  const likesRepo = createLikesRepo(db);
  const post = (slug: string, day: number, endsAt: Date | null = null) =>
    eventsRepo.markPosted(
      makeEvent({ slug, startsAt: new Date(`2026-12-${String(day).padStart(2, '0')}T22:00:00.000Z`), endsAt }),
      `src-${slug}`,
    );
  const fake = fakePort();
  const service = createLikesService({ events: eventsRepo, likes: likesRepo, port: fake.port, now, logger: silent });
  return { service, post, eventsRepo, likesRepo, ...fake };
}

describe('likes service', () => {
  it('premier like → carte postée et bouton de #warehouse mis à jour', async () => {
    const t = setup();
    t.post('a', 5);
    await t.service.toggle('src-a', 'u1', 'Max');
    expect(t.likedChannel()).toEqual(['src-a 1']);
    expect(t.events.get('src-a')).toEqual({ content: '❤️ Max', count: 1, closed: false });
    expect([...t.liked.values()][0].view.content).toBe('❤️ Max');
  });

  it('like depuis la carte de #warehouse-likés → les deux messages affichent ❤️ 2', async () => {
    const t = setup();
    t.post('a', 5);
    await t.service.toggle('src-a', 'u1', 'Max');
    const cardId = t.eventsRepo.getPosted('a')!.likedMessageId!;
    await t.service.toggle(cardId, 'u2', 'Léa');
    expect(t.likedChannel()).toEqual(['src-a 2']);
    expect(t.events.get('src-a')?.content).toBe('❤️ Max, Léa');
    expect(t.liked.get(cardId)?.view.content).toBe('❤️ Max, Léa');
  });

  it('dernier like retiré → carte supprimée', async () => {
    const t = setup();
    t.post('a', 5);
    await t.service.toggle('src-a', 'u1', 'Max');
    await t.service.toggle('src-a', 'u1', 'Max');
    expect(t.likedChannel()).toEqual([]);
    expect(t.eventsRepo.getPosted('a')?.likedMessageId).toBeNull();
    expect(t.events.get('src-a')).toEqual({ content: '', count: 0, closed: false });
  });

  it('event plus proche liké après → passe au-dessus', async () => {
    const t = setup();
    t.post('late', 20);
    t.post('early', 10);
    await t.service.toggle('src-late', 'u1', 'Max');
    await t.service.toggle('src-early', 'u1', 'Max');
    expect(t.likedChannel()).toEqual(['src-early 1', 'src-late 1']);
  });

  it('clic sur un message inconnu → aucun appel à Discord', async () => {
    const t = setup();
    t.post('a', 5);
    await t.service.toggle('inconnu', 'u1', 'Max');
    expect(t.calls).toEqual([]);
  });

  it('clic sur un event clos → aucun changement', async () => {
    const t = setup();
    t.post('a', 5);
    t.eventsRepo.markLikesClosed('a');
    await t.service.toggle('src-a', 'u1', 'Max');
    expect(t.calls).toEqual([]);
    expect(t.likesRepo.count('a')).toBe(0);
  });

  it('carte supprimée à la main → reprend sa place au clic suivant', async () => {
    const t = setup();
    t.post('a', 5);
    await t.service.toggle('src-a', 'u1', 'Max');
    t.liked.clear(); // suppression manuelle dans Discord
    await t.service.toggle('src-a', 'u2', 'Léa');
    expect(t.likedChannel()).toEqual(['src-a 2']);
    expect(t.eventsRepo.getPosted('a')?.likedMessageId).toBe(String(101));
  });

  it('postCard en échec pour un event → les autres cartes sont postées', async () => {
    const t = setup();
    t.post('a', 5);
    t.post('b', 6);
    t.failPostFor.add('src-a');
    await t.service.toggle('src-a', 'u1', 'Max');
    await expect(t.service.toggle('src-b', 'u1', 'Max')).resolves.toBeUndefined();
    expect(t.likedChannel()).toEqual(['src-b 1']);
  });

  it('clics concurrents → compteur juste et une seule carte', async () => {
    const t = setup();
    t.post('a', 5);
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => t.service.toggle('src-a', i % 2 ? 'u1' : 'u2', i % 2 ? 'Max' : 'Léa')),
    );
    await t.service.toggle('src-a', 'u3', 'Tom');
    // 5 clics chacun (impair) → Max et Léa ont liké, plus Tom
    expect(t.likesRepo.count('a')).toBe(3);
    expect(t.likedChannel()).toEqual(['src-a 3']);
  });

  it('afterCycle : event passé → bouton fermé, carte retirée, une seule fois', async () => {
    let now = NOW;
    const t = setup(() => now);
    t.post('a', 5, new Date('2026-12-06T04:00:00.000Z'));
    t.post('b', 9);
    await t.service.toggle('src-a', 'u1', 'Max');
    await t.service.toggle('src-b', 'u1', 'Max');
    now = new Date('2026-12-07T00:00:00.000Z');
    await t.service.afterCycle();
    expect(t.likedChannel()).toEqual(['src-b 1']);
    expect(t.events.get('src-a')).toEqual({ content: '❤️ Max', count: 1, closed: true });
    expect(t.eventsRepo.getPosted('a')?.likesClosed).toBe(true);
    t.calls.length = 0;
    await t.service.afterCycle();
    expect(t.calls).toEqual([]);
  });

  it('backfill : pose le bouton sur chaque post existant, une seule fois', async () => {
    const t = setup();
    t.post('a', 5);
    t.post('old', 1, new Date('2026-11-01T04:00:00.000Z'));
    await t.service.backfill();
    expect(t.events.get('src-a')).toEqual({ content: '', count: 0, closed: false });
    expect(t.events.get('src-old')).toEqual({ content: '', count: 0, closed: true });
    t.calls.length = 0;
    await t.service.backfill();
    expect(t.calls).toEqual([]);
  });

  it('un event dont la carte ne peut pas être postée ne fait pas reposter les suivantes à chaque clic', async () => {
    const t = setup();
    t.post('a', 5);
    t.post('b', 6);
    t.post('c', 7);
    await t.service.toggle('src-a', 'u1', 'Max');
    await t.service.toggle('src-c', 'u1', 'Max');
    t.failPostFor.add('src-b');
    await t.service.toggle('src-b', 'u1', 'Max'); // b ne peut pas être postée
    t.calls.length = 0;
    await t.service.toggle('src-a', 'u2', 'Léa');
    await t.service.toggle('src-c', 'u2', 'Léa');
    expect(t.calls.filter((c) => c.startsWith('delete') || c.startsWith('post'))).toEqual([]);
    expect(t.likedChannel()).toEqual(['src-a 2', 'src-c 2']);
  });

  it('un event non postable est retenté au cycle suivant', async () => {
    const t = setup();
    t.post('a', 5);
    t.failPostFor.add('src-a');
    await t.service.toggle('src-a', 'u1', 'Max');
    expect(t.likedChannel()).toEqual([]);
    t.failPostFor.clear();
    await t.service.afterCycle();
    expect(t.likedChannel()).toEqual(['src-a 1']);
  });

  it('le message cliqué est mis à jour avant le réordonnancement de #warehouse-likés', async () => {
    const t = setup();
    t.post('late', 20);
    t.post('early', 10);
    await t.service.toggle('src-late', 'u1', 'Max');
    t.calls.length = 0;
    await t.service.toggle('src-early', 'u1', 'Max');
    expect(t.calls[0]).toBe('edit:events:src-early');
  });

  it('une suppression de carte en échec n’empêche pas la mise à jour du bouton', async () => {
    const t = setup();
    t.post('a', 5);
    await t.service.toggle('src-a', 'u1', 'Max');
    t.failDelete.on = true;
    await t.service.toggle('src-a', 'u1', 'Max'); // unlike → suppression en échec
    expect(t.events.get('src-a')).toEqual({ content: '', count: 0, closed: false });
  });
});
