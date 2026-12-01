import * as cheerio from 'cheerio';
import type { WarehouseEvent } from '../types.js';

export const BASE_URL = 'https://www.warehouse-nantes.fr';

export class ParseError extends Error {
  override name = 'ParseError';
}

type JsonLdEvent = {
  name?: unknown;
  description?: unknown;
  image?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  offers?: unknown;
};

/** HTML d'une page /event/<slug> → WarehouseEvent. Lève ParseError si l'essentiel manque. */
export function parseEventPage(html: string, slug: string): WarehouseEvent {
  const $ = cheerio.load(html);
  const ld = findJsonLdEvent($);
  if (!ld) throw new ParseError(`${slug} : aucun JSON-LD Event`);

  const title = decodeEntities(asString(ld.name));
  if (!title) throw new ParseError(`${slug} : nom absent`);
  const startsAt = parseDate(ld.startDate);
  if (!startsAt) throw new ParseError(`${slug} : startDate invalide (${String(ld.startDate)})`);

  const pills = $('h1')
    .first()
    .next('div')
    .find('.fs-pill')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);

  return {
    slug,
    url: `${BASE_URL}/event/${slug}`,
    title,
    startsAt,
    endsAt: parseDate(ld.endDate),
    room: $('section.bg-black h2').first().text().trim() || null,
    type: pills[0] ?? null,
    genres: pills.slice(1),
    minPrice: minPositivePrice(ld.offers),
    description:
      decodeEntities(asString(ld.description)) ?? asString($('meta[property="og:description"]').attr('content')),
    imageUrl: asString(ld.image) ?? asString($('meta[property="og:image"]').attr('content')),
  };
}

function findJsonLdEvent($: cheerio.CheerioAPI): JsonLdEvent | null {
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    let data: unknown;
    try {
      data = JSON.parse($(el).text());
    } catch {
      continue;
    }
    const candidates = Array.isArray(data) ? data : [data, ...asArray((data as { '@graph'?: unknown })?.['@graph'])];
    const event = candidates.find((c) => (c as { '@type'?: unknown })?.['@type'] === 'Event');
    if (event) return event as JsonLdEvent;
  }
  return null;
}

function minPositivePrice(offers: unknown): number | null {
  const prices = asArray(offers)
    .map((offer) => Number((offer as { price?: unknown })?.price))
    .filter((price) => Number.isFinite(price) && price > 0);
  return prices.length ? Math.min(...prices) : null;
}

function parseDate(value: unknown): Date | null {
  const str = asString(value);
  if (!str) return null;
  const date = new Date(str);
  return Number.isNaN(date.getTime()) ? null : date;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asArray(value: unknown): unknown[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function decodeEntities(value: string | null): string | null {
  return value && cheerio.load(`<p>${value}</p>`)('p').text();
}
