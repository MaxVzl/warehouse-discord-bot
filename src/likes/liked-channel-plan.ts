export type CardState = { slug: string; messageId: string };

/**
 * Discord ne permet pas d'insérer un message entre deux autres : pour garder #warehouse-likés trié,
 * on garde le plus long préfixe déjà bien placé, puis on supprime et reposte tout ce qui suit.
 * `current` est dans l'ordre d'affichage, `desired` dans l'ordre voulu.
 */
export function planLikedChannel(current: CardState[], desired: string[]): { remove: CardState[]; post: string[] } {
  const wanted = new Set(desired);
  const remove = current.filter((card) => !wanted.has(card.slug));
  const kept = current.filter((card) => wanted.has(card.slug));

  let prefix = 0;
  while (prefix < kept.length && kept[prefix].slug === desired[prefix]) prefix++;

  return {
    remove: [...remove, ...kept.slice(prefix)].sort((a, b) => current.indexOf(a) - current.indexOf(b)),
    post: desired.slice(prefix),
  };
}
