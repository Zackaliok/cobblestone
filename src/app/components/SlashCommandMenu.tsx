import type EditorJS from '@editorjs/editorjs';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
  type RefObject,
} from 'react';

import { activeSlashQuery, rankCommands } from '../../core/editor/slashCommands';
import { caretBlock, focusInsertedBlock, textAfterCaret, textBeforeCaret } from '../editor/caretBlock';
import type { BlockCommand } from '../editor/tools';

interface SlashContext {
  query: string;
  /** Bloc qui contient la saisie `/…`, remplacé par la commande choisie. */
  blockId: string;
  /** Position du `/`, à l'écran, pour placer le menu dessous. */
  left: number;
  top: number;
  bottom: number;
}

/**
 * Menu « / » du WYSIWYG. Il remplace la palette d'Editor.js, qui ne
 * présélectionnait rien : il fallait une flèche avant de valider, même avec un
 * seul résultat.
 *
 * Taper `/` dans un bloc vide ouvre le menu ; la suite (`/check`) le filtre,
 * reste visible dans le bloc, et la commande la plus pertinente est en tête,
 * déjà sélectionnée : Entrée (ou Tab) la valide, les flèches en choisissent
 * une autre, Échap referme le menu en laissant le texte tel quel.
 *
 * Comme pour le menu d'émojis, les touches sont interceptées en phase de
 * capture, avant qu'Editor.js ne les reçoive.
 */
export function SlashCommandMenu({
  surfaceRef,
  editorRef,
  commands,
}: {
  surfaceRef: RefObject<HTMLElement>;
  editorRef: MutableRefObject<EditorJS | null>;
  commands: BlockCommand[];
}) {
  const [context, setContext] = useState<SlashContext | null>(null);
  const [highlighted, setHighlighted] = useState(0);

  const query = context?.query;
  const results = useMemo(
    () => (query === undefined ? [] : rankCommands(commands, query)),
    [commands, query],
  );
  useEffect(() => setHighlighted(0), [query]);

  // Les écouteurs DOM sont posés une fois : ils lisent l'état courant ici.
  const latest = useRef({ context, results, highlighted });
  latest.current = { context, results, highlighted };
  /** Application d'une commande, définie avec les écouteurs ; utilisée aussi au clic. */
  const pickRef = useRef<(command: BlockCommand) => void>(() => {});

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;

    const refresh = () => {
      const editor = editorRef.current;
      setContext(editor ? readSlashContext(editor, surface) : null);
    };
    const close = () => setContext(null);

    const pick = (command: BlockCommand) => {
      const editor = editorRef.current;
      const current = latest.current.context;
      setContext(null);
      if (editor && current) void applyCommand(editor, current.blockId, command);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const editor = editorRef.current;

      // Editor.js ouvre sa propre palette sur un `/` tapé dans un bloc vide.
      // On l'en empêche (sans bloquer la frappe : le `/` s'écrit), ce menu-ci
      // prend le relais à l'événement `input`.
      if (event.key === '/' && !event.ctrlKey && !event.metaKey) {
        const at = editor ? caretBlock(editor, surface) : null;
        if (editor && at?.block.isEmpty) {
          event.stopPropagation();
          editor.toolbar.close();
        }
        return;
      }

      const { context: open, results: items, highlighted: index } = latest.current;
      if (!open || items.length === 0) return;

      const consume = () => {
        event.preventDefault();
        event.stopPropagation();
      };

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        consume();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlighted((index + step + items.length) % items.length);
      } else if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
        consume();
        pick(items[Math.min(index, items.length - 1)]!);
      } else if (event.key === 'Escape') {
        consume();
        close();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      // Déplacer le curseur peut faire entrer ou sortir d'une saisie `/…`.
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) refresh();
    };

    pickRef.current = pick;
    surface.addEventListener('keydown', onKeyDown, true);
    surface.addEventListener('keyup', onKeyUp);
    surface.addEventListener('input', refresh);
    surface.addEventListener('click', refresh);
    surface.addEventListener('focusout', close);
    return () => {
      surface.removeEventListener('keydown', onKeyDown, true);
      surface.removeEventListener('keyup', onKeyUp);
      surface.removeEventListener('input', refresh);
      surface.removeEventListener('click', refresh);
      surface.removeEventListener('focusout', close);
    };
  }, [surfaceRef, editorRef]);

  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [highlighted, results]);

  if (!context || results.length === 0) return null;

  return (
    <ul
      ref={listRef}
      className="suggestions slash-menu"
      role="listbox"
      aria-label="Insérer un bloc"
      style={menuPosition(context)}
    >
      {results.map((command, index) => (
        <li key={`${command.tool}:${command.title}`}>
          <button
            type="button"
            role="option"
            aria-selected={index === highlighted}
            className={index === highlighted ? 'suggestions__item is-active' : 'suggestions__item'}
            // `mousedown` plutôt que `click` : le clic ferait perdre le focus à
            // l'éditeur, et avec lui le bloc à remplacer.
            onMouseDown={(event) => {
              event.preventDefault();
              pickRef.current(command);
            }}
            onMouseMove={() => setHighlighted(index)}
          >
            {/* Icônes SVG statiques, fournies par les tools eux-mêmes. */}
            <span className="slash-menu__icon" dangerouslySetInnerHTML={{ __html: command.icon }} />
            <span className="slash-menu__title">{command.title}</span>
            {command.markdown && <kbd className="slash-menu__markdown">{command.markdown}</kbd>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Saisie `/…` en cours, si le curseur la termine et que le bloc ne contient
 * rien d'autre : la commande remplace le bloc entier.
 */
function readSlashContext(editor: EditorJS, surface: HTMLElement): SlashContext | null {
  const at = caretBlock(editor, surface);
  if (!at) return null;

  const query = activeSlashQuery(textBeforeCaret(at.input, at.caret));
  if (query === null) return null;
  if (textAfterCaret(at.input, at.caret).trim() !== '') return null;
  // Rien d'autre dans le bloc : pas de légende de citation, d'icône de callout…
  if (at.holder.textContent !== at.input.textContent) return null;

  const rect = slashRect(at.input);
  return { query, blockId: at.block.id, left: rect.left, top: rect.top, bottom: rect.bottom };
}

/** Rectangle du `/` déclencheur : le premier caractère de la zone. */
function slashRect(input: HTMLElement): DOMRect {
  const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
  const first = walker.nextNode();
  if (first instanceof Text && first.length > 0) {
    const range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(first, 1);
    const rect = range.getBoundingClientRect();
    if (rect.height > 0) return rect;
  }
  return input.getBoundingClientRect();
}

/**
 * Remplace le bloc par celui de la commande, comme le fait le menu « + »
 * d'Editor.js : la donnée propre à l'entrée (niveau de titre, style de liste…)
 * complète la donnée par défaut du tool.
 */
async function applyCommand(editor: EditorJS, blockId: string, command: BlockCommand): Promise<void> {
  const data = command.data
    ? { ...(await editor.blocks.composeBlockData(command.tool)), ...command.data }
    : undefined;

  // Le bloc a pu disparaître pendant la composition de la donnée.
  const index = editor.blocks.getBlockIndex(blockId) as number | undefined;
  if (index === undefined) return;

  const block = editor.blocks.insert(command.tool, data, undefined, index, true, true);
  block.call('appendCallback');
  focusInsertedBlock(editor, block, index);
  editor.toolbar.close();
}

/** Taille maximale du menu (voir `.slash-menu`), pour qu'il reste dans la fenêtre. */
const MENU_WIDTH = 300;
const MENU_HEIGHT = 320;

/** Sous le `/`, ou au-dessus s'il n'y a pas la place ; jamais hors de la fenêtre à droite. */
function menuPosition({ left, top, bottom }: SlashContext): CSSProperties {
  const below = bottom + 4 + MENU_HEIGHT <= window.innerHeight;
  return {
    position: 'fixed',
    left: Math.max(8, Math.min(left, window.innerWidth - MENU_WIDTH - 8)),
    right: 'auto',
    ...(below
      ? { top: bottom + 4, bottom: 'auto' }
      : { top: 'auto', bottom: window.innerHeight - top + 4 }),
  };
}
