import { useEffect, useRef, useState } from 'react';

import { INLINE_CODE_THEMES, useInlineCodeTheme } from '../inlineCodeTheme';

/** Choix de la couleur du code inline, à côté du zoom (#56). */
export function InlineCodeThemeControl() {
  const theme = useInlineCodeTheme((state) => state.theme);
  const choose = useInlineCodeTheme((state) => state.choose);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Un clic ailleurs ou Échap referme la palette.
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
    <div className="code-theme-control" ref={rootRef}>
      <button
        type="button"
        className="code-theme-control__toggle"
        onClick={() => setOpen((value) => !value)}
        title={`Couleur du code inline : ${theme.label}`}
        aria-label="Couleur du code inline"
        aria-expanded={open}
      >
        <code>code</code>
      </button>
      {open && (
        <div className="code-theme-control__menu" role="menu" aria-label="Couleur du code inline">
          {INLINE_CODE_THEMES.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={option.id === theme.id}
              className={option.id === theme.id ? 'is-active' : ''}
              onClick={() => {
                choose(option.id);
                setOpen(false);
              }}
            >
              <code style={{ color: option.color, background: option.background }}>code</code>
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
