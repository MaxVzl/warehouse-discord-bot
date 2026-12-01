import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ParseError, parseEventPage } from '../../src/source/parse-event.js';

const fixture = (slug: string) => readFileSync(`tests/fixtures/event-${slug}.html`, 'utf8');

/** Page minimale : un JSON-LD Event dont on peut surcharger les champs. */
function page(overrides: Record<string, unknown> = {}): string {
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: 'Test',
    startDate: '2027-01-01T23:00:00+01:00',
    endDate: '2027-01-02T05:00:00+01:00',
    offers: [{ '@type': 'Offer', price: '10.00' }],
    ...overrides,
  };
  return `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body><h1>Test</h1></body></html>`;
}

describe('parseEventPage', () => {
  it('parse un event complet (trip-to-core)', () => {
    const ev = parseEventPage(fixture('trip-to-core-variatek-event'), 'trip-to-core-variatek-event');
    expect(ev).toMatchObject({
      slug: 'trip-to-core-variatek-event',
      url: 'https://www.warehouse-nantes.fr/event/trip-to-core-variatek-event',
      title: 'Trip To Core - Variatek event',
      room: 'Room 2',
      type: 'Soirée',
      genres: ['Acid', 'Frenchcore', 'Gabber', 'Mental', 'Uptempo'],
      minPrice: 5.99,
    });
    expect(ev.startsAt.toISOString()).toBe('2026-12-03T22:59:00.000Z');
    expect(ev.endsAt?.toISOString()).toBe('2026-12-04T04:30:00.000Z'); // fin le lendemain
    expect(ev.imageUrl).toMatch(/\/event_social_cover\/.*\.webp$/); // og:image, pas la miniature JSON-LD
    expect(ev.description).toContain('Room 2');
  });

  it('parse un event sans salle ni offre (comeback-kid)', () => {
    const ev = parseEventPage(
      fixture('comeback-kid-chosen-hell-euro-tour-2027'),
      'comeback-kid-chosen-hell-euro-tour-2027',
    );
    expect(ev.title).toBe('Noise & Fury présente Fuck Blue Monday avec Comeback Kid, Haywire, Arkangel & more');
    expect(ev.room).toBeNull();
    expect(ev.type).toBe('Concert');
    expect(ev.genres).toEqual(['Punk']);
    expect(ev.minPrice).toBeNull();
    expect(ev.startsAt.toISOString()).toBe('2027-01-18T16:00:00.000Z');
  });

  it('ignore les offres à 0 € pour le prix mini', () => {
    expect(parseEventPage(page({ offers: [{ price: '0.00' }, { price: '12.5' }, { price: '20' }] }), 's').minPrice).toBe(
      12.5,
    );
  });

  it('accepte une offre seule (objet, pas tableau)', () => {
    expect(parseEventPage(page({ offers: { price: '7.50' } }), 's').minPrice).toBe(7.5);
  });

  it('sans offers ni endDate → minPrice et endsAt null', () => {
    const ev = parseEventPage(page({ offers: undefined, endDate: undefined }), 's');
    expect(ev.minPrice).toBeNull();
    expect(ev.endsAt).toBeNull();
    expect(ev.room).toBeNull();
    expect(ev.type).toBeNull();
    expect(ev.genres).toEqual([]);
    expect(ev.description).toBeNull();
    expect(ev.imageUrl).toBeNull();
  });

  it('trouve l’Event dans un @graph', () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      '@graph': [{ '@type': 'NightClub' }, { '@type': 'Event', name: 'G', startDate: '2027-01-01T20:00:00+01:00' }],
    })}</script>`;
    expect(parseEventPage(html, 's').title).toBe('G');
  });

  it('se rabat sur og:description et og:image', () => {
    const html = page().replace(
      '</head>',
      '<meta property="og:description" content="desc og"><meta property="og:image" content="https://x/i.webp"></head>',
    );
    const ev = parseEventPage(html, 's');
    expect(ev.description).toBe('desc og');
    expect(ev.imageUrl).toBe('https://x/i.webp');
  });

  it('lève ParseError sans JSON-LD Event', () => {
    expect(() => parseEventPage('<html><h1>x</h1></html>', 's')).toThrow(ParseError);
  });

  it('lève ParseError si startDate est invalide ou le nom absent', () => {
    expect(() => parseEventPage(page({ startDate: 'demain' }), 's')).toThrow(ParseError);
    expect(() => parseEventPage(page({ name: '' }), 's')).toThrow(ParseError);
  });

  it('lève ParseError sur un JSON-LD malformé', () => {
    expect(() => parseEventPage('<script type="application/ld+json">{oops</script>', 's')).toThrow(ParseError);
  });

  it('préfère og:image à l’image JSON-LD (spec §6)', () => {
    const html = page({ image: 'https://x/mini.webp' }).replace(
      '</head>',
      '<meta property="og:image" content="https://x/cover.webp"></head>',
    );
    expect(parseEventPage(html, 's').imageUrl).toBe('https://x/cover.webp');
  });
});
