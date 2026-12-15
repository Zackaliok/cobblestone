import { useEffect, useRef, useState } from 'react';

import { AUTO_SAVE_OPTIONS, autoSaveOption, useAutoSave } from '../autoSavePreference';

/** Choix du mode de sauvegarde automatique, à côté du zoom (#29). */
export function AutoSaveControl() {
  const mode = useAutoSave((state) => state.mode);
  const choose = useAutoSave((state) => state.choose);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = autoSaveOption(mode);
  const enabled = mode !== 'off';

  // Un clic ailleurs ou Échap referme le menu.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="autosave-control" ref={rootRef}>
      <button
        type="button"
        className={enabled ? 'autosave-control__toggle is-enabled' : 'autosave-control__toggle'}
        onClick={() => setOpen((value) => !value)}
        title={`Sauvegarde automatique : ${current.label.toLowerCase()}`}
        aria-label="Sauvegarde automatique"
        aria-expanded={open}
      >
        Sauvegarde auto : {enabled ? 'oui' : 'non'}
      </button>
      {open && (
        <div className="autosave-control__menu" role="menu" aria-label="Sauvegarde automatique">
          {AUTO_SAVE_OPTIONS.map((option) => (
            <button
              key={option.mode}
              type="button"
              role="menuitemradio"
              aria-checked={option.mode === mode}
              className={option.mode === mode ? 'is-active' : ''}
              onClick={() => {
                choose(option.mode);
                setOpen(false);
              }}
            >
              <span>{option.label}</span>
              <small>{option.hint}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
