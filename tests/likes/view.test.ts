import { describe, expect, it } from 'vitest';
import { renderLikeView } from '../../src/likes/view.js';

describe('renderLikeView', () => {
  it('sans like : pas de texte', () => {
    expect(renderLikeView([], false)).toEqual({ content: '', count: 0, closed: false });
  });

  it('avec likes : ❤️ suivi des pseudos', () => {
    expect(renderLikeView(['Max', 'Léa'], true)).toEqual({ content: '❤️ Max, Léa', count: 2, closed: true });
  });

  it('échappe le markdown et neutralise les mentions', () => {
    const { content } = renderLikeView(['@everyone', '**gras**', 'a_b', '`code`'], false);
    expect(content).not.toContain('@everyone');
    expect(content).toContain('@​everyone');
    expect(content).toContain('\\*\\*gras\\*\\*');
    expect(content).toContain('a\\_b');
    expect(content).toContain('\\`code\\`');
  });

  it('tronque à 2000 caractères', () => {
    const { content, count } = renderLikeView(Array(500).fill('UnPseudoAssezLong'), false);
    expect(content).toHaveLength(2000);
    expect(content.endsWith('…')).toBe(true);
    expect(count).toBe(500);
  });
});
