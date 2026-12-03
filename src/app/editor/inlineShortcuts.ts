import { inlineCodeBeforeCaret } from '../../core/editor/markdownShortcuts';
import { textAfterCaret } from './caretBlock';

/** Classe posée par `@editorjs/inline-code` : c'est elle que le convertisseur relit. */
const INLINE_CODE_CLASS = 'inline-code';

/**
 * Formatage inline du WYSIWYG, à la frappe :
 *
 * - `` `code` `` devient du code inline dès l'accent grave fermant. La
 *   conversion passe par `execCommand` : un Ctrl+Z rend les accents graves.
 *   Elle suit l'évènement `input`, et non `keydown`, parce qu'avec un clavier
 *   AZERTY l'accent grave est une touche morte : il n'arrive qu'à la fin de
 *   la composition ;
 * - le code inline ne s'étend pas quand on tape juste après lui : le texte
 *   tapé à sa fin va derrière (comme dans Notion). Sans cela, rien ne
 *   permettrait de sortir d'un code placé en fin de ligne ;
 * - Entrée en fin de ligne, quand le curseur est encore dans un code inline,
 *   ne recopie pas un code vide sur la nouvelle ligne : Editor.js et les
 *   listes de tâches coupent la ligne au curseur, et le code coupé en deux
 *   laissait un `<code>` vide où le curseur devenait invisible (#50).
 *
 * Rend la fonction qui retire les écouteurs.
 */
export function installInlineShortcuts(surface: HTMLElement): () => void {
  const onInput = (event: Event) => {
    const input = event as InputEvent;
    if (input.isComposing) return;
    if (input.inputType !== 'insertText' && input.inputType !== 'insertCompositionText') return;
    if (input.data && !input.data.includes('`')) return;
    convertInlineCode(surface);
  };

  const onCompositionEnd = (event: CompositionEvent) => {
    if (event.data.includes('`')) convertInlineCode(surface);
  };

  const onBeforeInput = (event: InputEvent) => {
    if (event.isComposing || event.inputType !== 'insertText' || !event.data) return;
    if (typeAfterInlineCode(surface, event.data)) event.preventDefault();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    leaveInlineCodeAtLineEnd(surface);
  };

  surface.addEventListener('input', onInput);
  surface.addEventListener('compositionend', onCompositionEnd);
  surface.addEventListener('beforeinput', onBeforeInput, true);
  // Avant Editor.js et ses tools, qui coupent la ligne sur `keydown`.
  surface.addEventListener('keydown', onKeyDown, true);
  return () => {
    surface.removeEventListener('input', onInput);
    surface.removeEventListener('compositionend', onCompositionEnd);
    surface.removeEventListener('beforeinput', onBeforeInput, true);
    surface.removeEventListener('keydown', onKeyDown, true);
  };
}

/** Curseur replié dans un nœud texte d'une zone éditable du WYSIWYG. */
function caretInText(surface: HTMLElement): { text: Text; offset: number; input: HTMLElement } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
  const caret = textPosition(selection.anchorNode, selection.anchorOffset);
  if (!caret || !surface.contains(caret.text)) return null;
  const input = caret.text.parentElement?.closest<HTMLElement>('[contenteditable="true"]');
  if (!input) return null;
  return { ...caret, input };
}

/**
 * Position équivalente dans un nœud texte. Le navigateur place parfois le
 * curseur entre deux nœuds (`<code>|</code>`, juste après un texte) : on le
 * ramène au bout du texte qui le précède.
 */
function textPosition(node: Node | null, offset: number): { text: Text; offset: number } | null {
  if (node instanceof Text) return { text: node, offset };
  if (!(node instanceof Element) || offset === 0) return null;
  let previous: Node | null = node.childNodes[offset - 1] ?? null;
  while (previous && !(previous instanceof Text)) previous = previous.lastChild;
  return previous ? { text: previous, offset: previous.length } : null;
}

/** Code inline (ou bloc `<pre>`) qui contient `node`, dans la zone `input`. */
function enclosingCode(node: Node, input: HTMLElement): HTMLElement | null {
  const element = node instanceof Element ? node : node.parentElement;
  const code = element?.closest<HTMLElement>('code, pre');
  return code && input.contains(code) ? code : null;
}

function convertInlineCode(surface: HTMLElement): void {
  const at = caretInText(surface);
  if (!at || enclosingCode(at.text, at.input)) return;

  const match = inlineCodeBeforeCaret(at.text.data.slice(0, at.offset));
  if (!match) return;

  const selection = window.getSelection()!;
  const range = document.createRange();
  range.setStart(at.text, match.start);
  range.setEnd(at.text, at.offset);
  selection.removeAllRanges();
  selection.addRange(range);
  document.execCommand('insertHTML', false, `<code class="${INLINE_CODE_CLASS}">${escapeHtml(match.code)}</code>`);
}

/**
 * Le curseur est à la fin d'un code inline : `data` est inséré derrière lui.
 * Rend `true` si l'insertion est faite (la frappe native doit être annulée).
 */
function typeAfterInlineCode(surface: HTMLElement, data: string): boolean {
  const at = caretInText(surface);
  if (!at || at.offset !== at.text.length) return false;
  const code = enclosingCode(at.text, at.input);
  if (!code || !code.classList.contains(INLINE_CODE_CLASS)) return false;
  if (textAfterCaret(code, window.getSelection()!.getRangeAt(0)) !== '') return false;

  const next = code.nextSibling;
  let text: Text;
  if (next instanceof Text && next.length > 0) {
    // Une espace collée au code s'affiche : pas de blanc insécable à prévoir.
    next.insertData(0, data.replace(/^ /, next.data.startsWith(' ') ? '\u00a0' : ' '));
    text = next;
  } else {
    // En fin de ligne, une espace ordinaire serait masquée par le navigateur,
    // qui y remettrait le curseur dans le code.
    text = document.createTextNode(data.replace(/ /g, '\u00a0'));
    code.after(text);
  }
  window.getSelection()!.collapse(text, data.length);
  // Editor.js suit le DOM (MutationObserver) : la modification sera bien enregistrée.
  return true;
}

/**
 * Entrée avec le curseur au bout d'une ligne : le curseur passe derrière les
 * éléments inline qui terminent la ligne, pour que la coupure ne laisse rien
 * sur la ligne suivante.
 */
function leaveInlineCodeAtLineEnd(surface: HTMLElement): void {
  const at = caretInText(surface);
  if (!at || !enclosingCode(at.text, at.input)?.matches(`code.${INLINE_CODE_CLASS}`)) return;

  const selection = window.getSelection()!;
  if (textAfterCaret(at.input, selection.getRangeAt(0)).trim() !== '') return;
  selection.collapse(at.input, at.input.childNodes.length);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
