import { describe, expect, it } from 'vitest';
import { planLikedChannel } from '../../src/likes/liked-channel-plan.js';

const card = (slug: string, messageId: string) => ({ slug, messageId });

describe('planLikedChannel', () => {
  it('rien à faire quand tout est en place', () => {
    expect(planLikedChannel([card('a', '1')], ['a'])).toEqual({ remove: [], post: [] });
  });

  it('salon vide → poste tout dans l’ordre', () => {
    expect(planLikedChannel([], ['a', 'b'])).toEqual({ remove: [], post: ['a', 'b'] });
  });

  it('ajout en fin → poste seulement le nouveau', () => {
    expect(planLikedChannel([card('a', '1')], ['a', 'b'])).toEqual({ remove: [], post: ['b'] });
  });

  it('insertion au milieu → supprime et reposte la suite', () => {
    expect(planLikedChannel([card('a', '1'), card('c', '2')], ['a', 'b', 'c'])).toEqual({
      remove: [card('c', '2')],
      post: ['b', 'c'],
    });
  });

  it('insertion en tête → reposte tout', () => {
    expect(planLikedChannel([card('b', '1'), card('c', '2')], ['a', 'b', 'c'])).toEqual({
      remove: [card('b', '1'), card('c', '2')],
      post: ['a', 'b', 'c'],
    });
  });

  it('retrait au milieu → seule la carte retirée disparaît', () => {
    expect(planLikedChannel([card('a', '1'), card('b', '2'), card('c', '3')], ['a', 'c'])).toEqual({
      remove: [card('b', '2')],
      post: [],
    });
  });

  it('retrait et insertion combinés', () => {
    expect(planLikedChannel([card('a', '1'), card('b', '2'), card('d', '3')], ['a', 'c', 'd'])).toEqual({
      remove: [card('b', '2'), card('d', '3')],
      post: ['c', 'd'],
    });
  });

  it('tout retiré', () => {
    expect(planLikedChannel([card('a', '1')], [])).toEqual({ remove: [card('a', '1')], post: [] });
  });
});
