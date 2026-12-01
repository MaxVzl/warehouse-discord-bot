import * as cheerio from 'cheerio';

/** HTML de la page /event → slugs uniques, dans l'ordre d'apparition. */
export function parseEventList(html: string): string[] {
  const $ = cheerio.load(html);
  const slugs = new Set<string>();
  $('article.event-card a[href^="/event/"]').each((_, el) => {
    const path = ($(el).attr('href') ?? '').split(/[?#]/)[0];
    const slug = path.split('/').filter(Boolean).pop();
    if (slug && slug !== 'event') slugs.add(slug);
  });
  return [...slugs];
}
