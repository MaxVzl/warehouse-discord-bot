import type { Client } from 'discord.js';
import type { Publisher } from '../check-cycle.js';
import { fetchSendableChannel } from './channel.js';
import { buildEventEmbed } from './embed.js';

export function createPublisher(client: Client, channelId: string): Publisher {
  return {
    async publish(ev) {
      const channel = await fetchSendableChannel(client, channelId);
      const message = await channel.send({ embeds: [buildEventEmbed(ev)] });
      return message.id;
    },
  };
}
