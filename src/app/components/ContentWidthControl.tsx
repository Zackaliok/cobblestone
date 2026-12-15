import { CONTENT_WIDTHS, useContentWidth } from '../contentWidth';

/** Largeur du contenu (S / M / L), à côté du zoom (#62). */
export function ContentWidthControl() {
  const width = useContentWidth((state) => state.width);
  const choose = useContentWidth((state) => state.choose);

  return (
    <div className="width-control" role="radiogroup" aria-label="Largeur du contenu">
      <svg
        className="width-control__icon"
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M1.5 8h13M4 5.5 1.5 8 4 10.5M12 5.5 14.5 8 12 10.5" />
      </svg>
      {CONTENT_WIDTHS.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={option.id === width.id}
          className={option.id === width.id ? 'is-active' : ''}
          onClick={() => choose(option.id)}
          title={`Largeur du contenu : ${option.label}`}
          aria-label={`Largeur ${option.label.toLowerCase()}`}
        >
          {option.short}
        </button>
      ))}
    </div>
  );
}
