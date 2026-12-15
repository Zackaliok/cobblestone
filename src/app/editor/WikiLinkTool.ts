import type { API } from '@editorjs/editorjs';

import { WIKI_LINK_CLASS, wikiLinkHtml } from '../../core/parser/MDXEditorConverter';

/**
 * Nettoyage des `<a>` par Editor.js (à l'enregistrement et au collage).
 *
 * Editor.js fusionne les règles des outils inline balise par balise : la
 * dernière déclarée pour `<a>` remplace les autres. Celle-ci garde donc à la
 * fois les liens ordinaires (`href`) et les pastilles de wiki-link
 * (`data-wiki`), et les blocs qui déclarent leurs propres règles (callout,
 * tableau) la reprennent.
 */
export function sanitizeAnchor(node: Element): Record<string, boolean> {
  if (node.hasAttribute('data-wiki')) {
    return { class: true, 'data-wiki': true, contenteditable: true };
  }
  return { href: true, target: true, rel: true };
}

/**
 * Bouton « Lien vers une page » de la barre de mise en forme (#49).
 *
 * Le texte sélectionné devient le début d'un `[[…` : les suggestions de pages
 * s'ouvrent, filtrées par ce texte (voir `WikiLinkAutocomplete`).
 */
export class WikiLinkTool {
  static isInline = true;
  static title = 'Lien vers une page';

  static get sanitize() {
    return { a: sanitizeAnchor };
  }

  private readonly api: API;
  private range: Range | null = null;

  constructor({ api }: { api: API }) {
    this.api = api;
  }

  render() {
    const selection = window.getSelection();
    this.range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;

    return {
      icon: ICON_WIKI_LINK,
      name: 'wikiLink',
      title: WikiLinkTool.title,
      onActivate: () => this.apply(),
    };
  }

  private apply(): void {
    const range = this.range;
    if (!range) return;
    // Retours à la ligne et crochets fermeraient le lien en cours d'écriture.
    const text = range.toString().replace(/\s+/g, ' ').replace(/[[\]]/g, '').trim();

    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    this.api.inlineToolbar.close();
    // `insertText` passe par l'historique d'annulation et déclenche l'évènement
    // `input` qui ouvre les suggestions.
    document.execCommand('insertText', false, `[[${text}`);
  }
}

/**
 * Remplace `range` par la pastille du wiki-link `raw`, suivie d'une espace
 * pour pouvoir enchaîner aussitôt (un autre `[[`, ou du texte). Le curseur
 * se retrouve après l'espace.
 */
export function insertWikiLink(range: Range, raw: string): void {
  const selection = window.getSelection();
  if (!selection) return;

  const after = range.endContainer instanceof Text ? range.endContainer.data.slice(range.endOffset) : '';
  // Une espace ordinaire en fin de ligne serait masquée, et le curseur
  // retournerait contre la pastille.
  const space = after.startsWith(' ') ? '' : after ? ' ' : '&nbsp;';

  selection.removeAllRanges();
  selection.addRange(range);
  // `insertHTML` passe par l'historique d'annulation : Ctrl+Z rend le texte tapé.
  document.execCommand('insertHTML', false, `${wikiLinkHtml(raw)}${space}`);

  if (!space) {
    // L'espace existait déjà : le curseur passe derrière elle.
    const current = window.getSelection();
    const node = current?.anchorNode;
    if (current && node instanceof Text && node.data[current.anchorOffset] === ' ') {
      current.collapse(node, current.anchorOffset + 1);
    }
  }
}

/**
 * Curseur juste après une pastille :
 *
 * - Retour arrière supprime la pastille d'un bloc, en passant par
 *   l'historique d'annulation ;
 * - pour les autres touches, Editor.js lit la position du curseur pour savoir
 *   s'il est en début ou en fin de bloc. Quand la pastille termine la ligne,
 *   le navigateur situe le curseur dans l'élément parent, après elle, et ce
 *   calcul échoue (exception `IndexSizeError`, touche sans effet). Un nœud
 *   texte vide derrière la pastille suffit à l'éviter ; il ne change rien au
 *   contenu enregistré.
 *
 * Rend la fonction qui retire l'écouteur.
 */
export function installWikiLinkCaretFix(surface: HTMLElement): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing) return;
    const selection = window.getSelection();
    const node = selection?.focusNode;
    if (!selection?.isCollapsed || !node || !surface.contains(node)) return;

    const offset = selection.focusOffset;
    const chip =
      node instanceof Text ? (offset === 0 ? node.previousSibling : null) : node.childNodes[offset - 1];
    if (!isWikiLink(chip)) return;

    if (event.key === 'Backspace' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      event.stopPropagation();
      deleteWikiLink(chip);
      return;
    }

    if (node instanceof Element && !node.childNodes[offset]) chip.after(document.createTextNode(''));
  };

  // En capture : avant les écouteurs d'Editor.js, posés plus bas dans la surface.
  surface.addEventListener('keydown', onKeyDown, true);
  return () => surface.removeEventListener('keydown', onKeyDown, true);
}

/** Supprime une pastille comme le ferait Retour arrière, le curseur à sa place. */
function deleteWikiLink(chip: HTMLElement): void {
  const parent = chip.parentElement!;
  const selection = window.getSelection()!;
  const alone = [...parent.childNodes].every(
    (child) => child === chip || (child instanceof Text && !child.data.trim()) || child.nodeName === 'BR',
  );

  if (!alone) {
    // `delete` passe par l'historique d'annulation : Ctrl+Z rend la pastille.
    const range = document.createRange();
    range.selectNode(chip);
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand('delete');
    return;
  }

  // Seule dans un élément de liste, Chrome supprimerait l'élément entier en
  // laissant un `<br>` orphelin dans la liste : on vide la ligne à la main.
  parent.replaceChildren(...(parent.nodeName === 'LI' ? [document.createElement('br')] : []));
  selection.collapse(parent, 0);
}

function isWikiLink(node: Node | null | undefined): node is HTMLElement {
  return node instanceof HTMLElement && node.matches(`a.${WIKI_LINK_CLASS}[data-wiki]`);
}

/** Pastille de wiki-link qui contient `node`, s'il y en a une. */
export function wikiLinkElement(node: EventTarget | null): HTMLElement | null {
  const element = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  return element?.closest<HTMLElement>(`a.${WIKI_LINK_CLASS}[data-wiki]`) ?? null;
}

/** Deux pages reliées. */
const ICON_WIKI_LINK =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24">' +
  '<path stroke="currentColor" stroke-linejoin="round" stroke-width="1.8" d="M4.5 5.5h6v8h-6zM13.5 10.5h6v8h-6z"/>' +
  '<path stroke="currentColor" stroke-linecap="round" stroke-width="1.8" d="M10.5 9.5h2a1 1 0 0 1 1 1"/></svg>';
