import cron from 'node-cron';
import { z } from 'zod';

const envSchema = z.object({
  DISCORD_TOKEN: z.string().min(1),
  EVENTS_CHANNEL_ID: z.string().min(1),
  ALERT_CHANNEL_ID: z.string().min(1).optional(),
  LIKED_CHANNEL_ID: z.string().min(1),
  CHECK_CRON: z
    .string()
    .default('0 */6 * * *')
    .refine((value) => cron.validate(value), 'expression cron invalide'),
  EXCLUDED_TYPES: z.string().default(''),
  POST_EXISTING_ON_FIRST_RUN: z.enum(['true', 'false']).default('false'),
  DB_PATH: z.string().min(1).default('./data/bot.db'),
  TZ: z.string().min(1).default('Europe/Paris'),
});

export type Config = {
  discordToken: string;
  eventsChannelId: string;
  alertChannelId: string;
  likedChannelId: string;
  checkCron: string;
  excludedTypes: string[];
  postExistingOnFirstRun: boolean;
  dbPath: string;
  tz: string;
};

export function loadConfig(env: NodeJS.ProcessEnv, argv: string[]): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Configuration invalide — ${details}`);
  }
  const e = parsed.data;
  return {
    discordToken: e.DISCORD_TOKEN,
    eventsChannelId: e.EVENTS_CHANNEL_ID,
    alertChannelId: e.ALERT_CHANNEL_ID ?? e.EVENTS_CHANNEL_ID,
    likedChannelId: e.LIKED_CHANNEL_ID,
    checkCron: e.CHECK_CRON,
    excludedTypes: e.EXCLUDED_TYPES.split(',')
      .map((type) => type.trim())
      .filter(Boolean),
    postExistingOnFirstRun: e.POST_EXISTING_ON_FIRST_RUN === 'true' || argv.includes('--post-existing'),
    dbPath: e.DB_PATH,
    tz: e.TZ,
  };
}
