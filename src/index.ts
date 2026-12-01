import { Events } from 'discord.js';
import cron from 'node-cron';
import { createCheckCycle } from './check-cycle.js';
import { loadConfig } from './config.js';
import { createAlerter } from './discord/alert.js';
import { createClient } from './discord/client.js';
import { registerLikeInteraction } from './discord/like-interaction.js';
import { createLikesPort } from './discord/likes-port.js';
import { createPublisher } from './discord/publish.js';
import { createLikesService } from './likes/likes-service.js';
import { logger } from './logger.js';
import { createFetcher, USER_AGENT } from './source/fetch.js';
import { createWarehouseSource } from './source/warehouse.js';
import { openDb } from './store/db.js';
import { createEventsRepo } from './store/events-repo.js';
import { createLikesRepo } from './store/likes-repo.js';

const config = loadConfig(process.env, process.argv);
const db = openDb(config.dbPath);
const client = createClient();
const eventsRepo = createEventsRepo(db);

const cycle = createCheckCycle({
  source: createWarehouseSource(createFetcher({ userAgent: USER_AGENT, minDelayMs: 1500 })),
  repo: eventsRepo,
  publisher: createPublisher(client, config.eventsChannelId),
  alerter: createAlerter(client, config.alertChannelId),
  excludedTypes: config.excludedTypes,
  postExistingOnFirstRun: config.postExistingOnFirstRun,
  logger,
});

const likes = createLikesService({
  events: eventsRepo,
  likes: createLikesRepo(db),
  port: createLikesPort(client, config.eventsChannelId, config.likedChannelId),
  logger,
});
registerLikeInteraction(client, likes, logger);

async function runCycle(trigger: 'startup' | 'cron'): Promise<void> {
  const startedAt = Date.now();
  const result = await cycle.run();
  const log = { trigger, durationMs: Date.now() - startedAt, ...result };
  if (result.status === 'failed') logger.warn(log, 'cycle en échec');
  else logger.info(log, 'cycle terminé');
  if (result.status !== 'skipped') await likes.afterCycle();
}

let task: ReturnType<typeof cron.schedule> | undefined;

client.once(Events.ClientReady, (ready) => {
  logger.info({ user: ready.user.tag, cron: config.checkCron }, 'bot connecté');
  // Le bouton ❤️ est posé sur les posts existants avant le premier cycle
  void likes.backfill().then(() => runCycle('startup'));
  task = cron.schedule(config.checkCron, () => void runCycle('cron'), { timezone: config.tz });
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'arrêt en cours');
  await task?.stop();
  await client.destroy();
  db.close();
  process.exit(0);
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

await client.login(config.discordToken);
