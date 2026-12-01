import { Events, type ButtonInteraction, type Client } from 'discord.js';
import type { Logger } from '../logger.js';
import { LIKE_CUSTOM_ID } from './like-components.js';

export function registerLikeInteraction(
  client: Client,
  likes: { toggle(messageId: string, userId: string, displayName: string): Promise<void> },
  logger: Pick<Logger, 'warn'>,
): void {
  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isButton() || interaction.customId !== LIKE_CUSTOM_ID) return;
    try {
      // Acquitter d'abord (< 3 s), sinon Discord affiche « Échec de l'interaction »
      await interaction.deferUpdate();
    } catch (error) {
      logger.warn({ err: error instanceof Error ? error.message : String(error) }, 'clic ❤️ non acquitté');
      return;
    }
    void likes.toggle(interaction.message.id, interaction.user.id, displayNameOf(interaction));
  });
}

function displayNameOf(interaction: ButtonInteraction): string {
  const member = interaction.member;
  if (member && 'displayName' in member) return member.displayName;
  if (member) return member.nick ?? member.user.global_name ?? member.user.username;
  return interaction.user.displayName;
}
