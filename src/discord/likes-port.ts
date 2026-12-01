import { DiscordAPIError, RESTJSONErrorCodes, type Client } from 'discord.js';
import { MessageNotFoundError, type LikesPort } from '../likes/likes-service.js';
import { fetchSendableChannel } from './channel.js';
import { likePayload } from './like-components.js';

export function createLikesPort(client: Client, eventsChannelId: string, likedChannelId: string): LikesPort {
  const channel = (kind: 'events' | 'liked') =>
    fetchSendableChannel(client, kind === 'events' ? eventsChannelId : likedChannelId);

  async function fetchMessage(kind: 'events' | 'liked', messageId: string) {
    try {
      return await (await channel(kind)).messages.fetch(messageId);
    } catch (error) {
      if (isUnknownMessage(error)) throw new MessageNotFoundError(`${kind}:${messageId}`);
      throw error;
    }
  }

  return {
    async editLikes(kind, messageId, view) {
      try {
        await (await channel(kind)).messages.edit(messageId, likePayload(view));
      } catch (error) {
        if (isUnknownMessage(error)) throw new MessageNotFoundError(`${kind}:${messageId}`);
        throw error;
      }
    },

    async postCard(sourceMessageId, view) {
      const source = await fetchMessage('events', sourceMessageId);
      const embed = source.embeds[0];
      if (!embed) throw new Error(`message ${sourceMessageId} sans embed`);
      const payload = likePayload(view);
      // Discord refuse un texte vide à l'envoi : on l'omet quand personne n'a liké
      const message = await (await channel('liked')).send({
        ...payload,
        content: payload.content || undefined,
        embeds: [embed],
      });
      return message.id;
    },

    async deleteCard(messageId) {
      try {
        await (await channel('liked')).messages.delete(messageId);
      } catch (error) {
        if (!isUnknownMessage(error)) throw error;
      }
    },
  };
}

function isUnknownMessage(error: unknown): boolean {
  return error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMessage;
}
