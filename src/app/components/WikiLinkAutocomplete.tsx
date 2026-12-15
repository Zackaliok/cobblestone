import { useEffect, useRef, useState, type RefObject } from 'react';

import {
  closedWikiLinkBeforeCaret,
  completeWikiLink,
  filterWikiLinkTargets,
  wikiLinkQuery,
} from '../../core/editor/wikiLinks';
import { insertWikiLink } from '../editor/WikiLinkTool';
import { useLinkTargets } from '../hooks/useLinkTargets';
import { menuPosition, type CaretContext } from './EmojiAutocomplete';

const MAX_SUGGESTIONS = 8;

interface LinkContext extends CaretContext {
  /** Nœud texte où le lien s'écrit, et positions du `[[` et du curseur. */
  node: Text;
  start: number;
  caret: number;
}

/**
 * Wiki-links du WYSIWYG (#49), comme dans l'éditeur source :
 *
 * - taper `[[` ouvre la liste des pages, filtrée par la suite de la saisie ;
 *   Entrée, Tab ou un clic insère le lien choisi. Sans page correspondante,
 *   Entrée crée le lien tel qu'il est tapé ;
 * - fermer soi-même avec `]]` crée aussi le lien.
 *
 * Le lien devient une pastille suivie d'une espace : on peut taper aussitôt
 * un autre `[[`, et aligner plusieurs liens sur une même ligne.
 */
export function WikiLinkAutocomplete({ surfaceRef }: { surfaceRef: RefObject<HTMLElement> }) {
  const targets = useLinkTargets();
  const [context, setContext] = useState<LinkContext | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const suggestions = context ? filterWikiLinkTargets(targets, context.query, MAX_SUGGESTIONS) : [];

  const query = context?.query;
  useEffect(() => setHighlighted(0), [query]);

  // Les écouteurs DOM sont posés une fois : ils lisent l'état courant ici.
  const latest = useRef({ context, suggestions, highlighted });
  latest.current = { context, suggestions, highlighted };
  const pickRef = useRef<(raw: string) => void>(() => {});

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;

    const refresh = () => setContext(readLinkContext(surface));
    const close = () => setContext(null);

    /** Remplace la saisie `[[…` (et un `]]` déjà tapé derrière) par le lien `raw`. */
    const pick = (raw: string) => {
      const current = latest.current.context;
      setContext(null);
      if (!current || !current.node.isConnected) return;
      const { node, start, caret } = current;
      const end = node.data.slice(caret, caret + 2) === ']]' ? caret + 2 : caret;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      insertWikiLink(range, raw);
    };

    const onInput = (event: Event) => {
      const input = event as InputEvent;
      if (!input.isComposing && input.data?.includes(']') && closeTypedLink(surface)) {
        setContext(null);
        return;
      }
      refresh();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const { context: open, suggestions: items, highlighted: index } = latest.current;
      if (!open || event.isComposing) return;

      const consume = () => {
        event.preventDefault();
        event.stopPropagation();
      };

      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length > 0) {
        consume();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlighted((index + step + items.length) % items.length);
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        const target = items[index];
        const typed = open.query.trim();
        if (target) {
          consume();
          pick(completeWikiLink(open.query, target));
        } else if (event.key === 'Enter' && typed && !typed.startsWith('|')) {
          // Page absente : le lien est créé tel quel (cassé tant que la page n'existe pas).
          consume();
          pick(typed);
        }
      } else if (event.key === 'Escape') {
        consume();
        close();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) refresh();
    };

    pickRef.current = pick;
    surface.addEventListener('keydown', onKeyDown, true);
    surface.addEventListener('keyup', onKeyUp);
    surface.addEventListener('input', onInput);
    surface.addEventListener('click', refresh);
    surface.addEventListener('focusout', close);
    return () => {
      surface.removeEventListener('keydown', onKeyDown, true);
      surface.removeEventListener('keyup', onKeyUp);
      surface.removeEventListener('input', onInput);
      surface.removeEventListener('click', refresh);
      surface.removeEventListener('focusout', close);
    };
  }, [surfaceRef]);

  if (!context) return null;

  return (
    <ul
      className="suggestions wiki-link-menu"
      role="listbox"
      aria-label="Pages à lier"
      style={menuPosition(context)}
    >
      {suggestions.length === 0 && (
        <li className="wiki-link-menu__empty">
          {context.query.trim()
            ? 'Aucune page. Entrée crée le lien tel quel.'
            : 'Aucune autre page dans les workspaces ouverts.'}
        </li>
      )}
      {suggestions.map((target, index) => (
        <li key={target}>
          <button
            type="button"
            role="option"
            aria-selected={index === highlighted}
            className={index === highlighted ? 'suggestions__item is-active' : 'suggestions__item'}
            // `mousedown` : un clic ferait perdre le focus, et la saisie à remplacer.
            onMouseDown={(event) => {
              event.preventDefault();
              pickRef.current(completeWikiLink(context.query, target));
            }}
          >
            {target}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Curseur replié dans un nœud texte éditable de la surface, hors code. */
function caretText(surface: HTMLElement): { node: Text; offset: number } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;

  const node = selection.anchorNode;
  if (!(node instanceof Text) || !surface.contains(node)) return null;
  const parent = node.parentElement;
  if (!parent?.isContentEditable || parent.closest('code, pre')) return null;
  return { node, offset: selection.anchorOffset };
}

/** Saisie `[[…` juste avant le curseur, avec la position du `[[` à l'écran. */
function readLinkContext(surface: HTMLElement): LinkContext | null {
  const at = caretText(surface);
  if (!at) return null;

  const query = wikiLinkQuery(at.node.data.slice(0, at.offset));
  if (query === null) return null;

  const start = at.offset - query.length - 2;
  const range = document.createRange();
  range.setStart(at.node, start);
  range.setEnd(at.node, start + 2);
  const rect = range.getBoundingClientRect();

  return { query, node: at.node, start, caret: at.offset, left: rect.left, top: rect.top, bottom: rect.bottom };
}

/** `[[…]]` vient d'être fermé au clavier : il devient une pastille. */
function closeTypedLink(surface: HTMLElement): boolean {
  const at = caretText(surface);
  if (!at) return false;

  const closed = closedWikiLinkBeforeCaret(at.node.data.slice(0, at.offset));
  if (!closed) return false;

  const range = document.createRange();
  range.setStart(at.node, closed.start);
  range.setEnd(at.node, at.offset);
  insertWikiLink(range, closed.raw.trim());
  return true;
}
