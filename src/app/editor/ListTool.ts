import type {
  API,
  BlockAPI,
  BlockTool,
  BlockToolConstructorOptions,
  HTMLPasteEvent,
  PasteEvent,
} from '@editorjs/editorjs';

import {
  MAX_LIST_DEPTH,
  normalizeLevels,
  numberLevels,
  restyleLevel,
  shiftLevels,
  type ListLevel,
  type ListStyle,
} from '../../core/editor/listLevels';
import { listItems, listRows, type ListData, type ListRow } from '../../core/parser/nestedList';
import { textBeforeCaret } from './caretBlock';

const CSS = {
  wrapper: 'cdx-list',
  item: 'cdx-list__item',
};

const svg = (paths: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24">${paths}</svg>`;

export const ICON_UNORDERED_LIST = svg(
  '<path stroke="currentColor" stroke-linecap="round" stroke-width="2" ' +
    'd="M9 7h10M9 12h10M9 17h10M5 17h-.01M5 12h-.01M5 7h-.01"/>',
);

export const ICON_ORDERED_LIST = svg(
  '<path stroke="currentColor" stroke-linecap="round" stroke-width="2" d="M11 7h7M11 12h7M11 17h7"/>' +
    '<path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" ' +
    'd="M5.5 5.5 7 4.8v4.4M5.6 14.2c.3-.5.8-.8 1.4-.8.7 0 1.2.4 1.2 1 0 .9-1.4 1.6-2.6 3h2.7"/>',
);

/**
 * Listes à puces et numérotées du WYSIWYG, à la place de `@editorjs/list`, qui
 * n'a qu'un niveau.
 *
 * Tab descend un élément d'un cran, Maj+Tab le remonte, jusqu'à trois niveaux.
 * Dans le DOM la liste reste plate : chaque `<li>` porte sa profondeur
 * (`data-depth`), son style (`data-style`) et son numéro (`data-number`), que
 * la feuille de style traduit en retrait et en puce. Découpe, fusion et
 * sélection d'éléments restent ainsi natives, comme dans une liste simple ;
 * l'outil ne répare ensuite que les niveaux.
 */
export class ListTool implements BlockTool {
  private readonly api: API;
  private readonly block: BlockAPI;
  private readonly readOnly: boolean;
  private data: ListData;
  private wrapper: HTMLElement | null = null;
  /** Dernier élément où était le curseur : ouvrir les réglages efface la sélection. */
  private lastItem: HTMLElement | null = null;

  constructor({ data, api, block, readOnly }: BlockToolConstructorOptions<ListData>) {
    this.api = api;
    this.block = block;
    this.readOnly = readOnly ?? false;
    this.data = {
      ...data,
      style: data?.style === 'ordered' ? 'ordered' : 'unordered',
      items: Array.isArray(data?.items) ? data.items : [],
    };
  }

  static get toolbox() {
    return { icon: ICON_UNORDERED_LIST, title: 'List' };
  }

  static get isReadOnlySupported(): boolean {
    return true;
  }

  /** Entrée crée un élément : Editor.js ne doit pas créer de bloc à sa place. */
  static get enableLineBreaks(): boolean {
    return true;
  }

  static get conversionConfig() {
    return {
      export: (data: ListData) => listRows(data).map(({ text }) => text).join('. '),
      import: (text: string): ListData => ({ style: 'unordered', items: [text] }),
    };
  }

  static get sanitize() {
    return { style: {}, items: { br: true } };
  }

  static get pasteConfig() {
    return { tags: ['OL', 'UL', 'LI'] };
  }

  render(): HTMLElement {
    const wrapper: HTMLElement = document.createElement(this.data.style === 'ordered' ? 'ol' : 'ul');
    wrapper.classList.add(this.api.styles.block, CSS.wrapper);
    this.wrapper = wrapper;

    const rows = listRows(this.data);
    if (rows.length === 0) rows.push({ text: '', depth: 0, style: this.data.style });
    for (const { text } of rows) wrapper.append(createItem(text));
    this.applyLevels(rows);

    if (this.readOnly) return wrapper;

    wrapper.contentEditable = 'true';
    wrapper.addEventListener('keydown', (event) => this.onKeyDown(event));
    wrapper.addEventListener('input', () => this.applyLevels(normalizeLevels(this.levels(), this.data.style)));
    for (const type of ['keyup', 'mouseup']) {
      wrapper.addEventListener(type, () => {
        this.lastItem = this.currentItem();
      });
    }
    return wrapper;
  }

  save(): ListData {
    const levels = this.levels();
    const rows = this.items()
      .map((item, index): ListRow => ({ text: item.innerHTML, ...levels[index]! }))
      .filter(({ text }) => text.replace('<br>', ' ').trim() !== '');
    // Un élément vide n'est pas écrit : ses enfants remontent d'autant.
    const { style, layout } = this.data;
    return { style, items: listItems(listRows({ style, items: rows })), ...(layout && { layout }) };
  }

  /** Les réglages portent sur le niveau où se trouve le curseur. */
  renderSettings() {
    const current = Math.max(0, this.items().indexOf((this.currentItem() ?? this.lastItem)!));
    const active = this.levels()[current]?.style;
    const option = (style: ListStyle, label: string, icon: string) => ({
      icon,
      label,
      isActive: active === style,
      closeOnActivate: true,
      onActivate: () => this.setStyle(current, style),
    });
    return [
      option('unordered', 'Liste à puces', ICON_UNORDERED_LIST),
      option('ordered', 'Liste numérotée', ICON_ORDERED_LIST),
    ];
  }

  onPaste(event: PasteEvent): void {
    this.data = pastedList((event as HTMLPasteEvent).detail.data);
    const previous = this.wrapper;
    previous?.replaceWith(this.render());
  }

  private items(): HTMLElement[] {
    return Array.from(this.wrapper?.querySelectorAll<HTMLElement>(`.${CSS.item}`) ?? []);
  }

  private levels(): ListLevel[] {
    return this.items().map((item) => ({
      depth: Number(item.dataset.depth) || 0,
      style: item.dataset.style === 'ordered' ? 'ordered' : 'unordered',
    }));
  }

  private applyLevels(levels: readonly ListLevel[]): void {
    const numbers = numberLevels(levels);
    this.items().forEach((item, index) => setLevel(item, levels[index]!, numbers[index]!));
  }

  private itemOf(node: Node | null): HTMLElement | null {
    const element = node instanceof Element ? node : (node?.parentElement ?? null);
    const item = element?.closest<HTMLElement>(`.${CSS.item}`) ?? null;
    return item && this.wrapper?.contains(item) ? item : null;
  }

  private currentItem(): HTMLElement | null {
    return this.itemOf(window.getSelection()?.anchorNode ?? null);
  }

  private setStyle(index: number, style: ListStyle): void {
    const levels = this.levels();
    if (levels[index]?.depth) {
      this.applyLevels(restyleLevel(levels, index, style));
      this.block.dispatchChange();
      return;
    }
    // Le premier niveau est le style de la liste, donc sa balise.
    const items = this.items();
    this.data = { ...this.data, style, items: [] };
    const previous = this.wrapper;
    const wrapper = this.render();
    wrapper.replaceChildren(...items);
    this.applyLevels(normalizeLevels(levels, style));
    previous?.replaceWith(wrapper);
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);

    switch (event.key) {
      case 'Tab':
        // Même sans effet, Tab ne doit pas faire sauter le curseur au bloc suivant.
        consume(event);
        this.shift(range, event.shiftKey ? -1 : 1);
        break;
      case 'Enter':
        this.onEnter(event);
        break;
      case 'Backspace':
        this.onBackspace(event, range);
        break;
    }
  }

  /** Change de niveau les éléments touchés par la sélection ; faux si c'est impossible. */
  private shift(range: Range, step: 1 | -1): boolean {
    const items = this.items();
    const first = items.indexOf(this.itemOf(range.startContainer)!);
    const last = items.indexOf(this.itemOf(range.endContainer)!);
    const levels = shiftLevels(this.levels(), first, last, step, this.data.style);
    if (!levels) return false;
    this.applyLevels(levels);
    this.block.dispatchChange();
    return true;
  }

  /** Sur un élément vide, Entrée remonte d'un niveau, puis sort de la liste par la fin. */
  private onEnter(event: KeyboardEvent): void {
    const items = this.items();
    const item = this.currentItem();
    if (!item || (item.textContent ?? '').trim() !== '') return;

    if (Number(item.dataset.depth) > 0) {
      consume(event);
      const range = document.createRange();
      range.selectNodeContents(item);
      this.shift(range, -1);
      return;
    }
    if (items.length < 2 || item !== items[items.length - 1]) return;
    consume(event);
    item.remove();
    this.api.blocks.insert();
    this.api.caret.setToBlock(this.api.blocks.getCurrentBlockIndex());
  }

  /** Au début d'un sous-élément, Retour arrière le remonte avant de le fusionner. */
  private onBackspace(event: KeyboardEvent, range: Range): void {
    const items = this.items();
    const item = this.currentItem();
    if (!item || !range.collapsed) return;

    if (items.length < 2) {
      if (item.innerHTML.replace('<br>', ' ').trim() === '') event.preventDefault();
      return;
    }
    if (Number(item.dataset.depth) === 0) return;
    if (textBeforeCaret(item, range).replace(/\u200b/g, '') !== '') return;
    if (this.shift(range, -1)) consume(event);
  }
}

function consume(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

function createItem(text: string): HTMLElement {
  const item = document.createElement('li');
  item.className = CSS.item;
  item.innerHTML = text;
  return item;
}

/** N'écrit que ce qui change : chaque écriture réveille l'observateur d'Editor.js. */
function setLevel(item: HTMLElement, { depth, style }: ListLevel, number: number): void {
  const attributes = { depth: String(depth), style, number: String(number) };
  for (const [name, value] of Object.entries(attributes)) {
    if (item.dataset[name] !== value) item.dataset[name] = value;
  }
}

const isList = (node: Node): node is HTMLElement => node instanceof HTMLElement && /^[OU]L$/.test(node.tagName);

/** Liste collée depuis une autre application ; au-delà du dernier niveau, tout y reste. */
function pastedList(element: HTMLElement): ListData {
  const style: ListStyle = element.tagName === 'OL' ? 'ordered' : 'unordered';
  const rows: ListRow[] = [];

  const readItem = (item: HTMLElement, level: ListLevel) => {
    const text = document.createElement('div');
    const sublists: HTMLElement[] = [];
    for (const node of Array.from(item.childNodes)) {
      if (isList(node)) sublists.push(node);
      else text.append(node.cloneNode(true));
    }
    if (text.innerHTML.trim()) rows.push({ text: text.innerHTML.trim(), ...level });
    for (const list of sublists) readList(list, level.depth + 1);
  };
  const readList = (list: HTMLElement, depth: number) => {
    const level: ListLevel = {
      depth: Math.min(depth, MAX_LIST_DEPTH),
      style: list.tagName === 'OL' ? 'ordered' : 'unordered',
    };
    for (const child of Array.from(list.children)) {
      // Google Docs et Word posent la sous-liste à côté de l'élément, pas dedans.
      if (isList(child)) readList(child, depth + 1);
      else if (child instanceof HTMLElement) readItem(child, level);
    }
  };

  if (element.tagName === 'LI') readItem(element, { depth: 0, style });
  else readList(element, 0);
  return { style, items: listItems(listRows({ style, items: rows })) };
}
