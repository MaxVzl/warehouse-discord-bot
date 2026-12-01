# Bot Discord Warehouse — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un bot discord.js qui scrape `warehouse-nantes.fr/event` toutes les 6 h, poste un embed par nouvel event dans un channel, et alerte quand le scraping casse.

**Architecture:** Process Node permanent (gateway, intent `Guilds`) avec `node-cron`. Trois modules à plat : `source/` (HTTP + parsing, ignore Discord), `store/` (SQLite, ignore Discord), `discord/` (embed, publication, alertes). `check-cycle.ts` orchestre un cycle à partir d'interfaces injectées, ce qui le rend testable sans réseau ni Discord.

**Tech Stack:** Node.js LTS (22), TypeScript, pnpm, discord.js v14, cheerio, node-cron, better-sqlite3, zod, vitest, pino.

**Spec:** `docs/specs/2026-12-01-bot-discord-warehouse-design.md`

## Recon du HTML brut (2026-12-01) — tranche les points ouverts du §4 / §16

- **Liste** `/event` : 47 `article.card.event-card`, **pas de pagination**. Le contrôleur `infinite_scroll` est déclaré dans l'importmap mais pas monté sur la page. Chaque slug apparaît **2 fois** (lien de la carte + bouton « Billetterie ») : dédupliquer. Sélecteur : `article.event-card a[href^="/event/"]`, slug = dernier segment du path.
- **Page event** : il y a un **JSON-LD `@type: "Event"`** (un 2ᵉ bloc `NightClub` est présent, à ignorer). On en tire : `name`, `url`, `description`, `image`, `startDate` / `endDate` en ISO avec offset (`2026-12-03T23:59:00+01:00`), `offers[].price` (chaîne `"5.99"`). **Aucun parsing de date en français nécessaire.**
- Pris dans le HTML (absents du JSON-LD) :
  - **Type + genres** : `h1 + div .fs-pill`. La première pill porte `border-secondary` et donne le type (`Soirée`), les autres sont les genres.
  - **Salle** : section concept `section.bg-black h2` (`Room 2`). Absente → `null`.
- Le JSON-LD de l'exemple ne contient pas d'offre à 0 €. Le filtre `price > 0` reste en place par sécurité.

## Global Constraints

- User-Agent : `WarehouseDiscordBot/1.0 (+https://github.com/MaxVzl/warehouse-discord-bot)` ; ≥ 1,5 s entre deux requêtes HTTP.
- 1 fetch de la liste par cycle, puis uniquement les pages des **nouveaux** slugs.
- Cron par défaut `0 */6 * * *`, timezone `Europe/Paris`.
- `source/` et `store/` n'importent jamais `discord.js`.
- On enregistre un slug **après** un post Discord réussi, jamais avant.
- Jamais `null` / `undefined` dans un embed : un champ manquant n'est pas affiché.
- Pas de requête vers le vrai site dans `pnpm test`.
- ESM (`"type": "module"`), `strict: true`.

## Review Focus

1. **Cycles qui se chevauchent** : le cycle de démarrage tourne encore quand le cron se déclenche → double post. Attendu : un `run()` lancé pendant un autre retourne `skipped` sans rien faire (test dans la Task 6).
2. **Event en cours** (commencé hier à 23:59, il est 02:00) : il n'est pas « passé » tant que `endsAt` n'est pas atteint. On compare `endsAt ?? startsAt` à `now` (test dans la Task 6).
3. **Limites d'embed Discord** : description > 4096, titre > 256, value de field > 1024. Attendu : troncature avec `…` au lieu d'un rejet de l'API, qui produirait une boucle de retentatives (test dans la Task 5).
4. **L'alerte elle-même échoue** (Discord indisponible) : `run()` ne rejette jamais, ce qui évite un unhandled rejection dans le callback cron et le crash du conteneur (test dans la Task 6).
5. **JSON-LD sans `offers` ou sans `endDate`** : `minPrice` / `endsAt` valent `null`, pas d'exception (test dans la Task 3).

---

## Structure des fichiers

```
package.json, tsconfig.json, vitest.config.ts, .env.example, .gitignore, .dockerignore
Dockerfile, docker-compose.yml, README.md
src/
  types.ts               # WarehouseEvent
  config.ts              # zod
  logger.ts              # pino
  source/fetch.ts        # createFetcher
  source/parse-list.ts   # parseEventList
  source/parse-event.ts  # parseEventPage, ParseError
  source/warehouse.ts    # createWarehouseSource (fetch + parse) → EventSource
  store/db.ts            # openDb + migrations
  store/events-repo.ts   # createEventsRepo
  discord/client.ts      # createClient
  discord/embed.ts       # buildEventEmbed (pur, testable)
  discord/publish.ts     # createPublisher
  discord/alert.ts       # createAlerter
  check-cycle.ts         # createCheckCycle
  index.ts               # bootstrap
scripts/check-live.ts    # pnpm check:live
scripts/save-fixtures.ts # pnpm fixtures:save
tests/fixtures/*.html
tests/**/*.test.ts
```

---

### Task 1: Scaffold, config et fixtures

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore` (`node_modules`, `dist`, `data`, `.env`), `.env.example`, `src/types.ts`, `src/config.ts`, `src/logger.ts`, `scripts/save-fixtures.ts`, `tests/fixtures/`
- Test: `tests/config.test.ts`

**Interfaces:**
- Produces:
  - `src/types.ts` : `type WarehouseEvent` exactement comme au §6 de la spec.
  - `loadConfig(env: NodeJS.ProcessEnv, argv: string[]): Config`, avec
    `Config = { discordToken: string; eventsChannelId: string; alertChannelId: string; checkCron: string; excludedTypes: string[]; postExistingOnFirstRun: boolean; dbPath: string; tz: string }`
  - `logger` (instance pino) exporté par `src/logger.ts`.
- Scripts `package.json` : `build` (tsc → `dist/`), `start` (`node dist/index.js`), `dev` (`tsx watch src/index.ts`), `test` (`vitest run`), `check:live` (`tsx scripts/check-live.ts`), `fixtures:save` (`tsx scripts/save-fixtures.ts`).

- [ ] **Step 1 : `git init` déjà fait. `pnpm init`, puis installer les deps** : `discord.js cheerio node-cron better-sqlite3 zod pino` ; en dev : `typescript tsx vitest @types/node @types/better-sqlite3 @types/node-cron pino-pretty`. Dans `package.json`, `"type": "module"` et `"engines": { "node": ">=22" }`.

- [ ] **Step 2 : écrire `tests/config.test.ts`**

```ts
const base = { DISCORD_TOKEN: 't', EVENTS_CHANNEL_ID: '111' };
it('applique les défauts', () => {
  expect(loadConfig(base, [])).toEqual({
    discordToken: 't', eventsChannelId: '111', alertChannelId: '111',
    checkCron: '0 */6 * * *', excludedTypes: [], postExistingOnFirstRun: false,
    dbPath: './data/bot.db', tz: 'Europe/Paris',
  });
});
it('découpe EXCLUDED_TYPES et trim', () =>
  expect(loadConfig({ ...base, EXCLUDED_TYPES: 'Boum, Atelier Actives ,' }, []).excludedTypes)
    .toEqual(['Boum', 'Atelier Actives']));
it('POST_EXISTING_ON_FIRST_RUN=true ou --post-existing', () => {
  expect(loadConfig({ ...base, POST_EXISTING_ON_FIRST_RUN: 'true' }, []).postExistingOnFirstRun).toBe(true);
  expect(loadConfig(base, ['--post-existing']).postExistingOnFirstRun).toBe(true);
});
it('rejette un token manquant', () => expect(() => loadConfig({ EVENTS_CHANNEL_ID: '1' }, [])).toThrow(/DISCORD_TOKEN/));
it('rejette un cron invalide', () => expect(() => loadConfig({ ...base, CHECK_CRON: 'nope' }, [])).toThrow(/CHECK_CRON/));
```

- [ ] **Step 3 : `pnpm test` → FAIL (module introuvable).**

- [ ] **Step 4 : implémenter `loadConfig`** avec zod. Valider `CHECK_CRON` via `cron.validate` de node-cron. Les messages d'erreur doivent nommer la variable.

- [ ] **Step 5 : `pnpm test` → PASS.**

- [ ] **Step 6 : écrire `scripts/save-fixtures.ts`** (UA de la Global Constraint, 2 s de pause entre requêtes). Il enregistre `tests/fixtures/list.html` et `tests/fixtures/event-<slug>.html` pour les slugs passés en argument. Le lancer avec `trip-to-core-variatek-event`, puis avec un event sans section concept et/ou sans genre (le repérer en ouvrant quelques pages de type Concert ; noter le slug retenu dans le commit). Vérifier : `ls tests/fixtures` → `list.html` + au moins 2 `event-*.html`.

- [ ] **Step 7 : `.env.example`** avec toutes les variables du §11 de la spec. Commit : `chore: scaffold project, config and HTML fixtures`.

---

### Task 2: Parsing de la liste

**Files:** Create `src/source/parse-list.ts` · Test `tests/source/parse-list.test.ts`

**Interfaces:** Produces `parseEventList(html: string): string[]` : slugs uniques, dans l'ordre d'apparition.

- [ ] **Step 1 : tests**

```ts
const html = readFileSync('tests/fixtures/list.html', 'utf8');
it('extrait 47 slugs uniques', () => {
  const slugs = parseEventList(html);
  expect(slugs).toHaveLength(47);
  expect(new Set(slugs).size).toBe(47);
  expect(slugs).toContain('trip-to-core-variatek-event');
});
it('ignore les liens hors cartes event et nettoie query/hash', () =>
  expect(parseEventList('<a href="/event/x">nav</a><article class="event-card"><a href="/event/a-b?x=1#t">a</a></article>'))
    .toEqual(['a-b']));
it('page sans carte → []', () => expect(parseEventList('<html></html>')).toEqual([]));
```

- [ ] **Step 2 : lancer `pnpm vitest run tests/source/parse-list.test.ts` → FAIL.**
- [ ] **Step 3 : implémenter avec cheerio**, sélecteur `article.event-card a[href^="/event/"]`.
- [ ] **Step 4 : relancer → PASS.**
- [ ] **Step 5 : commit** `feat(source): parse event list`.

---

### Task 3: Parsing d'une page event

**Files:** Create `src/source/parse-event.ts` · Test `tests/source/parse-event.test.ts`

**Interfaces:**
- Consumes : `WarehouseEvent` (Task 1).
- Produces : `class ParseError extends Error` ; `parseEventPage(html: string, slug: string): WarehouseEvent`. Lève `ParseError` si le JSON-LD `Event` est absent, ou s'il manque `name` ou un `startDate` valide.

Règles : chercher, parmi tous les `script[type="application/ld+json"]`, l'objet dont `@type === 'Event'` (un script peut contenir un tableau ou un `@graph`). `url` = `https://www.warehouse-nantes.fr/event/${slug}`. `minPrice` = min des `Number(offer.price)` > 0, `null` s'il n'y en a pas (`offers` peut être un objet seul). `description` / `imageUrl` viennent du JSON-LD, avec repli sur `og:description` / `og:image`. Type, genres et salle : voir la section Recon.

- [ ] **Step 1 : tests**

```ts
it('event complet (trip-to-core)', () => {
  const ev = parseEventPage(fixture('trip-to-core-variatek-event'), 'trip-to-core-variatek-event');
  expect(ev).toMatchObject({
    slug: 'trip-to-core-variatek-event',
    url: 'https://www.warehouse-nantes.fr/event/trip-to-core-variatek-event',
    title: 'Trip To Core - Variatek event', room: 'Room 2', type: 'Soirée',
    genres: ['Acid', 'Frenchcore', 'Gabber', 'Mental', 'Uptempo'], minPrice: 5.99,
  });
  expect(ev.startsAt.toISOString()).toBe('2026-12-03T22:59:00.000Z');
  expect(ev.endsAt?.toISOString()).toBe('2026-12-04T04:30:00.000Z'); // fin le lendemain
  expect(ev.imageUrl).toMatch(/\.webp$/);
  expect(ev.description).toContain('Room 2');
});
it('event sans salle / sans genres (2e fixture)', () => { /* room null et/ou genres [] selon la fixture retenue */ });
it('offres à 0 € ignorées, aucune offre → null, pas de endDate → null', () => {
  // HTML minimal construit dans le test : JSON-LD Event + h1
  expect(parseEventPage(page({ offers: [{ price: '0.00' }, { price: '12.5' }] }), 's').minPrice).toBe(12.5);
  const ev = parseEventPage(page({ offers: undefined, endDate: undefined }), 's');
  expect(ev.minPrice).toBeNull(); expect(ev.endsAt).toBeNull();
});
it('pas de JSON-LD Event → ParseError', () =>
  expect(() => parseEventPage('<html><h1>x</h1></html>', 's')).toThrow(ParseError));
```

(`fixture(slug)` et `page(overrides)` sont des helpers locaux au fichier de test.)

- [ ] **Step 2 : lancer → FAIL.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : relancer → PASS.**
- [ ] **Step 5 : commit** `feat(source): parse event page from JSON-LD`.

---

### Task 4: Fetch poli, source Warehouse, `check:live`

**Files:** Create `src/source/fetch.ts`, `src/source/warehouse.ts`, `scripts/check-live.ts` · Test `tests/source/fetch.test.ts`

**Interfaces:**
- Consumes : `parseEventList`, `parseEventPage`.
- Produces :
  - `createFetcher(opts: { userAgent: string; minDelayMs: number; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> }): { getText(url: string): Promise<string> }`. Lève `HttpError` (`status: number`) si la réponse n'est pas ok ; timeout de 20 s (`AbortSignal.timeout`).
  - `type EventSource = { listSlugs(): Promise<string[]>; getEvent(slug: string): Promise<WarehouseEvent> }`
  - `createWarehouseSource(fetcher): EventSource`, base `https://www.warehouse-nantes.fr`.

- [ ] **Step 1 : tests (fetch mocké, `sleep` espionné)**

```ts
it('envoie le User-Agent', async () => { /* fetchImpl reçoit headers['User-Agent'] === ua */ });
it('attend minDelayMs entre deux requêtes, pas avant la première', async () => {
  // 2 appels getText → sleep appelé une seule fois avec une valeur ≤ minDelayMs et > 0
});
it('HTTP 503 → HttpError avec status 503', async () => { /* rejects.toMatchObject({ status: 503 }) */ });
```

- [ ] **Step 2 : lancer → FAIL.**
- [ ] **Step 3 : implémenter** fetch, puis `warehouse.ts` (assemblage sans logique, non testé à part).
- [ ] **Step 4 : relancer → PASS.**
- [ ] **Step 5 : écrire `scripts/check-live.ts`.** Il liste les slugs, parse les 3 premiers, affiche le JSON, ne poste rien. Lancer `pnpm check:live` : on attend > 0 slugs et 3 events avec `title` et `startsAt`.
- [ ] **Step 6 : commit** `feat(source): polite fetcher, warehouse source, check:live`.

---

### Task 5: Store SQLite et embed Discord

Deux briques pures et indépendantes, regroupées parce que chacune est petite.

**Files:** Create `src/store/db.ts`, `src/store/events-repo.ts`, `src/discord/embed.ts` · Test `tests/store/events-repo.test.ts`, `tests/discord/embed.test.ts`

**Interfaces:**
- Produces :
  - `openDb(path: string): Database` : crée le dossier parent, `journal_mode = WAL`, migrations versionnées via `PRAGMA user_version` (v1 = la table `events` du §6 de la spec, à l'identique). `':memory:'` accepté.
  - `type EventsRepo = { isEmpty(): boolean; isKnown(slug: string): boolean; markSeen(ev: WarehouseEvent, opts: { seeded: boolean }): void; markPosted(ev: WarehouseEvent, messageId: string): void }`
  - `createEventsRepo(db: Database): EventsRepo`. `markSeen` / `markPosted` font un upsert ; `first_seen_at` n'est jamais écrasé.
  - `buildEventEmbed(ev: WarehouseEvent): EmbedBuilder` (de `discord.js`, autorisé ici puisqu'on est dans `discord/`).

- [ ] **Step 1 : tests du repo (`openDb(':memory:')`)**

```ts
it('vide au départ', () => expect(repo.isEmpty()).toBe(true));
it('markSeen seeded → connu, seeded=1, posted_at NULL', ...);
it('markPosted → discord_message_id + posted_at renseignés', ...);
it('rouvrir le même fichier ne rejoue pas la migration et conserve les lignes', ...); // fichier tmp
```

- [ ] **Step 2 : tests de l'embed**

```ts
it('embed complet', () => {
  const e = buildEventEmbed(fullEvent).toJSON();
  expect(e.title).toBe(fullEvent.title); expect(e.url).toBe(fullEvent.url);
  expect(e.footer?.text).toBe('Warehouse Nantes'); expect(e.image?.url).toBe(fullEvent.imageUrl);
  const unix = Math.floor(fullEvent.startsAt.getTime() / 1000);
  expect(e.fields).toEqual([
    { name: '📅 Date', value: `<t:${unix}:F>\n<t:${unix}:R>`, inline: true },
    { name: '📍 Salle', value: 'Room 2', inline: true },
    { name: '🏷️ Type', value: 'Soirée', inline: true },
    { name: '🎶 Genres', value: 'Acid · Frenchcore', inline: true },
    { name: '🎟️ Prix', value: 'À partir de 5,99 €', inline: true },
  ]);
});
it('champs manquants omis, jamais "null"', () => {
  const e = buildEventEmbed({ ...fullEvent, room: null, type: null, genres: [], minPrice: null, description: null, imageUrl: null }).toJSON();
  expect(e.fields!.map(f => f.name)).toEqual(['📅 Date']);
  expect(JSON.stringify(e)).not.toMatch(/null|undefined/);
});
it('tronque titre 256 / description 4096 / field 1024 avec …', ...);
```

Le prix est formaté avec `Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })`. Attention, la sortie contient une espace insécable : normaliser dans le test ou dans le code. Couleur fixe : `0xE4002B`.

- [ ] **Step 3 : lancer → FAIL.**
- [ ] **Step 4 : implémenter.**
- [ ] **Step 5 : relancer → PASS.**
- [ ] **Step 6 : commit** `feat: sqlite events store and event embed`.

---

### Task 6: Cycle de vérification et alertes

**Files:** Create `src/check-cycle.ts` · Test `tests/check-cycle.test.ts`

**Interfaces:**
- Consumes : `EventSource` (Task 4), `EventsRepo` (Task 5), `WarehouseEvent`.
- Produces :

```ts
type Publisher = { publish(ev: WarehouseEvent): Promise<string> }; // → id du message
type Alerter = { send(text: string): Promise<void> };
type CycleResult =
  | { status: 'ok'; posted: number; seeded: number; skipped: number; parseFailures: number }
  | { status: 'failed'; reason: string }
  | { status: 'skipped' }; // un cycle tourne déjà
createCheckCycle(deps: {
  source: EventSource; repo: EventsRepo; publisher: Publisher; alerter: Alerter;
  excludedTypes: string[]; postExistingOnFirstRun: boolean;
  now?: () => Date; logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}): { run(): Promise<CycleResult> }
```

Comportement (spec §5, §7) :
- `listSlugs` lève une erreur ou renvoie `[]` → échec (`reason` = message HTTP, ou `0 event`), rien n'est écrit en base.
- Base vide et `!postExistingOnFirstRun` → seed : parse chaque slug, `markSeen(ev, { seeded: true })`, aucun post. Avec le flag, on poste normalement.
- Nouveaux slugs : parse ; en cas d'échec, `warn` et le slug n'est pas marqué. Event passé (`(endsAt ?? startsAt) < now()`) ou type dans `excludedTypes` → `markSeen(seeded: false)`. Sinon, collecter, **trier par `startsAt`**, puis `publish` → `markPosted`. Si `publish` échoue : `error` log, slug non marqué, on continue avec les suivants.
- Il y a de nouveaux slugs et **tous** échouent au parsing → échec (`reason` = `parsing`).
- Compteur d'échecs consécutifs : à 2, `alerter.send` avec la raison et l'heure (`toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })`). Une seule alerte par panne. Premier cycle ok après une alerte → `alerter.send('✅ scraping OK')`.
- Verrou : un `run()` concurrent renvoie `{ status: 'skipped' }`.
- `run()` ne rejette jamais (try/catch global, y compris autour de `alerter.send`).

- [ ] **Step 1 : tests avec des fakes en mémoire** (`fakeSource(events)`, repo réel sur `openDb(':memory:')`, `fakePublisher` qui enregistre les appels et sait échouer sur demande, `fakeAlerter`)

```ts
it('premier lancement : seed sans post');
it('premier lancement avec postExistingOnFirstRun : poste tout');
it('ne poste que les nouveaux slugs, dans l’ordre chronologique');
it('0 slug → failed, rien écrit');
it('publish en échec → slug non marqué, re-posté au cycle suivant');
it('type exclu → vu, pas posté');
it('event passé → vu, pas posté ; event en cours (endsAt futur) → posté'); // Review Focus 2
it('un parse en échec sur deux → ok, l’autre posté ; tous en échec → failed');
it('alerte au 2e échec seulement, pas au 3e, puis "✅ scraping OK" au retour');
it('alerter.send qui rejette → run() résout quand même');               // Review Focus 4
it('deux run() concurrents → un seul post, le second renvoie skipped'); // Review Focus 1
```

- [ ] **Step 2 : lancer → FAIL.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : relancer → PASS** (et `pnpm test` en entier).
- [ ] **Step 5 : commit** `feat: check cycle with seeding, exclusions and failure alerts`.

---

### Task 7: Câblage Discord, bootstrap, Docker

**Files:** Create `src/discord/client.ts`, `src/discord/publish.ts`, `src/discord/alert.ts`, `src/index.ts`, `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `README.md`

**Interfaces:**
- Consumes : tout ce qui précède.
- Produces :
  - `createClient(): Client` avec `intents: [GatewayIntentBits.Guilds]`.
  - `createPublisher(client, channelId): Publisher`, qui fetch le channel et vérifie `isSendable()`.
  - `createAlerter(client, channelId): Alerter`.

`index.ts` : `loadConfig(process.env, process.argv)` → `openDb` → `client.login` → au `ClientReady`, `cycle.run()` immédiatement puis `cron.schedule(checkCron, () => void cycle.run(), { timezone: tz })`. Sur SIGTERM / SIGINT : `task.stop()`, `client.destroy()`, `db.close()`, `process.exit(0)`. Logger le `CycleResult` de chaque cycle.

- [ ] **Step 1 : implémenter le câblage.** Pas de test unitaire : la logique testable est dans les tâches précédentes. `pnpm build` doit passer sans erreur.
- [ ] **Step 2 : Dockerfile multi-stage** sur `node:22-bookworm-slim` (build et runtime sur la même base, à cause du binaire natif de better-sqlite3) : `corepack enable`, `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm prune --prod`, puis copie de `dist` + `node_modules` dans le runtime, `USER node`, `CMD ["node","dist/index.js"]`. `docker-compose.yml` : `restart: unless-stopped`, `env_file: .env`, `volumes: ["./data:/app/data"]`, `DB_PATH=/app/data/bot.db`.
- [ ] **Step 3 : vérifier** `docker compose build`. Puis, avec un vrai `.env` sur un channel de test : `docker compose up`. Attendu dans les logs : ready, puis un cycle `ok` avec `seeded: 47` (environ) et 0 post.
- [ ] **Step 4 : vérifier les critères d'acceptation** du §15 de la spec à la main :
  - `docker compose restart` → cycle `ok`, `posted: 0` (pas de doublon) ;
  - supprimer une ligne en base (`sqlite3 data/bot.db "delete from events where slug=(select slug from events order by starts_at desc limit 1)"`), redémarrer → l'event est posté avec un embed complet ;
  - couper le réseau (`CHECK_CRON="*/1 * * * *"` + `docker network disconnect`) → alerte au 2ᵉ cycle, puis « ✅ scraping OK » après reconnexion.
- [ ] **Step 5 : README.** Setup Discord (§12 de la spec, permissions View Channel / Send Messages / Embed Links), variables d'env, `pnpm check:live`, `pnpm fixtures:save`, déploiement.
- [ ] **Step 6 : commit** `feat: discord wiring, bootstrap and docker deployment`.
