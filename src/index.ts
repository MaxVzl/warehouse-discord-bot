import { Events } from 'discord.js';
import cron from 'node-cron';
import { createCheckCycle } from './check-cycle.js';
import { loadConfig } from './config.js';
import { createAlerter } from './discord/alert.js';
import { createClient } from './discord/client.js';
import { createPublisher } from './discord/publish.js';
import { logger } from './logger.js';
import { createFetcher, USER_AGENT } from './source/fetch.js';
import { createWarehouseSource } from './source/warehouse.js';
import { openDb } from './store/db.js';
import { createEventsRepo } from './store/events-repo.js';

const config = loadConfig(process.env, process.argv);
const db = openDb(config.dbPath);
const client = createClient();

const cycle = createCheckCycle({
  source: createWarehouseSource(createFetcher({ userAgent: USER_AGENT, minDelayMs: 1500 })),
  repo: createEventsRepo(db),
  publisher: createPublisher(client, config.eventsChannelId),
  alerter: createAlerter(client, config.alertChannelId),
  excludedTypes: config.excludedTypes,
  postExistingOnFirstRun: config.postExistingOnFirstRun,
  logger,
});

async function runCycle(trigger: 'startup' | 'cron'): Promise<void> {
  const startedAt = Date.now();
  const result = await cycle.run();
  const log = { trigger, durationMs: Date.now() - startedAt, ...result };
  if (result.status === 'failed') logger.warn(log, 'cycle en échec');
  else logger.info(log, 'cycle terminé');
}

let task: ReturnType<typeof cron.schedule> | undefined;

client.once(Events.ClientReady, (ready) => {
  logger.info({ user: ready.user.tag, cron: config.checkCron }, 'bot connecté');
  void runCycle('startup');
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
