import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const base = { DISCORD_TOKEN: 't', EVENTS_CHANNEL_ID: '111', LIKED_CHANNEL_ID: '333' };

describe('loadConfig', () => {
  it('applique les défauts', () => {
    expect(loadConfig(base, [])).toEqual({
      discordToken: 't',
      eventsChannelId: '111',
      alertChannelId: '111',
      likedChannelId: '333',
      checkCron: '0 */6 * * *',
      excludedTypes: [],
      postExistingOnFirstRun: false,
      dbPath: './data/bot.db',
      tz: 'Europe/Paris',
    });
  });

  it('découpe EXCLUDED_TYPES et trim', () => {
    expect(loadConfig({ ...base, EXCLUDED_TYPES: 'Boum, Atelier Actives ,' }, []).excludedTypes).toEqual([
      'Boum',
      'Atelier Actives',
    ]);
  });

  it('active postExistingOnFirstRun via la variable ou --post-existing', () => {
    expect(loadConfig({ ...base, POST_EXISTING_ON_FIRST_RUN: 'true' }, []).postExistingOnFirstRun).toBe(true);
    expect(loadConfig(base, ['node', 'index.js', '--post-existing']).postExistingOnFirstRun).toBe(true);
    expect(loadConfig({ ...base, POST_EXISTING_ON_FIRST_RUN: 'false' }, []).postExistingOnFirstRun).toBe(false);
  });

  it('utilise ALERT_CHANNEL_ID quand il est fourni', () => {
    expect(loadConfig({ ...base, ALERT_CHANNEL_ID: '222' }, []).alertChannelId).toBe('222');
  });

  it('rejette un token manquant', () => {
    expect(() => loadConfig({ EVENTS_CHANNEL_ID: '1', LIKED_CHANNEL_ID: '3' }, [])).toThrow(/DISCORD_TOKEN/);
  });

  it('rejette LIKED_CHANNEL_ID manquant', () => {
    expect(() => loadConfig({ DISCORD_TOKEN: 't', EVENTS_CHANNEL_ID: '1' }, [])).toThrow(/LIKED_CHANNEL_ID/);
  });

  it('rejette un cron invalide', () => {
    expect(() => loadConfig({ ...base, CHECK_CRON: 'nope' }, [])).toThrow(/CHECK_CRON/);
  });
});
