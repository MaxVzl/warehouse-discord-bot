import type { WarehouseEvent } from '../types.js';
import type { Fetcher } from './fetch.js';
import { parseEventList } from './parse-list.js';
import { BASE_URL, parseEventPage } from './parse-event.js';

export type EventSource = {
  listSlugs(): Promise<string[]>;
  getEvent(slug: string): Promise<WarehouseEvent>;
};

export function createWarehouseSource(fetcher: Fetcher): EventSource {
  return {
    async listSlugs() {
      return parseEventList(await fetcher.getText(`${BASE_URL}/event`));
    },
    async getEvent(slug) {
      return parseEventPage(await fetcher.getText(`${BASE_URL}/event/${encodeURIComponent(slug)}`), slug);
    },
  };
}
