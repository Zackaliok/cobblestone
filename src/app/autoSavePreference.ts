import { create } from 'zustand';

/**
 * Sauvegarde automatique (#29), désactivable comme le `files.autoSave` de
 * VS Code :
 *
 * - `off` : l'enregistrement reste manuel (Ctrl+S), comme avant ;
 * - `afterDelay` : le fichier est écrit peu après la dernière frappe ;
 * - `onWindowChange` : il est écrit quand la fenêtre perd le focus ou est masquée.
 *
 * Dans les deux modes actifs, quitter une note modifiée l'enregistre aussi sans
 * poser de question (voir `confirmLeave` dans `DocStore`).
 *
 * L'écriture passe par `DocStore.save` : un fichier modifié ailleurs n'est
 * jamais écrasé, le conflit est signalé comme pour un Ctrl+S. La copie de
 * secours (`recovery.ts`) continue de tourner dans tous les cas.
 *
 * C'est une préférence propre au poste : `localStorage` suffit, comme pour le
 * zoom. Désactivée par défaut, pour ne rien changer aux habitudes de chacun.
 */
export type AutoSaveMode = 'off' | 'afterDelay' | 'onWindowChange';

export interface AutoSaveOption {
  mode: AutoSaveMode;
  label: string;
  hint: string;
}

export const AUTO_SAVE_OPTIONS: readonly AutoSaveOption[] = [
  { mode: 'off', label: 'Désactivée', hint: 'Enregistrer avec Ctrl+S' },
  { mode: 'afterDelay', label: 'Après un délai', hint: 'Une seconde après la dernière frappe' },
  {
    mode: 'onWindowChange',
    label: 'En quittant la fenêtre',
    hint: 'Quand la fenêtre perd le focus',
  },
];

export const DEFAULT_AUTO_SAVE_MODE: AutoSaveMode = 'off';

/** Comme le `files.autoSaveDelay` par défaut de VS Code. */
export const AUTO_SAVE_DELAY_MS = 1000;

const STORAGE_KEY = 'cobblestone.autoSave';

/** Mode d'identifiant `value`, ou le mode par défaut s'il est inconnu. */
export function parseAutoSaveMode(value: string | null | undefined): AutoSaveMode {
  return AUTO_SAVE_OPTIONS.some((option) => option.mode === value)
    ? (value as AutoSaveMode)
    : DEFAULT_AUTO_SAVE_MODE;
}

export function autoSaveOption(mode: AutoSaveMode): AutoSaveOption {
  return AUTO_SAVE_OPTIONS.find((option) => option.mode === mode) ?? AUTO_SAVE_OPTIONS[0]!;
}

interface AutoSaveState {
  mode: AutoSaveMode;
  choose(mode: AutoSaveMode): void;
}

export const useAutoSave = create<AutoSaveState>()((set) => ({
  mode: DEFAULT_AUTO_SAVE_MODE,
  choose: (mode) => {
    set({ mode });
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Stockage indisponible : le choix vaut pour la session seulement.
    }
  },
}));

/** Vrai si la sauvegarde automatique est activée, quel que soit son mode. */
export function isAutoSaveEnabled(): boolean {
  return useAutoSave.getState().mode !== 'off';
}

/** Restaure le mode mémorisé. À appeler une fois, au démarrage. */
export function restoreAutoSave(): void {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Stockage indisponible : mode par défaut.
  }
  useAutoSave.setState({ mode: parseAutoSaveMode(saved) });
}
