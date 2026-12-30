/**
 * Niveaux d'une liste du WYSIWYG.
 *
 * Une liste imbriquée y est une suite *plate* d'éléments, chacun portant sa
 * profondeur : le parent d'un élément est le dernier élément moins profond qui
 * le précède. Ces fonctions ne voient que les niveaux, jamais le texte ; elles
 * rendent un nouveau tableau, de même longueur.
 */

export type ListStyle = 'ordered' | 'unordered';

export interface ListLevel {
  /** 0 pour le premier niveau. */
  depth: number;
  style: ListStyle;
}

/** Trois niveaux : au-delà, une liste reste en MDX brut. */
export const MAX_LIST_DEPTH = 2;

/**
 * Rend les niveaux cohérents : la liste commence au premier niveau, un élément
 * n'est jamais plus d'un cran sous le précédent, et le premier niveau a le
 * style de la liste. À rappeler après une suppression, qui peut emporter un
 * parent sans ses enfants.
 */
export function normalizeLevels(levels: readonly ListLevel[], listStyle: ListStyle): ListLevel[] {
  let previous = -1;
  return levels.map(({ depth, style }) => {
    previous = Math.max(0, Math.min(depth, previous + 1, MAX_LIST_DEPTH));
    return { depth: previous, style: previous === 0 ? listStyle : style };
  });
}

/**
 * Descend (`step` = 1) ou remonte (`step` = -1) d'un cran les éléments de
 * `first` à `last`, avec les enfants du dernier. `null` si c'est impossible :
 * pas d'élément au-dessus pour servir de parent, profondeur maximale atteinte,
 * ou déjà au premier niveau.
 */
export function shiftLevels(
  levels: readonly ListLevel[],
  first: number,
  last: number,
  step: 1 | -1,
  listStyle: ListStyle,
): ListLevel[] | null {
  if (!levels[first] || !levels[last]) return null;
  let end = last + 1;
  // Au premier niveau, un élément ne remonte pas : ses enfants non plus.
  if (step === 1 || levels[last]!.depth > 0) {
    while (end < levels.length && levels[end]!.depth > levels[last]!.depth) end += 1;
  }
  const moved = levels.slice(first, end);

  if (step === 1) {
    const above = levels[first - 1];
    if (!above || levels[first]!.depth > above.depth) return null;
    if (moved.some(({ depth }) => depth >= MAX_LIST_DEPTH)) return null;
  } else if (moved.every(({ depth }) => depth === 0)) {
    return null;
  }

  const next = [...levels];
  for (let index = first; index < end; index += 1) {
    const depth = Math.max(0, levels[index]!.depth + step);
    // L'élément rejoint les voisins déjà présents à ce niveau : il en prend le style.
    const style = previousSibling(next, index, depth)?.style ?? levels[index]!.style;
    next[index] = { depth, style };
  }
  return normalizeLevels(next, listStyle);
}

/** Donne `style` à l'élément `index` et à ses voisins de même parent. */
export function restyleLevel(levels: readonly ListLevel[], index: number, style: ListStyle): ListLevel[] {
  const depth = levels[index]?.depth;
  if (depth === undefined) return [...levels];
  let start = index;
  while (start > 0 && levels[start - 1]!.depth >= depth) start -= 1;
  let end = index + 1;
  while (end < levels.length && levels[end]!.depth >= depth) end += 1;
  return levels.map((level, position) =>
    position >= start && position < end && level.depth === depth ? { depth, style } : level,
  );
}

/** Numéro de chaque élément parmi ses voisins ; 0 pour une puce, qui interrompt la numérotation. */
export function numberLevels(levels: readonly ListLevel[]): number[] {
  const counters: number[] = [];
  return levels.map(({ depth, style }) => {
    counters.length = Math.min(counters.length, depth + 1);
    counters[depth] = style === 'ordered' ? (counters[depth] ?? 0) + 1 : 0;
    return counters[depth]!;
  });
}

function previousSibling(levels: readonly ListLevel[], index: number, depth: number): ListLevel | null {
  for (let position = index - 1; position >= 0; position -= 1) {
    const level = levels[position]!;
    if (level.depth === depth) return level;
    if (level.depth < depth) return null;
  }
  return null;
}
