import { AUTO_SAVE_DELAY_MS, useAutoSave } from './autoSavePreference';
import { useDocStore } from './store/DocStore';

/**
 * Sauvegarde automatique du document ouvert (#29), selon le mode choisi par
 * l'utilisateur (voir `autoSavePreference.ts`).
 */

function isDirty(): boolean {
  const { open, draft, persisted, conflict } = useDocStore.getState();
  // Un conflit attend l'arbitrage de l'utilisateur : rien à écrire d'ici là.
  return Boolean(open) && draft !== persisted && !conflict;
}

/**
 * Branche la sauvegarde automatique sur le document ouvert. Renvoie de quoi la
 * débrancher.
 */
export function startAutoSave(): () => void {
  let timer: number | undefined;
  let saving: Promise<void> | null = null;

  const saveNow = async (): Promise<void> => {
    window.clearTimeout(timer);
    if (useAutoSave.getState().mode === 'off' || !isDirty()) return;
    // Une écriture à la fois : on attend la précédente, puis on regarde s'il
    // reste quelque chose à écrire (la frappe a pu continuer entre-temps).
    if (saving) {
      await saving;
      return saveNow();
    }
    saving = useDocStore
      .getState()
      .save({ quiet: true })
      .finally(() => {
        saving = null;
      });
    await saving;
  };

  const schedule = () => {
    window.clearTimeout(timer);
    if (useAutoSave.getState().mode !== 'afterDelay' || !isDirty()) return;
    timer = window.setTimeout(() => void saveNow(), AUTO_SAVE_DELAY_MS);
  };

  const unsubscribeDoc = useDocStore.subscribe((state, previous) => {
    if (
      state.draft === previous.draft &&
      state.persisted === previous.persisted &&
      state.open === previous.open &&
      state.conflict === previous.conflict
    ) {
      return;
    }
    schedule();
  });

  // Activer le mode alors qu'un brouillon attend : on l'enregistre aussi.
  const unsubscribeMode = useAutoSave.subscribe((state, previous) => {
    if (state.mode === previous.mode) return;
    if (state.mode === 'afterDelay') schedule();
    else window.clearTimeout(timer);
  });

  // Fenêtre quittée ou masquée : enregistrer, sauf si le mode est désactivé.
  // En mode « après un délai », c'est aussi le moment de ne pas attendre.
  const onBlur = () => void saveNow();
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') void saveNow();
  };
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    window.clearTimeout(timer);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibility);
    unsubscribeMode();
    unsubscribeDoc();
  };
}
