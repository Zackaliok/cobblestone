import type { API } from '@editorjs/editorjs';

import { TEXT_COLORS, normalizeColor } from '../../core/parser/textColor';

/**
 * Couleur du texte, dans la barre de mise en forme du WYSIWYG (#56).
 *
 * Le bouton ouvre une palette (`TEXT_COLORS`) et « Sans couleur ». Le texte
 * sélectionné est entouré d'un `<span style="color: …">`, que le convertisseur
 * écrit sous la forme du fichier (voir `core/parser/textColor.ts`).
 */
export class TextColorTool {
  static isInline = true;
  static title = 'Couleur du texte';

  /** Seule la couleur d'un `<span>` est relue par le convertisseur ; le reste du style est ignoré. */
  static get sanitize() {
    return { span: { style: true } };
  }

  private readonly api: API;
  private range: Range | null = null;

  constructor({ api }: { api: API }) {
    this.api = api;
  }

  render() {
    // La barre est rendue à chaque ouverture : la sélection est celle à colorer.
    const selection = window.getSelection();
    this.range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
    const current = this.range ? colorAt(this.range) : null;

    return {
      // Pas de libellé : dans la barre, les autres outils n'ont qu'une icône.
      icon: ICON_TEXT_COLOR,
      name: 'textColor',
      children: {
        items: [
          ...TEXT_COLORS.map((color) => ({
            title: color.label,
            icon: swatch(color.value),
            isActive: current === color.value,
            onActivate: () => this.apply(color.value),
          })),
          {
            title: 'Sans couleur',
            icon: swatch(null),
            isActive: false,
            onActivate: () => this.apply(null),
          },
        ],
      },
    };
  }

  private apply(color: string | null): void {
    const range = this.range;
    if (!range || range.collapsed) return;
    const colored = colorRange(range, color);
    if (colored) {
      const selection = window.getSelection();
      const after = document.createRange();
      after.selectNodeContents(colored);
      selection?.removeAllRanges();
      selection?.addRange(after);
    }
    this.api.inlineToolbar.close();
  }
}

/** Icône du bouton : un « A » souligné. */
const ICON_TEXT_COLOR =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24">' +
  '<path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 15 12 5l4 10M9.4 11.5h5.2"/>' +
  '<path stroke="currentColor" stroke-linecap="round" stroke-width="2.4" d="M6 19h12" opacity=".55"/></svg>';

function swatch(color: string | null): string {
  if (!color) {
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24">' +
      '<circle cx="12" cy="12" r="6.5" stroke="currentColor" stroke-width="1.5"/>' +
      '<path stroke="currentColor" stroke-width="1.5" d="m7.5 16.5 9-9"/></svg>'
    );
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">' +
    `<circle cx="12" cy="12" r="7" fill="${color}"/></svg>`
  );
}

/** `<span>` coloré le plus proche qui contient `node`, sans sortir de la zone éditable. */
function colorSpanOf(node: Node | null): HTMLSpanElement | null {
  let element = node instanceof Element ? node : (node?.parentElement ?? null);
  while (element && element.getAttribute('contenteditable') !== 'true') {
    if (element instanceof HTMLSpanElement && element.style.color) return element;
    element = element.parentElement;
  }
  return null;
}

/** Couleur de la sélection, si elle est entièrement dans un texte coloré. */
function colorAt(range: Range): string | null {
  const span = colorSpanOf(range.commonAncestorContainer);
  return span ? normalizeColor(span.style.color) : null;
}

/**
 * Colore `range` (`null` retire la couleur). Les couleurs déjà présentes dans
 * la sélection sont retirées ; si la sélection est dans un texte coloré, ce
 * texte est coupé en deux autour d'elle. Rend l'élément qui porte la nouvelle
 * couleur.
 */
function colorRange(range: Range, color: string | null): HTMLSpanElement | null {
  const parent = colorSpanOf(range.commonAncestorContainer);

  let after: DocumentFragment | null = null;
  if (parent) {
    const tail = document.createRange();
    tail.setStart(range.endContainer, range.endOffset);
    tail.setEnd(parent, parent.childNodes.length);
    after = tail.extractContents();
  }

  const content = range.extractContents();
  content.querySelectorAll('span').forEach((span) => {
    if (span.style.color) span.replaceWith(...Array.from(span.childNodes));
  });

  let colored: HTMLSpanElement | null = null;
  let middle: Node = content;
  if (color) {
    colored = document.createElement('span');
    colored.setAttribute('style', `color: ${color}`);
    colored.append(content);
    middle = colored;
  }

  if (parent) {
    // Le début reste dans `parent`, la sélection et la fin viennent derrière.
    const tail = parent.cloneNode(false) as HTMLSpanElement;
    if (after) tail.append(after);
    parent.after(middle, tail);
    for (const span of [parent, tail]) {
      if (!span.textContent) span.remove();
    }
  } else {
    range.insertNode(middle);
  }
  return colored;
}
