import { describe, expect, it } from 'vitest';
import { createCheckCycle, type Alerter, type Publisher } from '../src/check-cycle.js';
import type { EventSource } from '../src/source/warehouse.js';
import { openDb } from '../src/store/db.js';
import { createEventsRepo } from '../src/store/events-repo.js';
import type { WarehouseEvent } from '../src/types.js';
import { makeEvent } from './helpers/event.js';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const silent = { info() {}, warn() {}, error() {} };

/** Source en mémoire : `events` est modifiable entre deux cycles. */
function fakeSource(initial: WarehouseEvent[]) {
  const state = {
    events: [...initial],
    listError: null as Error | null,
    broken: new Set<string>(), // slugs dont le parsing échoue
    gate: null as Promise<void> | null, // retarde listSlugs (test de concurrence)
  };
  const source: EventSource = {
    async listSlugs() {
      if (state.gate) await state.gate;
      if (state.listError) throw state.listError;
      return state.events.map((e) => e.slug);
    },
    async getEvent(slug) {
      if (state.broken.has(slug)) throw new Error(`parse ${slug}`);
      const ev = state.events.find((e) => e.slug === slug);
      if (!ev) throw new Error(`inconnu ${slug}`);
      return ev;
    },
  };
  return { source, state };
}

function setup(events: WarehouseEvent[], opts: { excludedTypes?: string[]; postExistingOnFirstRun?: boolean } = {}) {
  const { source, state } = fakeSource(events);
  const db = openDb(':memory:');
  const repo = createEventsRepo(db);
  const posted: string[] = [];
  const failingPosts = new Set<string>();
  const publisher: Publisher = {
    async publish(ev) {
      if (failingPosts.has(ev.slug)) throw new Error('Discord 500');
      posted.push(ev.slug);
      return `msg-${ev.slug}`;
    },
  };
  const alerts: string[] = [];
  const alerter: Alerter & { fail: boolean } = {
    fail: false,
    async send(text) {
      if (this.fail) throw new Error('Discord indisponible');
      alerts.push(text);
    },
  };
  const cycle = createCheckCycle({
    source,
    repo,
    publisher,
    alerter,
    excludedTypes: opts.excludedTypes ?? [],
    postExistingOnFirstRun: opts.postExistingOnFirstRun ?? false,
    now: () => NOW,
    logger: silent,
  });
  return { cycle, state, db, repo, posted, failingPosts, alerts, alerter };
}

const future = (slug: string, day: number, extra: Partial<WarehouseEvent> = {}) =>
  makeEvent({
    slug,
    startsAt: new Date(`2026-12-${String(day).padStart(2, '0')}T22:00:00.000Z`),
    endsAt: null,
    ...extra,
  });

describe('check cycle', () => {
  it('premier lancement : seed sans post', async () => {
    const t = setup([future('a', 5), future('b', 6)]);
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 0, seeded: 2 });
    expect(t.posted).toEqual([]);
    expect(t.repo.isKnown('a') && t.repo.isKnown('b')).toBe(true);
  });

  it('premier lancement avec postExistingOnFirstRun : poste tout', async () => {
    const t = setup([future('a', 5), future('b', 6)], { postExistingOnFirstRun: true });
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 2, seeded: 0 });
    expect(t.posted).toEqual(['a', 'b']);
  });

  it('ne poste que les nouveaux slugs, dans l’ordre chronologique', async () => {
    const t = setup([future('a', 5)]);
    await t.cycle.run();
    t.state.events.push(future('late', 20), future('early', 10));
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 2 });
    expect(t.posted).toEqual(['early', 'late']);
    expect(t.db.prepare('SELECT discord_message_id FROM events WHERE slug = ?').get('early')).toEqual({
      discord_message_id: 'msg-early',
    });
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 0 });
  });

  it('0 slug → échec, rien écrit', async () => {
    const t = setup([]);
    expect(await t.cycle.run()).toEqual({ status: 'failed', reason: expect.stringMatching(/0 event/) });
    expect(t.repo.isEmpty()).toBe(true);
  });

  it('erreur HTTP sur la liste → échec avec la cause', async () => {
    const t = setup([future('a', 5)]);
    t.state.listError = new Error('HTTP 503 sur /event');
    expect(await t.cycle.run()).toEqual({ status: 'failed', reason: expect.stringMatching(/HTTP 503/) });
    expect(t.repo.isEmpty()).toBe(true);
  });

  it('post Discord en échec → slug non marqué, reposté au cycle suivant', async () => {
    const t = setup([future('a', 5)]);
    await t.cycle.run();
    t.state.events.push(future('b', 6), future('c', 7));
    t.failingPosts.add('b');
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 1 });
    expect(t.repo.isKnown('b')).toBe(false);
    expect(t.repo.isKnown('c')).toBe(true);
    t.failingPosts.clear();
    await t.cycle.run();
    expect(t.posted).toEqual(['c', 'b']);
  });

  it('type exclu → vu mais pas posté', async () => {
    const t = setup([future('a', 5)], { excludedTypes: ['Boum'] });
    await t.cycle.run();
    t.state.events.push(future('boum', 6, { type: 'Boum' }));
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 0, skipped: 1 });
    expect(t.repo.isKnown('boum')).toBe(true);
  });

  it('event passé → vu mais pas posté ; event en cours → posté', async () => {
    const t = setup([future('a', 5)]);
    await t.cycle.run();
    t.state.events.push(
      makeEvent({ slug: 'past', startsAt: new Date('2026-11-30T22:00:00Z'), endsAt: new Date('2026-12-01T04:00:00Z') }),
      makeEvent({ slug: 'past-no-end', startsAt: new Date('2026-11-30T22:00:00Z'), endsAt: null }),
      makeEvent({ slug: 'ongoing', startsAt: new Date('2026-12-01T10:00:00Z'), endsAt: new Date('2026-12-01T16:00:00Z') }),
    );
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 1, skipped: 2 });
    expect(t.posted).toEqual(['ongoing']);
    expect(t.repo.isKnown('past') && t.repo.isKnown('past-no-end')).toBe(true);
  });

  it('un parsing en échec sur deux → ok, slug non marqué ; tous en échec → échec', async () => {
    const t = setup([future('a', 5)]);
    await t.cycle.run();
    t.state.events.push(future('ok', 6), future('ko', 7));
    t.state.broken.add('ko');
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 1, parseFailures: 1 });
    expect(t.repo.isKnown('ko')).toBe(false);
    expect(await t.cycle.run()).toEqual({ status: 'failed', reason: expect.stringMatching(/parsing/) });
  });

  it('alerte au 2e échec seulement, pas au 3e, puis message de retour à la normale', async () => {
    const t = setup([future('a', 5)]);
    t.state.listError = new Error('HTTP 503');
    await t.cycle.run();
    expect(t.alerts).toHaveLength(0);
    await t.cycle.run();
    expect(t.alerts).toHaveLength(1);
    expect(t.alerts[0]).toMatch(/HTTP 503/);
    expect(t.alerts[0]).toMatch(/2 cycles/);
    await t.cycle.run();
    expect(t.alerts).toHaveLength(1);
    t.state.listError = null;
    await t.cycle.run();
    expect(t.alerts).toEqual([t.alerts[0], '✅ scraping OK']);
    await t.cycle.run();
    expect(t.alerts).toHaveLength(2);
  });

  it('pas de message de retour à la normale après un seul échec', async () => {
    const t = setup([future('a', 5)]);
    t.state.listError = new Error('HTTP 503');
    await t.cycle.run();
    t.state.listError = null;
    await t.cycle.run();
    expect(t.alerts).toEqual([]);
  });

  it('une alerte qui échoue ne fait pas rejeter run()', async () => {
    const t = setup([future('a', 5)]);
    t.alerter.fail = true;
    t.state.listError = new Error('HTTP 503');
    await t.cycle.run();
    await expect(t.cycle.run()).resolves.toMatchObject({ status: 'failed' });
  });

  it('deux run() concurrents → un seul s’exécute, l’autre est ignoré', async () => {
    const t = setup([future('a', 5)], { postExistingOnFirstRun: true });
    let release!: () => void;
    t.state.gate = new Promise<void>((resolve) => (release = resolve));
    const first = t.cycle.run();
    const second = await t.cycle.run();
    release();
    expect(second).toEqual({ status: 'skipped' });
    expect(await first).toMatchObject({ status: 'ok', posted: 1 });
    expect(t.posted).toEqual(['a']);
  });

  it('seed interrompu : le lancement suivant reste silencieux', async () => {
    const t = setup([future('a', 5), future('b', 6), future('c', 7)]);
    t.repo.markSeen(future('a', 5), { seeded: true }); // seed coupé après 1 event
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 0, seeded: 2 });
    expect(t.posted).toEqual([]);
    t.state.events.push(future('d', 8));
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 1 });
    expect(t.posted).toEqual(['d']);
  });

  it('seed avec un parsing en échec : le slug n’est jamais posté ensuite', async () => {
    const t = setup([future('a', 5), future('b', 6)]);
    t.state.broken.add('b');
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 0 });
    t.state.broken.clear();
    expect(await t.cycle.run()).toMatchObject({ status: 'ok', posted: 0 });
    expect(t.posted).toEqual([]);
  });

  it('un event illisible 3 fois est abandonné avec un message unique, sans faire clignoter l’alerte', async () => {
    const t = setup([future('a', 5)]);
    await t.cycle.run();
    t.state.events.push(future('ko', 6));
    t.state.broken.add('ko');
    await t.cycle.run();
    await t.cycle.run();
    expect(t.alerts).toHaveLength(1); // alerte au 2e échec
    await t.cycle.run(); // 3e échec → abandon
    expect(t.repo.isKnown('ko')).toBe(true);
    expect(t.alerts.filter((a) => a.includes('ko'))).toHaveLength(1);
    t.state.events.push(future('new', 9));
    await t.cycle.run();
    await t.cycle.run();
    await t.cycle.run();
    expect(t.posted).toEqual(['new']);
    expect(t.alerts.filter((a) => a.startsWith('⚠️ Scraping'))).toHaveLength(1);
  });

  it('tous les posts Discord en échec → cycle en échec, alerte au 2e', async () => {
    const t = setup([future('a', 5)]);
    await t.cycle.run();
    t.state.events.push(future('b', 6));
    t.failingPosts.add('b');
    expect(await t.cycle.run()).toEqual({ status: 'failed', reason: expect.stringMatching(/post Discord.*Discord 500/) });
    await t.cycle.run();
    expect(t.alerts).toHaveLength(1);
    expect(t.alerts[0]).toMatch(/post Discord/);
  });
});
