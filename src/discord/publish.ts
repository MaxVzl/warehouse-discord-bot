import type { Client } from 'discord.js';
import type { Publisher } from '../check-cycle.js';
import { fetchSendableChannel } from './channel.js';
import { renderLikeView } from '../likes/view.js';
import { buildEventEmbed } from './embed.js';
import { likePayload } from './like-components.js';

export function createPublisher(client: Client, channelId: string): Publisher {
  return {
    async publish(ev) {
      const channel = await fetchSendableChannel(client, channelId);
      const { components, allowedMentions } = likePayload(renderLikeView([], false));
      const message = await channel.send({ embeds: [buildEventEmbed(ev)], components, allowedMentions });
      return message.id;
    },
  };
}
