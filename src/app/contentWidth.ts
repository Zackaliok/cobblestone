import { create } from 'zustand';

/**
 * Largeur d'affichage du contenu d'un document (#62) : WYSIWYG, éditeur
 * source et aperçu partagent la même colonne, en trois tailles. Sur une grande
 * fenêtre, « Large » exploite l'espace perdu sur les côtés.
 *
 * Préférence d'affichage propre au poste : `localStorage`, comme le zoom.
 */
export interface ContentWidth {
  id: 'small' | 'medium' | 'large';
  /** Lettre affichée dans le sélecteur. */
  short: string;
  label: string;
  /** Largeur maximale de la colonne, padding compris. */
  maxWidth: string;
}

export const CONTENT_WIDTHS: readonly ContentWidth[] = [
  { id: 'small', short: 'S', label: 'Étroite', maxWidth: '820px' },
  { id: 'medium', short: 'M', label: 'Moyenne', maxWidth: '1120px' },
  { id: 'large', short: 'L', label: 'Large', maxWidth: '1480px' },
];

/** Par défaut, la largeur historique : rien ne change tant qu'on n'y touche pas. */
export const DEFAULT_CONTENT_WIDTH = CONTENT_WIDTHS[0]!;

const STORAGE_KEY = 'cobblestone.contentWidth';

/** Largeur d'identifiant `id`, ou celle par défaut si elle est inconnue. */
export function contentWidth(id: string | null | undefined): ContentWidth {
  return CONTENT_WIDTHS.find((width) => width.id === id) ?? DEFAULT_CONTENT_WIDTH;
}

/** Variable CSS lue par l'éditeur, l'éditeur source et l'aperçu (`styles.css`). */
export function contentWidthVariables(width: ContentWidth): Record<string, string> {
  return { '--content-max-width': width.maxWidth };
}

interface ContentWidthState {
  width: ContentWidth;
  choose(id: string): void;
}

export const useContentWidth = create<ContentWidthState>()((set) => ({
  width: DEFAULT_CONTENT_WIDTH,
  choose: (id) => {
    const width = contentWidth(id);
    set({ width });
    applyContentWidth(width);
    try {
      localStorage.setItem(STORAGE_KEY, width.id);
    } catch {
      // Stockage indisponible : le choix vaut pour la session seulement.
    }
  },
}));

/** Restaure la largeur mémorisée. À appeler une fois, au démarrage. */
export function restoreContentWidth(): void {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Stockage indisponible : largeur par défaut.
  }
  const width = contentWidth(saved);
  useContentWidth.setState({ width });
  applyContentWidth(width);
}

function applyContentWidth(width: ContentWidth): void {
  for (const [name, value] of Object.entries(contentWidthVariables(width))) {
    document.documentElement.style.setProperty(name, value);
  }
}
