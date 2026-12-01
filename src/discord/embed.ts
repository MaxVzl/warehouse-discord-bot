import { EmbedBuilder } from 'discord.js';
import type { WarehouseEvent } from '../types.js';

const COLOR = 0xe4002b;
// Limites de l'API Discord pour un embed
const MAX_TITLE = 256;
const MAX_DESCRIPTION = 4096;
const MAX_FIELD_VALUE = 1024;

const priceFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

export function buildEventEmbed(ev: WarehouseEvent): EmbedBuilder {
  const unix = Math.floor(ev.startsAt.getTime() / 1000);
  const fields: { name: string; value: string | null }[] = [
    { name: '📅 Date', value: `<t:${unix}:F>\n<t:${unix}:R>` },
    { name: '📍 Salle', value: ev.room },
    { name: '🏷️ Type', value: ev.type },
    { name: '🎶 Genres', value: ev.genres.length ? ev.genres.join(' · ') : null },
    // Intl sépare le montant et € par une espace insécable : on la remplace par une espace normale
    { name: '🎟️ Prix', value: ev.minPrice === null ? null : `À partir de ${priceFormat.format(ev.minPrice).replace(/\s/g, ' ')}` },
  ];

  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle(truncate(ev.title, MAX_TITLE))
    .setURL(ev.url)
    .setFooter({ text: 'Warehouse Nantes' })
    .addFields(
      fields
        .filter((f): f is { name: string; value: string } => Boolean(f.value))
        .map((f) => ({ name: f.name, value: truncate(f.value, MAX_FIELD_VALUE), inline: true })),
    );
  if (ev.description) embed.setDescription(truncate(ev.description, MAX_DESCRIPTION));
  if (ev.imageUrl) embed.setImage(ev.imageUrl);
  return embed;
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
