import { describe, expect, it } from 'vitest';

import {
  CONTENT_WIDTHS,
  DEFAULT_CONTENT_WIDTH,
  contentWidth,
  contentWidthVariables,
} from './contentWidth';

describe('largeur du contenu', () => {
  it('propose trois tailles, de la plus étroite à la plus large', () => {
    expect(CONTENT_WIDTHS.map((width) => width.id)).toEqual(['small', 'medium', 'large']);
    const pixels = CONTENT_WIDTHS.map((width) => Number.parseInt(width.maxWidth, 10));
    expect([...pixels].sort((a, b) => a - b)).toEqual(pixels);
    expect(new Set(pixels).size).toBe(3);
  });

  it('garde la largeur historique par défaut', () => {
    expect(DEFAULT_CONTENT_WIDTH.id).toBe('small');
    expect(DEFAULT_CONTENT_WIDTH.maxWidth).toBe('820px');
  });

  it('retrouve une taille par son identifiant', () => {
    expect(contentWidth('large').short).toBe('L');
  });

  it('se rabat sur la taille par défaut', () => {
    expect(contentWidth(null)).toBe(DEFAULT_CONTENT_WIDTH);
    expect(contentWidth('xxl')).toBe(DEFAULT_CONTENT_WIDTH);
  });

  it('expose la largeur en variable CSS', () => {
    expect(contentWidthVariables(contentWidth('medium'))).toEqual({
      '--content-max-width': '1120px',
    });
  });
});
