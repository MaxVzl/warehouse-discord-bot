export const BASE_URL = 'https://www.warehouse-nantes.fr';

export const eventUrl = (slug: string) => `${BASE_URL}/event/${slug}`;

export type WarehouseEvent = {
  slug: string; // identifiant unique
  url: string; // https://www.warehouse-nantes.fr/event/<slug>
  title: string;
  startsAt: Date;
  endsAt: Date | null; // peut tomber le lendemain
  room: string | null; // "Room 1", "Room 2", "TDL"...
  type: string | null; // "Soirée", "Concert", ...
  genres: string[];
  minPrice: number | null; // en €, hors lignes à 0 €
  description: string | null;
  imageUrl: string | null;
};
