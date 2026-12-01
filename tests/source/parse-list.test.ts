import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseEventList } from '../../src/source/parse-list.js';

describe('parseEventList', () => {
  it('extrait les 47 slugs uniques de la page réelle', () => {
    const slugs = parseEventList(readFileSync('tests/fixtures/list.html', 'utf8'));
    expect(slugs).toHaveLength(47);
    expect(new Set(slugs).size).toBe(47);
    expect(slugs).toContain('trip-to-core-variatek-event');
    expect(slugs).toContain('hang-massive-en-concert-a-nantes-1');
  });

  it('ignore les liens hors cartes event et nettoie query et hash', () => {
    const html =
      '<a href="/event/x">nav</a><article class="card event-card"><a href="/event/a-b?x=1#t">a</a></article>';
    expect(parseEventList(html)).toEqual(['a-b']);
  });

  it('renvoie [] pour une page sans carte', () => {
    expect(parseEventList('<html></html>')).toEqual([]);
  });
});
