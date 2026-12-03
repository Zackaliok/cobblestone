/**
 * Plage de blocs modifiée entre deux états du document, chaque bloc étant
 * réduit à une signature comparable (son type et son contenu).
 *
 * Les blocs communs en tête et en queue sont écartés : il reste la plage
 * `[start, start + removed)` de `before`, remplacée par
 * `[start, start + added)` dans `after`. `null` si rien n'a changé.
 */
export interface BlockRangeChange {
  start: number;
  removed: number;
  added: number;
}

export function changedBlockRange(before: readonly string[], after: readonly string[]): BlockRangeChange | null {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  if (start === before.length && start === after.length) return null;

  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  return { start, removed: before.length - start - end, added: after.length - start - end };
}
