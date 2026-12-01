import type { EventsRepo, PostedEvent } from '../store/events-repo.js';
import type { LikesRepo } from '../store/likes-repo.js';
import { planLikedChannel } from './liked-channel-plan.js';
import { renderLikeView, type LikeView } from './view.js';

export class MessageNotFoundError extends Error {
  override name = 'MessageNotFoundError';
}

export type LikesPort = {
  /** Modifie le texte et le bouton d'un message (jamais l'embed). Lève MessageNotFoundError si le message n'existe plus. */
  editLikes(channel: 'events' | 'liked', messageId: string, view: LikeView): Promise<void>;
  /** Poste dans #warehouse-likés une copie de l'embed du message source de #warehouse. Renvoie l'id du nouveau message. */
  postCard(sourceMessageId: string, view: LikeView): Promise<string>;
  /** Supprime une carte de #warehouse-likés ; un message déjà absent n'est pas une erreur. */
  deleteCard(messageId: string): Promise<void>;
};

type Log = (obj: object, msg: string) => void;

const BACKFILL_DONE = 'likes_backfill_done';

export function createLikesService(deps: {
  events: EventsRepo;
  likes: LikesRepo;
  port: LikesPort;
  now?: () => Date;
  logger: { info: Log; warn: Log; error: Log };
}): {
  toggle(messageId: string, userId: string, displayName: string): Promise<void>;
  afterCycle(): Promise<void>;
  backfill(): Promise<void>;
} {
  const { events, likes, port, logger } = deps;
  const now = deps.now ?? (() => new Date());
  const isPast = (ev: PostedEvent) => (ev.endsAt ?? ev.startsAt) < now();
  const viewOf = (ev: PostedEvent, closed = ev.likesClosed) => renderLikeView(likes.likers(ev.slug), closed);

  // Events dont la carte n'a pas pu être postée : écartés jusqu'au prochain cycle,
  // sinon chaque synchro supprimerait et reposterait toutes les cartes qui les suivent
  const unpostable = new Set<string>();

  // Toutes les écritures Discord passent par cette file : jamais deux synchros entremêlées
  let tail: Promise<void> = Promise.resolve();
  function enqueue(task: string, fn: () => Promise<void>): Promise<void> {
    const run = tail.then(fn).catch((error: unknown) => logger.error({ task, err: errorMessage(error) }, 'likes : tâche en échec'));
    tail = run;
    return run;
  }

  /** Remet #warehouse-likés en accord avec la base. Renvoie les slugs dont la carte vient d'être postée. */
  async function sync(): Promise<Set<string>> {
    const posted = events.listPosted();
    const desired = posted.filter(
      (ev) => !ev.likesClosed && !isPast(ev) && !unpostable.has(ev.slug) && likes.count(ev.slug) > 0,
    );
    const current = posted
      .filter((ev): ev is PostedEvent & { likedMessageId: string } => ev.likedMessageId !== null)
      .sort((a, b) => (BigInt(a.likedMessageId) < BigInt(b.likedMessageId) ? -1 : 1))
      .map((ev) => ({ slug: ev.slug, messageId: ev.likedMessageId }));

    const plan = planLikedChannel(current, desired.map((ev) => ev.slug));
    for (const card of plan.remove) {
      try {
        await port.deleteCard(card.messageId);
        events.setLikedMessageId(card.slug, null);
      } catch (error) {
        logger.error({ slug: card.slug, err: errorMessage(error) }, 'likes : carte impossible à supprimer');
      }
    }
    const justPosted = new Set<string>();
    for (const slug of plan.post) {
      const ev = desired.find((d) => d.slug === slug)!;
      try {
        events.setLikedMessageId(slug, await port.postCard(ev.messageId, viewOf(ev)));
        justPosted.add(slug);
      } catch (error) {
        unpostable.add(slug);
        logger.error({ slug, err: errorMessage(error) }, 'likes : carte impossible à poster, retentée au prochain cycle');
      }
    }
    return justPosted;
  }

  async function refresh(slug: string): Promise<void> {
    // Le message cliqué d'abord : le réordonnancement de #warehouse-likés peut prendre du temps
    const clicked = events.getPosted(slug);
    if (!clicked) return;
    await editIgnoringMissing('events', clicked.messageId, viewOf(clicked), slug);
    const justPosted = await sync();
    const ev = events.getPosted(slug);
    if (ev?.likedMessageId && !justPosted.has(slug)) {
      try {
        await port.editLikes('liked', ev.likedMessageId, viewOf(ev));
      } catch (error) {
        if (!(error instanceof MessageNotFoundError)) throw error;
        // Carte supprimée à la main : on l'oublie et la synchro la reposte à sa place
        logger.warn({ slug }, 'likes : carte disparue de #warehouse-likés, repostée');
        events.setLikedMessageId(slug, null);
        await sync();
      }
    }
  }

  async function editIgnoringMissing(channel: 'events' | 'liked', messageId: string, view: LikeView, slug: string) {
    try {
      await port.editLikes(channel, messageId, view);
    } catch (error) {
      if (!(error instanceof MessageNotFoundError)) throw error;
      logger.warn({ slug, channel, messageId }, 'likes : message introuvable, ignoré');
    }
  }

  return {
    toggle: (messageId, userId, displayName) =>
      enqueue('toggle', async () => {
        const slug = events.findSlugByMessageId(messageId);
        const ev = slug ? events.getPosted(slug) : null;
        if (!ev || ev.likesClosed) return;
        const { liked } = likes.toggle(ev.slug, userId, displayName);
        logger.info({ slug: ev.slug, user: displayName, liked }, liked ? 'like' : 'like retiré');
        await refresh(ev.slug);
      }),

    afterCycle: () =>
      enqueue('afterCycle', async () => {
        unpostable.clear();
        for (const ev of events.listPosted()) {
          if (ev.likesClosed || !isPast(ev)) continue;
          await editIgnoringMissing('events', ev.messageId, viewOf(ev, true), ev.slug);
          events.markLikesClosed(ev.slug);
        }
        await sync();
      }),

    backfill: () =>
      enqueue('backfill', async () => {
        if (events.hasMeta(BACKFILL_DONE)) return;
        const posted = events.listPosted();
        for (const ev of posted) {
          const closed = ev.likesClosed || isPast(ev);
          await editIgnoringMissing('events', ev.messageId, viewOf(ev, closed), ev.slug);
          if (closed && !ev.likesClosed) events.markLikesClosed(ev.slug);
        }
        events.setMeta(BACKFILL_DONE);
        logger.info({ count: posted.length }, 'likes : bouton ajouté aux posts existants');
      }),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
