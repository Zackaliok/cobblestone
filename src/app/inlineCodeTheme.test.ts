import { describe, expect, it } from 'vitest';

import {
  DEFAULT_INLINE_CODE_THEME,
  INLINE_CODE_THEMES,
  inlineCodeTheme,
  inlineCodeThemeVariables,
} from './inlineCodeTheme';

describe('thème du code inline', () => {
  it('propose cinq couleurs distinctes', () => {
    expect(INLINE_CODE_THEMES).toHaveLength(5);
    expect(new Set(INLINE_CODE_THEMES.map((theme) => theme.id)).size).toBe(5);
    expect(new Set(INLINE_CODE_THEMES.map((theme) => theme.color)).size).toBe(5);
  });

  it('retrouve un thème par son identifiant', () => {
    expect(inlineCodeTheme('vert').color).toBe('#9ece6a');
  });

  it('se rabat sur le thème par défaut', () => {
    expect(inlineCodeTheme(null)).toBe(DEFAULT_INLINE_CODE_THEME);
    expect(inlineCodeTheme('fuchsia')).toBe(DEFAULT_INLINE_CODE_THEME);
  });

  it('expose la couleur et le fond en variables CSS', () => {
    expect(inlineCodeThemeVariables(inlineCodeTheme('cyan'))).toEqual({
      '--inline-code-color': '#7dcfff',
      '--inline-code-bg': 'rgba(125, 207, 255, 0.13)',
    });
  });
});
