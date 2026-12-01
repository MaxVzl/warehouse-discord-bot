/** Ce qu'un message d'event affiche autour de son embed : la ligne des pseudos et le bouton ❤️. */
export type LikeView = { content: string; count: number; closed: boolean };

const MAX_CONTENT = 2000; // limite Discord du texte d'un message

export function renderLikeView(likers: string[], closed: boolean): LikeView {
  const content = likers.length ? truncate(`❤️ ${likers.map(sanitize).join(', ')}`, MAX_CONTENT) : '';
  return { content, count: likers.length, closed };
}

/** Affiche un pseudo tel quel : sans mise en forme markdown ni mention. */
function sanitize(name: string): string {
  return name.replace(/[\\*_~`|>#-]/g, '\\$&').replace(/@/g, '@\u200b');
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
