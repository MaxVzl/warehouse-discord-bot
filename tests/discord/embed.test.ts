import { describe, expect, it } from 'vitest';
import { buildEventEmbed } from '../../src/discord/embed.js';
import { makeEvent } from '../helpers/event.js';

describe('buildEventEmbed', () => {
  it('construit un embed complet', () => {
    const ev = makeEvent();
    const e = buildEventEmbed(ev).toJSON();
    const unix = Math.floor(ev.startsAt.getTime() / 1000);
    expect(e.title).toBe('Trip To Core');
    expect(e.url).toBe(ev.url);
    expect(e.description).toBe('Gabber et Frenchcore en Room 2');
    expect(e.image?.url).toBe(ev.imageUrl);
    expect(e.footer?.text).toBe('Warehouse Nantes');
    expect(e.color).toBe(0xe4002b);
    expect(e.fields).toEqual([
      { name: '📅 Date', value: `<t:${unix}:F>\n<t:${unix}:R>`, inline: true },
      { name: '📍 Salle', value: 'Room 2', inline: true },
      { name: '🏷️ Type', value: 'Soirée', inline: true },
      { name: '🎶 Genres', value: 'Acid · Frenchcore', inline: true },
      { name: '🎟️ Prix', value: 'À partir de 5,99 €', inline: true },
    ]);
  });

  it('omet les champs manquants et n’affiche jamais null', () => {
    const e = buildEventEmbed(
      makeEvent({ room: null, type: null, genres: [], minPrice: null, description: null, imageUrl: null }),
    ).toJSON();
    expect(e.fields?.map((f) => f.name)).toEqual(['📅 Date']);
    expect(e.description).toBeUndefined();
    expect(e.image).toBeUndefined();
    expect(JSON.stringify(e)).not.toMatch(/null|undefined/);
  });

  it('formate un prix entier sans perdre les centimes', () => {
    const e = buildEventEmbed(makeEvent({ minPrice: 12 })).toJSON();
    expect(e.fields?.at(-1)?.value).toBe('À partir de 12,00 €');
  });

  it('tronque titre, description et fields aux limites Discord', () => {
    const e = buildEventEmbed(
      makeEvent({ title: 'T'.repeat(300), description: 'D'.repeat(5000), genres: Array(400).fill('Techno') }),
    ).toJSON();
    expect(e.title).toHaveLength(256);
    expect(e.title?.endsWith('…')).toBe(true);
    expect(e.description).toHaveLength(4096);
    expect(e.description?.endsWith('…')).toBe(true);
    const genres = e.fields?.find((f) => f.name === '🎶 Genres');
    expect(genres?.value.length).toBeLessThanOrEqual(1024);
  });
});
