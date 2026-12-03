import type EditorJS from '@editorjs/editorjs';
import type { BlockAPI } from '@editorjs/editorjs';

import { changedBlockRange } from '../../core/editor/blockDiff';
import { registerUndoHandler, type UndoAction } from '../undo';

/**
 * Ctrl+Z après un collage dans le WYSIWYG (#51).
 *
 * Editor.js traite lui-même les collages : un texte stylé (titre copié depuis
 * Wikipédia, liste…) devient de nouveaux blocs, insérés par l'API d'Editor.js
 * et non par une commande d'édition. L'historique natif du navigateur n'en sait
 * rien, et Ctrl+Z annulait la frappe *précédente* au lieu du collage.
 *
 * On note donc chaque collage de ce genre : les blocs remplacés et ceux qui
 * les remplacent. Ctrl+Z défait le collage quand le document est exactement
 * dans l'état qui l'a suivi ; sinon (on a tapé depuis), le raccourci va à
 * l'historique natif, qui défait d'abord cette frappe. Ctrl+Maj+Z / Ctrl+Y
 * rétablissent le collage de la même façon.
 *
 * Un collage de texte simple dans un paragraphe passe par `execCommand` :
 * l'historique natif le gère déjà, on n'y touche pas.
 *
 * Rend la fonction qui retire les écouteurs.
 */
export function installPasteUndo(surface: HTMLElement, getEditor: () => EditorJS | null): () => void {
  const undoStack: BlockSwap[] = [];
  const redoStack: BlockSwap[] = [];
  let busy = false;

  const onPaste = (event: ClipboardEvent) => {
    const editor = getEditor();
    if (!editor || busy || isNativeField(event.target)) return;
    if (event.clipboardData?.types.includes('Files')) return;

    const before = snapshot(editor, surface);
    // Un collage fait par `execCommand` déclenche `input` : l'historique natif l'a.
    let native = false;
    const onInput = () => {
      native = true;
    };
    surface.addEventListener('input', onInput);

    afterPaste(surface, () => {
      surface.removeEventListener('input', onInput);
      if (native || getEditor() !== editor) return;

      const after = snapshot(editor, surface);
      const change = changedBlockRange(before.signatures, after.signatures);
      if (!change) return;

      // Un titre collé est re-rendu en remplissant son contenu (`onPaste`) :
      // le curseur, posé avant, se perd, et Ctrl+Z n'atteignait plus l'éditeur.
      if (change.added > 0 && !surface.contains(document.activeElement)) {
        editor.caret.setToBlock(change.start + change.added - 1, 'end');
      }

      undoStack.push({
        start: change.start,
        current: after.blocks.slice(change.start, change.start + change.added),
        replacement: before.blocks.slice(change.start, change.start + change.removed),
        expected: after.signatures.join(SEPARATOR),
      });
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack.length = 0;
    });
  };

  const onShortcut = (action: UndoAction): boolean => {
    const editor = getEditor();
    if (!editor || busy) return false;
    const from = action === 'undo' ? undoStack : redoStack;
    const to = action === 'undo' ? redoStack : undoStack;
    const swap = from[from.length - 1];
    if (!swap || !surface.contains(document.activeElement)) return false;
    if (snapshot(editor, surface, false).signatures.join(SEPARATOR) !== swap.expected) return false;

    from.pop();
    busy = true;
    void applySwap(editor, surface, swap)
      .then((reverse) => {
        if (reverse) to.push(reverse);
      })
      .catch((error: unknown) => {
        console.error('Annulation du collage impossible', error);
      })
      .finally(() => {
        busy = false;
      });
    return true;
  };

  surface.addEventListener('paste', onPaste, true);
  const removeHandler = registerUndoHandler(onShortcut);
  return () => {
    surface.removeEventListener('paste', onPaste, true);
    removeHandler();
  };
}

type SavedData = Exclude<Awaited<ReturnType<BlockAPI['save']>>, void>;

/**
 * Appelle `callback` une fois le collage traité par Editor.js. Son écouteur
 * passe après le nôtre (il est plus profond dans le DOM) ; il insère les blocs
 * aussitôt, mais chacun n'est rempli que plus tard, en `requestIdleCallback`.
 * On attend donc que le DOM du WYSIWYG ne bouge plus.
 */
function afterPaste(surface: HTMLElement, callback: () => void): void {
  let timer = 0;
  const done = () => {
    observer.disconnect();
    window.clearTimeout(timer);
    window.clearTimeout(deadline);
    callback();
  };
  const observer = new MutationObserver(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(done, PASTE_SETTLE_MS);
  });
  observer.observe(surface, { childList: true, subtree: true, characterData: true });
  timer = window.setTimeout(done, PASTE_SETTLE_MS);
  const deadline = window.setTimeout(done, PASTE_SETTLE_MAX_MS);
}

/** Délai sans modification du DOM au bout duquel le collage est considéré traité. */
const PASTE_SETTLE_MS = 80;
const PASTE_SETTLE_MAX_MS = 1000;

/** Collages mémorisés au plus. */
const MAX_HISTORY = 50;

const SEPARATOR = '\u0000';

/**
 * Remplacement d'une plage de blocs : les blocs `current`, à partir de
 * `start`, sont remplacés par `replacement`. `expected` est la signature du
 * document dans lequel ce remplacement a un sens.
 */
interface BlockSwap {
  start: number;
  current: Promise<SavedData | void>[];
  replacement: Promise<SavedData | void>[];
  expected: string;
}

interface Snapshot {
  signatures: string[];
  /** Donnée de chaque bloc. Les tools la lisent dans le DOM dès l'appel : elle est figée ici. */
  blocks: Promise<SavedData | void>[];
}

function snapshot(editor: EditorJS, surface: HTMLElement, withData = true): Snapshot {
  const signatures: string[] = [];
  const blocks: Promise<SavedData | void>[] = [];
  const count = editor.blocks.getBlocksCount();
  for (let index = 0; index < count; index += 1) {
    const block = editor.blocks.getBlockByIndex(index);
    if (!block) continue;
    signatures.push(blockSignature(block.name, block.holder, surface));
    if (withData) blocks.push(block.save());
  }
  return { signatures, blocks };
}

/** Type et contenu d'un bloc, sans les classes d'état (focus, survol…) qu'Editor.js y pose. */
function blockSignature(tool: string, holder: HTMLElement, surface: HTMLElement): string {
  if (!surface.contains(holder)) return tool;
  const fields = holder.querySelectorAll<HTMLElement>('[contenteditable], textarea, input');
  const contents = Array.from(fields, (field) => {
    if (field instanceof HTMLTextAreaElement) return field.value;
    if (field instanceof HTMLInputElement) return field.type === 'checkbox' ? String(field.checked) : field.value;
    return field.innerHTML;
  });
  return [tool, ...contents].join('\u0001');
}

/** Applique le remplacement ; rend celui qui le défait. */
async function applySwap(editor: EditorJS, surface: HTMLElement, swap: BlockSwap): Promise<BlockSwap | null> {
  const replacement = (await Promise.all(swap.replacement)).filter((data): data is SavedData => !!data);

  // Insérer avant de supprimer : supprimer le dernier bloc en recréerait un vide.
  replacement.forEach((block, offset) => {
    editor.blocks.insert(block.tool, block.data, undefined, swap.start + offset, false);
  });
  const first = swap.start + replacement.length;
  for (let offset = swap.current.length - 1; offset >= 0; offset -= 1) {
    editor.blocks.delete(first + offset);
  }

  const caretIndex = Math.max(0, Math.min(swap.start + replacement.length - 1, editor.blocks.getBlocksCount() - 1));
  editor.caret.setToBlock(caretIndex, 'end');

  const after = snapshot(editor, surface);
  return {
    start: swap.start,
    current: after.blocks.slice(swap.start, swap.start + replacement.length),
    replacement: swap.current,
    expected: after.signatures.join(SEPARATOR),
  };
}

/** Champ natif (bloc MDX, légende…) : Editor.js n'intercepte pas le collage. */
function isNativeField(target: EventTarget | null): boolean {
  return target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
}
