import type { Client, SendableChannels } from 'discord.js';

/** Récupère un channel où le bot peut écrire ; lève une erreur explicite sinon. */
export async function fetchSendableChannel(client: Client, channelId: string): Promise<SendableChannels> {
  const channel = await client.channels.fetch(channelId);
  if (!channel?.isSendable()) throw new Error(`channel ${channelId} introuvable ou non accessible en écriture`);
  return channel;
}
