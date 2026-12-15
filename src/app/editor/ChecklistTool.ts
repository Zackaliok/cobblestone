import type { API, BlockAPI, BlockTool, BlockToolConstructorOptions } from '@editorjs/editorjs';

interface ChecklistItem {
  text: string;
  checked: boolean;
}

interface ChecklistData {
  items: ChecklistItem[];
}

const CSS = {
  wrapper: 'cdx-checklist',
  item: 'cdx-checklist__item',
  checked: 'cdx-checklist__item--checked',
};

/** Largeur réservée à la case, à gauche de chaque élément (voir styles.css). */
const CHECKBOX_ZONE = 30;

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24">' +
  '<path stroke="currentColor" stroke-linecap="round" stroke-width="2" d="M9.2 12L11.0586 13.8586C11.1367 ' +
  '13.9367 11.2633 13.9367 11.3414 13.8586L14.7 10.5"/>' +
  '<rect width="14" height="14" x="5" y="5" stroke="currentColor" stroke-width="2" rx="4"/></svg>';

/**
 * Liste de tâches du WYSIWYG, à la place de `@editorjs/checklist`.
 *
 * Ce dernier fait de chaque élément sa propre zone `contenteditable` : le
 * navigateur n'étend jamais une sélection au-delà de la zone où elle a
 * commencé, si bien qu'on ne pouvait sélectionner (copier, supprimer,
 * mettre en forme) le texte que d'un élément à la fois. Ici, comme dans
 * `@editorjs/list`, toute la liste est une seule zone éditable dont chaque
 * élément est un `<div>` ; la case est dessinée par CSS (`::before`) et ne
 * gêne donc ni la sélection ni les fusions natives d'éléments.
 *
 * Frappe, suppression et découpe restent natives — l'historique d'annulation
 * du navigateur les suit — ; l'outil répare seulement la structure ensuite.
 * Les données (`items: { text, checked }[]`) sont celles de l'ancien tool.
 */
export class ChecklistTool implements BlockTool {
  private readonly api: API;
  private readonly block: BlockAPI;
  private readonly readOnly: boolean;
  private data: ChecklistData;
  private wrapper: HTMLElement | null = null;
  /** État de l'élément coupé par Entrée, le temps que le navigateur le scinde. */
  private splitting: { checked: boolean } | null = null;
  /** État à donner à l'élément issu d'une fusion avec un élément vide. */
  private merging: { checked: boolean } | null = null;

  constructor({ data, api, block, readOnly }: BlockToolConstructorOptions<ChecklistData>) {
    this.api = api;
    this.block = block;
    this.readOnly = readOnly ?? false;
    this.data = { items: Array.isArray(data?.items) ? data.items : [] };
  }

  static get toolbox() {
    return { icon: ICON, title: 'Checklist' };
  }

  static get isReadOnlySupported(): boolean {
    return true;
  }

  /** Entrée est gérée ici : Editor.js ne doit pas créer de bloc à sa place. */
  static get enableLineBreaks(): boolean {
    return true;
  }

  /** Mêmes conversions que `@editorjs/checklist`. */
  static get conversionConfig() {
    return {
      export: (data: ChecklistData) => data.items.map(({ text }) => text).join('. '),
      import: (text: string): ChecklistData => ({ items: [{ text, checked: false }] }),
    };
  }

  render(): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.classList.add(this.api.styles.block, CSS.wrapper);
    this.wrapper = wrapper;

    const items = this.data.items.length > 0 ? this.data.items : [{ text: '', checked: false }];
    for (const item of items) wrapper.append(createItem(item));

    if (this.readOnly) return wrapper;

    wrapper.contentEditable = 'true';
    wrapper.addEventListener('mousedown', (event) => this.onMouseDown(event));
    wrapper.addEventListener('keydown', (event) => this.onKeyDown(event));
    wrapper.addEventListener('input', (event) => this.onInput(event as InputEvent));
    return wrapper;
  }

  save(wrapper: HTMLElement): ChecklistData {
    const items = this.items(wrapper)
      .map((item) => ({ text: itemHtml(item), checked: item.classList.contains(CSS.checked) }))
      .filter((item) => item.text.trim().length > 0);
    return { items };
  }

  validate(data: ChecklistData): boolean {
    return data.items.length > 0;
  }

  private items(wrapper = this.wrapper): HTMLElement[] {
    if (!wrapper) return [];
    return Array.from(wrapper.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement && child.classList.contains(CSS.item),
    );
  }

  /** Élément de la liste qui contient `node`. */
  private itemOf(node: Node | null): HTMLElement | null {
    const element = node instanceof Element ? node : (node?.parentElement ?? null);
    const item = element?.closest<HTMLElement>(`.${CSS.item}`) ?? null;
    return item && item.parentElement === this.wrapper ? item : null;
  }

  /**
   * Un clic sur la case la coche ou la décoche. On empêche alors le
   * navigateur d'y poser le curseur ou d'y commencer une sélection.
   */
  private onMouseDown(event: MouseEvent): void {
    if (event.button !== 0) return;
    const item = this.itemOf(event.target as Node);
    if (!item || !onCheckbox(item, event)) return;
    event.preventDefault();
    item.classList.toggle(CSS.checked);
    this.block.dispatchChange();
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    this.syncCurrentInput();

    switch (event.key) {
      case 'Enter':
        this.onEnter(event, selection);
        break;
      case 'Backspace':
      case 'Delete':
        this.onDelete(event, selection);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
      case 'ArrowDown':
      case 'ArrowRight':
        this.onArrow(event, selection);
        break;
    }
  }

  /**
   * Editor.js tient chaque élément pour une zone de saisie distincte, et ne
   * met à jour celle qu'il croit active que lorsqu'elle reçoit le focus. Or le
   * focus reste ici sur la liste entière : on le lui signale avant chaque
   * touche, pour que ses flèches et son retour arrière partent du bon élément.
   */
  private syncCurrentInput(): void {
    for (const item of this.items()) item.dispatchEvent(new FocusEvent('focus'));
  }

  /**
   * Maj+flèche étend la sélection d'un élément à l'autre, nativement. Editor.js
   * y verrait sinon le bord d'une zone de saisie et sélectionnerait le bloc
   * entier ; on ne lui laisse que les bords de la liste.
   */
  private onArrow(event: KeyboardEvent, selection: Selection): void {
    if (!event.shiftKey || !selection.focusNode) return;
    const items = this.items();
    const backward = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
    const edgeItem = backward ? items[0] : items[items.length - 1];
    const focus = document.createRange();
    focus.setStart(selection.focusNode, selection.focusOffset);
    const atEdge = edgeItem !== undefined && isAtEdge(edgeItem, focus, backward ? 'start' : 'end');
    if (!atEdge) event.stopPropagation();
  }

  /**
   * Entrée scinde l'élément (natif, donc annulable) ; sur un dernier élément
   * vide, elle sort de la liste vers un nouveau paragraphe.
   */
  private onEnter(event: KeyboardEvent, selection: Selection): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const item = this.itemOf(selection.anchorNode);
    const items = this.items();

    if (selection.isCollapsed && item && item === items[items.length - 1] && isBlank(item)) {
      event.preventDefault();
      event.stopPropagation();
      this.leaveList(item, items.length === 1);
      return;
    }

    this.splitting = { checked: item?.classList.contains(CSS.checked) ?? false };
    // Pas de retour à la ligne dans un élément : Maj+Entrée scinde aussi.
    if (event.shiftKey) {
      event.preventDefault();
      document.execCommand('insertParagraph');
    }
  }

  private leaveList(item: HTMLElement, onlyItem: boolean): void {
    const index = this.api.blocks.getCurrentBlockIndex();
    if (onlyItem) {
      // Liste vide : elle redevient un paragraphe.
      this.api.blocks.insert('paragraph', {}, undefined, index, true, true);
      this.api.caret.setToBlock(index);
      return;
    }
    item.remove();
    this.api.blocks.insert('paragraph', {}, undefined, index + 1, true);
    this.api.caret.setToBlock(index + 1);
  }

  /**
   * Effacer au début (ou Suppr à la fin) d'un élément le fusionne avec son
   * voisin, nativement. Editor.js passerait sinon simplement à l'élément
   * voisin, qu'il prend pour une zone de saisie distincte.
   */
  private onDelete(event: KeyboardEvent, selection: Selection): void {
    if (!selection.isCollapsed) return;
    const item = this.itemOf(selection.anchorNode);
    if (!item) return;
    const range = selection.getRangeAt(0);

    // L'élément qui reçoit le texte, et celui qui le lui cède.
    const [into, from] =
      event.key === 'Backspace'
        ? [isAtEdge(item, range, 'start') ? item.previousElementSibling : null, item]
        : [item, isAtEdge(item, range, 'end') ? item.nextElementSibling : null];
    if (!into || !from) return;

    event.stopPropagation();
    // Le navigateur garde la classe de l'élément qui reçoit : effacer une
    // ligne vide ne doit pas décocher (ou cocher) celle qui la remplace.
    this.merging = isBlank(into) ? { checked: from.classList.contains(CSS.checked) } : null;
  }

  private onInput(event: InputEvent): void {
    const { splitting, merging } = this;
    this.splitting = null;
    this.merging = null;
    this.normalize();

    if (event.inputType.startsWith('delete') && merging) {
      this.itemOf(window.getSelection()?.anchorNode ?? null)?.classList.toggle(CSS.checked, merging.checked);
    }

    if (event.inputType === 'insertParagraph' && splitting) {
      // Le navigateur recopie les classes de l'élément scindé dans le nouveau :
      // seule la partie qui porte le texte d'origine reste cochée.
      const after = this.itemOf(window.getSelection()?.anchorNode ?? null);
      const before = after?.previousElementSibling;
      if (!after || !(before instanceof HTMLElement)) return;
      const keepsBefore = !isBlank(before);
      before.classList.toggle(CSS.checked, splitting.checked && keepsBefore);
      after.classList.toggle(CSS.checked, splitting.checked && !keepsBefore);
    }
  }

  /**
   * Remet la liste en forme après une édition native : tout contenu sorti
   * d'un élément (texte tapé sur une sélection entière, collage…) en
   * redevient un, et la liste garde au moins un élément.
   */
  private normalize(): void {
    const wrapper = this.wrapper;
    if (!wrapper) return;
    const selection = saveSelection();

    let current: HTMLElement | null = null;
    for (const node of Array.from(wrapper.childNodes)) {
      if (node instanceof HTMLElement && node.classList.contains(CSS.item)) {
        current = null;
        continue;
      }
      if (node instanceof HTMLElement && node.tagName === 'DIV') {
        // Élément recréé par le navigateur sans sa classe.
        node.removeAttribute('style');
        node.className = CSS.item;
        current = null;
        continue;
      }
      if (node instanceof Text && !node.data.trim() && !current) {
        node.remove();
        continue;
      }
      if (!current) {
        current = createItem({ text: '', checked: false });
        wrapper.insertBefore(current, node);
      }
      current.append(node);
    }

    if (this.items().length === 0) {
      const item = createItem({ text: '', checked: false });
      wrapper.append(item);
      window.getSelection()?.collapse(item, 0);
      return;
    }
    restoreSelection(selection);
  }
}

function createItem({ text, checked }: ChecklistItem): HTMLElement {
  const item = document.createElement('div');
  item.className = CSS.item;
  if (checked) item.classList.add(CSS.checked);
  item.innerHTML = text;
  return item;
}

/** HTML d'un élément, comme le rendait `@editorjs/checklist`. */
function itemHtml(item: HTMLElement): string {
  return item.innerHTML.replace('<br>', ' ').trim();
}

function isBlank(item: Element): boolean {
  return (item.textContent ?? '').trim() === '' && !item.querySelector('img');
}

/** Le pointeur est-il sur la case (dessinée en `::before`, à gauche de la première ligne) ? */
function onCheckbox(item: HTMLElement, event: MouseEvent): boolean {
  const rect = item.getBoundingClientRect();
  const lineHeight = parseFloat(getComputedStyle(item).lineHeight) || 24;
  return event.clientX - rect.left < CHECKBOX_ZONE && event.clientY - rect.top < lineHeight;
}

/** Le curseur est-il au tout début (ou à la toute fin) du texte de l'élément ? */
function isAtEdge(item: HTMLElement, caret: Range, edge: 'start' | 'end'): boolean {
  const range = document.createRange();
  range.selectNodeContents(item);
  if (edge === 'start') range.setEnd(caret.startContainer, caret.startOffset);
  else range.setStart(caret.endContainer, caret.endOffset);
  return range.toString().replace(/\u200b/g, '') === '' && !range.cloneContents().querySelector('img');
}

interface SavedSelection {
  anchor: Node;
  anchorOffset: number;
  focus: Node;
  focusOffset: number;
}

/** Les bornes de la sélection, pour la remettre si on déplace les nœuds qui la portent. */
function saveSelection(): SavedSelection | null {
  const selection = window.getSelection();
  if (!selection?.anchorNode || !selection.focusNode) return null;
  return {
    anchor: selection.anchorNode,
    anchorOffset: selection.anchorOffset,
    focus: selection.focusNode,
    focusOffset: selection.focusOffset,
  };
}

function restoreSelection(saved: SavedSelection | null): void {
  const selection = window.getSelection();
  if (!saved || !selection || !saved.anchor.isConnected || !saved.focus.isConnected) return;
  if (
    selection.anchorNode === saved.anchor &&
    selection.anchorOffset === saved.anchorOffset &&
    selection.focusNode === saved.focus &&
    selection.focusOffset === saved.focusOffset
  ) {
    return;
  }
  selection.setBaseAndExtent(saved.anchor, saved.anchorOffset, saved.focus, saved.focusOffset);
}
