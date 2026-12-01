import type { Client } from 'discord.js';
import type { Alerter } from '../check-cycle.js';
import { fetchSendableChannel } from './channel.js';

export function createAlerter(client: Client, channelId: string): Alerter {
  return {
    async send(text) {
      const channel = await fetchSendableChannel(client, channelId);
      await channel.send({ content: text });
    },
  };
}
