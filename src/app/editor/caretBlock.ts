import type EditorJS from '@editorjs/editorjs';
import type { BlockAPI } from '@editorjs/editorjs';

/** Bloc Editor.js qui contient le curseur, et la zone éditable où il se trouve. */
export interface CaretBlock {
  block: BlockAPI;
  index: number;
  /** Conteneur `.ce-block` du bloc. */
  holder: HTMLElement;
  /** Zone `contenteditable` qui contient le curseur. */
  input: HTMLElement;
  /** Position du curseur (sélection repliée). */
  caret: Range;
}

/** Bloc sous le curseur, si la sélection est repliée dans une zone éditable du WYSIWYG. */
export function caretBlock(editor: EditorJS, surface: HTMLElement): CaretBlock | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;

  const node = selection.anchorNode;
  if (!node || !surface.contains(node)) return null;
  const element = node instanceof Element ? node : node.parentElement;
  const input = editableZone(element);
  const holder = element?.closest<HTMLElement>('.ce-block');
  if (!input || !holder?.contains(input) || !holder.dataset.id) return null;

  // `getBlockIndex` rend `undefined` (malgré son typage) pour un bloc inconnu.
  const index = editor.blocks.getBlockIndex(holder.dataset.id) as number | undefined;
  if (index === undefined) return null;
  const block = editor.blocks.getBlockByIndex(index);
  if (!block) return null;

  return { block, index, holder, input, caret: selection.getRangeAt(0) };
}

/**
 * Zone de saisie qui contient `element`, telle qu'Editor.js la voit : la zone
 * `contenteditable`, ou l'élément de la liste de tâches, qui partage la sienne
 * avec les autres éléments (voir `ChecklistTool`).
 */
export function editableZone(element: Element | null | undefined): HTMLElement | null {
  const input = element?.closest<HTMLElement>('[contenteditable="true"]') ?? null;
  const item = element?.closest<HTMLElement>('.cdx-checklist__item');
  return item && input?.contains(item) ? item : input;
}

/** Texte de `container` situé avant le curseur. */
export function textBeforeCaret(container: Node, caret: Range): string {
  const range = document.createRange();
  range.selectNodeContents(container);
  range.setEnd(caret.startContainer, caret.startOffset);
  return range.toString();
}

/** Texte de `container` situé après le curseur. */
export function textAfterCaret(container: Node, caret: Range): string {
  return afterCaret(container, caret).toString();
}

/**
 * HTML de `container` situé après le curseur, sans les blancs de tête :
 * c'est le contenu du bloc qui remplace un paragraphe converti.
 */
export function htmlAfterCaret(container: Node, caret: Range): string {
  const holder = document.createElement('div');
  holder.append(afterCaret(container, caret).cloneContents());
  // Un paragraphe vide garde souvent un `<br>` de remplissage.
  if (!holder.textContent?.trim() && !holder.querySelector('img')) return '';
  return holder.innerHTML.replace(/^(?:\s|&nbsp;)+/, '');
}

function afterCaret(container: Node, caret: Range): Range {
  const range = document.createRange();
  range.selectNodeContents(container);
  range.setStart(caret.endContainer, caret.endOffset);
  return range;
}

/** Le bloc a-t-il une zone où taper ? Un séparateur n'en a pas. */
export function hasInputs(holder: HTMLElement): boolean {
  return holder.querySelector('[contenteditable="true"], input, textarea') !== null;
}

/**
 * Place le curseur dans un bloc qu'on vient d'insérer. Après un bloc sans zone
 * de saisie (séparateur), on continue d'écrire sur une ligne vide juste
 * dessous — et non dans le bloc suivant, comme le fait le menu « + »
 * d'Editor.js.
 */
export function focusInsertedBlock(editor: EditorJS, block: BlockAPI, index: number): void {
  if (hasInputs(block.holder)) {
    editor.caret.setToBlock(index, 'start');
    return;
  }
  const next = editor.blocks.getBlockByIndex(index + 1);
  if (!next || next.name !== 'paragraph' || !next.isEmpty) {
    editor.blocks.insert('paragraph', {}, undefined, index + 1, true);
  }
  editor.caret.setToBlock(index + 1, 'start');
}
