const COLLAPSED_KEY = 'cobblestone.bottomPanel.collapsed';

/** Accès minimal au stockage, pour les tests. */
type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): PreferenceStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Le panneau des références est-il replié ? Il l'est par défaut (#45) : il
 * prend de la place pour peu d'usage. Le choix de l'utilisateur est ensuite
 * gardé — une préférence d'affichage propre au poste, comme le zoom :
 * `localStorage` suffit.
 */
export function readBottomPanelCollapsed(storage = defaultStorage()): boolean {
  try {
    return storage?.getItem(COLLAPSED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function rememberBottomPanelCollapsed(collapsed: boolean, storage = defaultStorage()): void {
  try {
    storage?.setItem(COLLAPSED_KEY, String(collapsed));
  } catch {
    // Stockage indisponible : le choix vaut pour la session seulement.
  }
}
