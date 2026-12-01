import type { EventSource } from './source/warehouse.js';
import type { EventsRepo } from './store/events-repo.js';
import { eventUrl, type WarehouseEvent } from './types.js';

export type Publisher = { publish(ev: WarehouseEvent): Promise<string> }; // → id du message Discord
export type Alerter = { send(text: string): Promise<void> };

export type CycleResult =
  | { status: 'ok'; posted: number; seeded: number; skipped: number; parseFailures: number }
  | { status: 'failed'; reason: string }
  | { status: 'skipped' }; // un cycle tourne déjà

type Log = (obj: object, msg: string) => void;

const ALERT_AFTER_FAILURES = 2;
// Au-delà, un event illisible est abandonné pour ne pas bloquer les alertes sur un seul slug
const MAX_PARSE_ATTEMPTS = 3;

export function createCheckCycle(deps: {
  source: EventSource;
  repo: EventsRepo;
  publisher: Publisher;
  alerter: Alerter;
  excludedTypes: string[];
  postExistingOnFirstRun: boolean;
  now?: () => Date;
  logger: { info: Log; warn: Log; error: Log };
}): { run(): Promise<CycleResult> } {
  const { source, repo, publisher, alerter, logger } = deps;
  const now = deps.now ?? (() => new Date());
  const excluded = new Set(deps.excludedTypes);
  let running = false;
  let consecutiveFailures = 0;
  let alerted = false;
  const parseAttempts = new Map<string, number>();

  async function check(): Promise<CycleResult> {
    let slugs: string[];
    try {
      slugs = await source.listSlugs();
    } catch (error) {
      return { status: 'failed', reason: `liste inaccessible : ${errorMessage(error)}` };
    }
    if (slugs.length === 0) return { status: 'failed', reason: '0 event trouvé sur /event' };

    // Le seed reste actif tant qu'une passe complète n'a pas abouti (survit à un redémarrage en cours de seed)
    const firstRun = !repo.isSeedDone();
    const seeding = firstRun && !deps.postExistingOnFirstRun;
    const newSlugs = slugs.filter((slug) => !repo.isKnown(slug));
    const result = { status: 'ok' as const, posted: 0, seeded: 0, skipped: 0, parseFailures: 0 };
    const toPost: WarehouseEvent[] = [];

    for (const slug of newSlugs) {
      let ev: WarehouseEvent;
      try {
        ev = await source.getEvent(slug);
      } catch (error) {
        result.parseFailures++;
        await handleParseFailure(slug, error, seeding);
        continue;
      }
      parseAttempts.delete(slug);
      if (seeding) {
        repo.markSeen(ev, { seeded: true });
        result.seeded++;
      } else if ((ev.endsAt ?? ev.startsAt) < now() || (ev.type !== null && excluded.has(ev.type))) {
        repo.markSeen(ev, { seeded: false });
        result.skipped++;
      } else {
        toPost.push(ev);
      }
    }

    if (firstRun) repo.markSeedDone();
    if (newSlugs.length > 0 && result.parseFailures === newSlugs.length) {
      return { status: 'failed', reason: `parsing : ${newSlugs.length}/${newSlugs.length} nouveaux events illisibles` };
    }

    toPost.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    let lastPostError: unknown;
    for (const ev of toPost) {
      try {
        repo.markPosted(ev, await publisher.publish(ev));
        result.posted++;
      } catch (error) {
        lastPostError = error;
        logger.error({ slug: ev.slug, err: errorMessage(error) }, 'post Discord en échec, retenté au prochain cycle');
      }
    }
    if (toPost.length > 0 && result.posted === 0) {
      return { status: 'failed', reason: `post Discord en échec : ${errorMessage(lastPostError)}` };
    }
    return result;
  }

  async function handleParseFailure(slug: string, error: unknown, seeding: boolean): Promise<void> {
    if (seeding) {
      // Event déjà en ligne au premier lancement : on l'enregistre quand même pour ne jamais le poster
      repo.markUnparsable(slug, { seeded: true });
      logger.warn({ slug, err: errorMessage(error) }, 'event illisible pendant le seed, enregistré sans post');
      return;
    }
    const attempts = (parseAttempts.get(slug) ?? 0) + 1;
    if (attempts < MAX_PARSE_ATTEMPTS) {
      parseAttempts.set(slug, attempts);
      logger.warn({ slug, attempts, err: errorMessage(error) }, 'event illisible, retenté au prochain cycle');
      return;
    }
    parseAttempts.delete(slug);
    repo.markUnparsable(slug, { seeded: false });
    logger.error({ slug, err: errorMessage(error) }, `event abandonné après ${attempts} tentatives`);
    await notify(`⚠️ Event illisible abandonné après ${attempts} tentatives : ${eventUrl(slug)} — ${errorMessage(error)}`);
  }

  async function notify(text: string): Promise<boolean> {
    try {
      await alerter.send(text);
      return true;
    } catch (error) {
      logger.error({ err: errorMessage(error) }, "envoi de l'alerte en échec");
      return false;
    }
  }

  async function track(result: CycleResult): Promise<void> {
    if (result.status === 'ok') {
      consecutiveFailures = 0;
      if (alerted && (await notify('✅ scraping OK'))) alerted = false;
      return;
    }
    if (result.status !== 'failed') return;
    consecutiveFailures++;
    if (consecutiveFailures >= ALERT_AFTER_FAILURES && !alerted) {
      const at = now().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });
      alerted = await notify(
        `⚠️ Scraping Warehouse en échec (${consecutiveFailures} cycles consécutifs) — ${result.reason} — ${at}`,
      );
    }
  }

  return {
    async run() {
      if (running) return { status: 'skipped' };
      running = true;
      try {
        let result: CycleResult;
        try {
          result = await check();
        } catch (error) {
          result = { status: 'failed', reason: `erreur inattendue : ${errorMessage(error)}` };
        }
        await track(result);
        return result;
      } finally {
        running = false;
      }
    },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
