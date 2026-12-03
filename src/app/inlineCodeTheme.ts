import { create } from 'zustand';

/**
 * Couleur du code inline (`` `code` ``), commune à toute l'application comme
 * un thème (#56) : dans le WYSIWYG comme dans l'aperçu, tous les spans de code
 * ont la même couleur, pour qu'on les repère d'un coup d'œil. Les blocs de
 * code gardent leur coloration syntaxique.
 *
 * C'est une préférence d'affichage, propre au poste : `localStorage` suffit,
 * comme pour le zoom.
 */
export interface InlineCodeTheme {
  id: string;
  label: string;
  /** Couleur du texte. */
  color: string;
  /** Fond, teinté de la même couleur pour que le span ressorte. */
  background: string;
}

export const INLINE_CODE_THEMES: readonly InlineCodeTheme[] = [
  { id: 'neutre', label: 'Gris bleu', color: '#c3d0e8', background: 'var(--bg-inset)' },
  { id: 'vert', label: 'Vert', color: '#9ece6a', background: 'rgba(158, 206, 106, 0.13)' },
  { id: 'orange', label: 'Orange', color: '#ff9e64', background: 'rgba(255, 158, 100, 0.13)' },
  { id: 'violet', label: 'Violet', color: '#bb9af7', background: 'rgba(187, 154, 247, 0.14)' },
  { id: 'cyan', label: 'Cyan', color: '#7dcfff', background: 'rgba(125, 207, 255, 0.13)' },
];

export const DEFAULT_INLINE_CODE_THEME = INLINE_CODE_THEMES[0]!;

const STORAGE_KEY = 'cobblestone.inlineCodeTheme';

/** Thème d'identifiant `id`, ou celui par défaut s'il est inconnu. */
export function inlineCodeTheme(id: string | null | undefined): InlineCodeTheme {
  return INLINE_CODE_THEMES.find((theme) => theme.id === id) ?? DEFAULT_INLINE_CODE_THEME;
}

/** Variables CSS lues par les règles du code inline (`styles.css`). */
export function inlineCodeThemeVariables(theme: InlineCodeTheme): Record<string, string> {
  return { '--inline-code-color': theme.color, '--inline-code-bg': theme.background };
}

interface InlineCodeThemeState {
  theme: InlineCodeTheme;
  choose(id: string): void;
}

export const useInlineCodeTheme = create<InlineCodeThemeState>()((set) => ({
  theme: DEFAULT_INLINE_CODE_THEME,
  choose: (id) => {
    const theme = inlineCodeTheme(id);
    set({ theme });
    applyInlineCodeTheme(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme.id);
    } catch {
      // Stockage indisponible : le choix vaut pour la session seulement.
    }
  },
}));

/** Restaure le thème mémorisé. À appeler une fois, au démarrage. */
export function restoreInlineCodeTheme(): void {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Stockage indisponible : thème par défaut.
  }
  const theme = inlineCodeTheme(saved);
  useInlineCodeTheme.setState({ theme });
  applyInlineCodeTheme(theme);
}

function applyInlineCodeTheme(theme: InlineCodeTheme): void {
  for (const [name, value] of Object.entries(inlineCodeThemeVariables(theme))) {
    document.documentElement.style.setProperty(name, value);
  }
}
