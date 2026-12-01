import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import type { LikeView } from '../likes/view.js';

export const LIKE_CUSTOM_ID = 'like';

export function buildLikeRow(view: LikeView): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(LIKE_CUSTOM_ID)
      .setLabel(`❤️ ${view.count}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(view.closed),
  );
}

/** Texte des pseudos + bouton, sans jamais notifier personne. L'embed n'en fait pas partie. */
export function likePayload(view: LikeView) {
  return {
    content: view.content,
    components: [buildLikeRow(view)],
    allowedMentions: { parse: [] },
  };
}
