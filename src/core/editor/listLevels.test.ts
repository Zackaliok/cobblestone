import { describe, expect, it } from 'vitest';

import { normalizeLevels, restyleLevel, shiftLevels, type ListLevel } from './listLevels';

/** `0 1 1o` : profondeurs, `o` pour un élément numéroté. */
const levels = (text: string): ListLevel[] =>
  text.split(' ').map((part) => ({ depth: parseInt(part, 10), style: part.endsWith('o') ? 'ordered' : 'unordered' }));
const show = (value: ListLevel[] | null) =>
  value?.map(({ depth, style }) => `${depth}${style === 'ordered' ? 'o' : ''}`).join(' ') ?? null;

describe('shiftLevels', () => {
  it.each([
    ['descend un élément', '0 0', 1, 1, '0 1'],
    ['emmène ses enfants', '0 0 1 0', 1, 1, '0 1 2 0'],
    ['descend une sélection', '0 0 0', 1, 2, '0 1 1'],
    ['prend le style des voisins', '0 1o 0', 2, 2, '0 1o 1o'],
    ['refuse le premier élément', '0 0', 0, 0, null],
    ['refuse deux crans sous le parent', '0 1', 1, 1, null],
    ['refuse un quatrième niveau', '0 1 2 2', 3, 3, null],
    ['refuse d’y pousser un enfant', '0 1 1 2', 2, 2, null],
    ['refuse un élément inconnu', '0 0', -1, -1, null],
  ])('%s', (_label, before, first, last, after) => {
    expect(show(shiftLevels(levels(before), first, last, 1, 'unordered'))).toBe(after);
  });

  it.each([
    ['remonte un élément et ses enfants', '0 1 2', 1, 1, '0 0 1'],
    ['prend le style de la liste au premier niveau', '0 1o', 1, 1, '0 0'],
    ['refuse le premier niveau, enfants compris', '0 0 1', 1, 1, null],
  ])('%s', (_label, before, first, last, after) => {
    expect(show(shiftLevels(levels(before), first, last, -1, 'unordered'))).toBe(after);
  });
});

describe('normalizeLevels', () => {
  it('comble les niveaux laissés par un parent supprimé', () => {
    expect(show(normalizeLevels(levels('1 2 0 2'), 'ordered'))).toBe('0o 1 0o 1');
  });
});

describe('restyleLevel', () => {
  it('ne touche que les voisins de même parent', () => {
    expect(show(restyleLevel(levels('0 1 2 1 0 1'), 1, 'ordered'))).toBe('0 1o 2 1o 0 1');
  });
});
