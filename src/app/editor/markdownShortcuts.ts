import type EditorJS from '@editorjs/editorjs';

import {
  checkboxBeforeSpace,
  shortcutBeforeSpace,
  shortcutOnEnter,
  type MarkdownShortcut,
} from '../../core/editor/markdownShortcuts';
import { caretBlock, focusInsertedBlock, htmlAfterCaret, textBeforeCaret, type CaretBlock } from './caretBlock';

/**
 * Raccourcis Markdown du WYSIWYG (voir `core/editor/markdownShortcuts.ts`) :
 * `## ` en début de paragraphe en fait un titre, `- ` une liste à puces, `---`
 * suivi d'Entrée un séparateur…
 *
 * Comme les menus « / » et d'émojis, l'écoute se fait en phase de capture :
 * l'espace ou l'Entrée qui déclenchent la conversion ne parviennent ni au
 * paragraphe ni à Editor.js. Une touche déjà consommée par un menu ouvert
 * (`defaultPrevented`) est ignorée.
 *
 * Rend la fonction qui retire les écouteurs.
 */
export function installMarkdownShortcuts(
  surface: HTMLElement,
  getEditor: () => EditorJS | null,
): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const editor = getEditor();
    if (!editor) return;
    const at = caretBlock(editor, surface);
    if (!at) return;

    const converted =
      event.key === ' '
        ? convertOnSpace(editor, at)
        : event.key === 'Enter' && !event.shiftKey && convertOnEnter(editor, at);

    if (converted) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  surface.addEventListener('keydown', onKeyDown, true);
  return () => surface.removeEventListener('keydown', onKeyDown, true);
}

/** Marqueur tapé en tête de bloc, suivi d'une espace. */
function convertOnSpace(editor: EditorJS, at: CaretBlock): boolean {
  if (at.block.name === 'paragraph') {
    const shortcut = shortcutBeforeSpace(textBeforeCaret(at.input, at.caret));
    if (!shortcut) return false;
    replaceBlock(editor, at.index, shortcut, htmlAfterCaret(at.input, at.caret));
    return true;
  }

  // `- [ ] ` : le `- ` a déjà fait une liste à puces, la case en fait une
  // liste de tâches. Seulement pour une liste d'un élément, qu'on remplace.
  if (at.block.name === 'list' && at.input.tagName === 'UL' && at.input.children.length === 1) {
    const item = at.input.firstElementChild;
    if (!item?.contains(at.caret.startContainer)) return false;
    const shortcut = checkboxBeforeSpace(textBeforeCaret(item, at.caret));
    if (!shortcut) return false;
    replaceBlock(editor, at.index, shortcut, htmlAfterCaret(item, at.caret));
    return true;
  }

  return false;
}

/** Ligne qui forme un bloc à elle seule (`---`, ```` ```ts ````), validée par Entrée. */
function convertOnEnter(editor: EditorJS, at: CaretBlock): boolean {
  if (at.block.name !== 'paragraph') return false;
  const shortcut = shortcutOnEnter(at.input.textContent ?? '');
  if (!shortcut) return false;
  replaceBlock(editor, at.index, shortcut, '');
  return true;
}

/** Remplace le bloc `index` par celui du raccourci, `html` devenant son contenu. */
function replaceBlock(editor: EditorJS, index: number, shortcut: MarkdownShortcut, html: string): void {
  const { tool, data } = blockFor(shortcut, html);
  const block = editor.blocks.insert(tool, data, undefined, index, true, true);
  focusInsertedBlock(editor, block, index);

  // Dans un bloc de code, le curseur va sur la ligne vide entre les fences —
  // un bloc de code s'édite sans ses fences, le curseur est alors déjà au début.
  if (shortcut.type === 'code') {
    const textarea = block.holder.querySelector('textarea');
    const line = textarea?.value.indexOf('\n') ?? -1;
    if (textarea && line >= 0) textarea.setSelectionRange(line + 1, line + 1);
  }
  editor.toolbar.close();
}

/** Tool et donnée Editor.js du bloc créé par un raccourci (voir `EditorBlock`). */
function blockFor(shortcut: MarkdownShortcut, html: string): { tool: string; data: object } {
  switch (shortcut.type) {
    case 'header':
      return { tool: 'header', data: { text: html, level: shortcut.level } };
    case 'list':
      return { tool: 'list', data: { style: shortcut.style, items: html ? [html] : [] } };
    case 'checklist':
      return { tool: 'checklist', data: { items: [{ text: html, checked: shortcut.checked }] } };
    case 'quote':
      return { tool: 'quote', data: { text: html, caption: '', alignment: 'left' } };
    case 'delimiter':
      return { tool: 'delimiter', data: {} };
    case 'code':
      return {
        tool: 'mdx',
        data: { code: `${shortcut.fence}${shortcut.language}\n\n${shortcut.fence}` },
      };
  }
}
