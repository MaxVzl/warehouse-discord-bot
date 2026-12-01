// Sauvegarde des pages réelles du site dans tests/fixtures/ pour les tests de parsing.
// Usage : pnpm fixtures:save <slug> [<slug>...]
import { mkdir, writeFile } from 'node:fs/promises';

const BASE = 'https://www.warehouse-nantes.fr';
const USER_AGENT = 'WarehouseDiscordBot/1.0 (+https://github.com/MaxVzl/warehouse-discord-bot)';
const DELAY_MS = 2000;

async function save(url: string, file: string): Promise<void> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  await writeFile(file, await res.text());
  console.log(`${file} ← ${url}`);
}

await mkdir('tests/fixtures', { recursive: true });
await save(`${BASE}/event`, 'tests/fixtures/list.html');
for (const slug of process.argv.slice(2)) {
  await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
  await save(`${BASE}/event/${slug}`, `tests/fixtures/event-${slug}.html`);
}
