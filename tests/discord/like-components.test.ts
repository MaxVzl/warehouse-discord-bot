import { describe, expect, it } from 'vitest';
import { buildLikeRow, likePayload } from '../../src/discord/like-components.js';

describe('like components', () => {
  it('bouton ❤️ N avec custom_id like', () => {
    const row = buildLikeRow({ content: '', count: 3, closed: false }).toJSON();
    expect(row.components).toHaveLength(1);
    expect(row.components[0]).toMatchObject({ custom_id: 'like', label: '❤️ 3', disabled: false });
  });

  it('bouton désactivé quand l’event est clos', () => {
    expect(buildLikeRow({ content: '', count: 0, closed: true }).toJSON().components[0]).toMatchObject({
      disabled: true,
    });
  });

  it('payload : texte des pseudos, bouton, aucune mention', () => {
    const payload = likePayload({ content: '❤️ Max', count: 1, closed: false });
    expect(payload.content).toBe('❤️ Max');
    expect(payload.components).toHaveLength(1);
    expect(payload.allowedMentions).toEqual({ parse: [] });
  });
});
