/**
 * Listes du WYSIWYG <-> lignes Markdown, sous-listes comprises.
 */

import { MAX_LIST_DEPTH, normalizeLevels, numberLevels, type ListLevel, type ListStyle } from '../editor/listLevels';

/** Élément et son niveau ; `text` est du HTML inline dans un bloc, du Markdown dans un fichier. */
export interface ListRow extends ListLevel {
  text: string;
}

/** Un élément de premier niveau, qui a le style de la liste, se réduit à son texte. */
export type ListItem = string | ListRow;

/**
 * Écriture d'une liste imbriquée dans le fichier, gardée pour que
 * l'enregistrer ne reformate pas les lignes auxquelles on n'a pas touché.
 */
export interface ListLayout {
  /** Retrait par niveau (`'    '`, `'\t'`) ; absent : aligné sur le texte du parent. */
  indent?: string;
  /** Puce de chaque niveau (`-`, `*`, `+`). */
  bullets: string[];
  /** Ponctuation des numéros de chaque niveau (`.`, `)`). */
  delimiters: string[];
}

export interface ListData {
  style: ListStyle;
  items: ListItem[];
  layout?: ListLayout;
}

const ITEM_LINE = /^([ \t]*)(?:([-*+])|\d+([.)]))\s+(.*)$/;
/** Case à cocher : le bloc liste l'afficherait en texte, alors que l'aperçu la dessine. */
const TASK_TEXT = /^\[[ xX]\]\s/;
const TAB_WIDTH = 4;

/** Éléments d'un bloc liste, chacun avec son niveau. */
export function listRows({ style, items }: Pick<ListData, 'style' | 'items'>): ListRow[] {
  const rows = items.map((item) => (typeof item === 'string' ? { text: item, depth: 0, style } : item));
  const levels = normalizeLevels(rows, style);
  return rows.map(({ text }, index) => ({ text, ...levels[index]! }));
}

/** Inverse de `listRows`. */
export function listItems(rows: readonly ListRow[]): ListItem[] {
  return rows.map(({ text, depth, style }) => (depth === 0 ? text : { text, depth, style }));
}

/**
 * Lit une liste imbriquée. `null` si le bloc liste ne saurait pas la réécrire
 * à l'identique (plus de trois niveaux, retraits irréguliers, numérotation
 * libre, cases à cocher…) : elle reste alors en MDX brut.
 */
export function parseNestedList(lines: readonly string[]): { rows: ListRow[]; layout: ListLayout } | null {
  const rows: ListRow[] = [];
  const bullets: string[] = [];
  const delimiters: string[] = [];
  /** Colonne où commence le texte de chaque ancêtre de la ligne courante. */
  const parents: number[] = [];
  let firstIndent = '';

  for (const line of lines) {
    const match = ITEM_LINE.exec(line);
    if (!match) return null;
    const [, indent = '', bullet, delimiter, text = ''] = match;
    if (text.trim() === '' || TASK_TEXT.test(text)) return null;

    // Comme en CommonMark, un élément est l'enfant du dernier dont il atteint le texte.
    const column = columnOf(indent);
    while (parents.length > 0 && column < parents[parents.length - 1]!) parents.pop();
    const depth = parents.length;
    if (depth > MAX_LIST_DEPTH) return null;
    parents.push(column + line.length - indent.length - text.length);

    if (bullet) bullets[depth] ??= bullet;
    else delimiters[depth] ??= delimiter!;
    firstIndent ||= indent;
    rows.push({ text, depth, style: bullet ? 'unordered' : 'ordered' });
  }

  const layout: ListLayout = {
    bullets: Array.from(bullets, (value) => value ?? '-'),
    delimiters: Array.from(delimiters, (value) => value ?? '.'),
  };
  const source = lines.join('\n');
  for (const candidate of [layout, { ...layout, indent: firstIndent }]) {
    if (listToMarkdown(rows, candidate) === source) return { rows, layout: candidate };
  }
  return null;
}

/** Écrit une liste dont le texte des éléments est déjà en Markdown. */
export function listToMarkdown(rows: readonly ListRow[], layout?: ListLayout): string {
  const numbers = numberLevels(rows);
  /** Colonne du texte du dernier élément de chaque niveau. */
  const contents: number[] = [];

  return rows
    .map(({ text, depth, style }, index) => {
      const marker =
        style === 'ordered'
          ? `${numbers[index]}${atDepth(layout?.delimiters, depth) ?? '.'} `
          : `${atDepth(layout?.bullets, depth) ?? '-'} `;

      const indent = depth === 0 ? '' : childIndent(contents[depth - 1] ?? 0, depth, layout?.indent);
      contents[depth] = columnOf(indent) + marker.length;
      const continuation = depth === 0 ? '\n' : `\n${' '.repeat(contents[depth]!)}`;
      return `${indent}${marker}${text.replace(/\n/g, continuation)}`;
    })
    .join('\n');
}

/**
 * Retrait d'un sous-élément. Celui du fichier ne vaut que s'il rattache bien
 * l'élément à son parent, dont le texte commence en `content` : trop court
 * (`10. ` est plus large que `9. `) il en ferait un voisin, trop long du code.
 */
function childIndent(content: number, depth: number, unit?: string): string {
  const indent = (unit ?? '').repeat(depth);
  const column = columnOf(indent);
  return column >= content && column <= content + 3 ? indent : ' '.repeat(content);
}

/** Un niveau absent du fichier s'écrit comme le plus proche au-dessus. */
function atDepth(values: string[] | undefined, depth: number): string | undefined {
  return values?.[Math.min(depth, values.length - 1)];
}

/** Largeur d'un retrait, les tabulations allant au multiple de quatre suivant. */
function columnOf(indent: string): number {
  let column = 0;
  for (const char of indent) column += char === '\t' ? TAB_WIDTH - (column % TAB_WIDTH) : 1;
  return column;
}
