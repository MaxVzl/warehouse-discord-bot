import type { WarehouseEvent } from '../../src/types.js';

export function makeEvent(overrides: Partial<WarehouseEvent> = {}): WarehouseEvent {
  const slug = overrides.slug ?? 'trip-to-core';
  return {
    slug,
    url: `https://www.warehouse-nantes.fr/event/${slug}`,
    title: 'Trip To Core',
    startsAt: new Date('2026-12-03T22:59:00.000Z'),
    endsAt: new Date('2026-12-04T04:30:00.000Z'),
    room: 'Room 2',
    type: 'Soirée',
    genres: ['Acid', 'Frenchcore'],
    minPrice: 5.99,
    description: 'Gabber et Frenchcore en Room 2',
    imageUrl: 'https://www.warehouse-nantes.fr/flyer.webp',
    ...overrides,
  };
}
