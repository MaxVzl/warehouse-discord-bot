// Vérifie les sélecteurs contre le vrai site, sans rien poster.
// Usage : pnpm check:live [nombre d'events à parser, défaut 3]
import { createFetcher, USER_AGENT } from '../src/source/fetch.js';
import { createWarehouseSource } from '../src/source/warehouse.js';

const count = Number(process.argv[2] ?? 3);
const source = createWarehouseSource(createFetcher({ userAgent: USER_AGENT, minDelayMs: 1500 }));

const slugs = await source.listSlugs();
console.log(`${slugs.length} slugs trouvés sur /event`);
if (slugs.length === 0) process.exit(1);

let failures = 0;
for (const slug of slugs.slice(0, count)) {
  try {
    console.log(JSON.stringify(await source.getEvent(slug), null, 2));
  } catch (error) {
    failures++;
    console.error(`✗ ${slug} :`, error);
  }
}
process.exit(failures ? 1 : 0);
