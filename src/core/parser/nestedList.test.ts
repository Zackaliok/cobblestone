import { describe, expect, it } from 'vitest';

import { listRows, listToMarkdown, parseNestedList, type ListRow } from './nestedList';

const row = (text: string, depth: number, style: ListRow['style'] = 'unordered'): ListRow => ({ text, depth, style });

describe('listToMarkdown', () => {
  it('élargit le retrait sous un numéro à deux chiffres', () => {
    const rows = [...Array.from({ length: 10 }, () => row('x', 0, 'ordered')), row('y', 1)];
    expect(listToMarkdown(rows).split('\n').slice(-2)).toEqual(['10. x', '    - y']);
  });

  it('reprend la numérotation sous chaque parent et après une puce', () => {
    const rows = [row('a', 0), row('b', 1, 'ordered'), row('c', 0), row('d', 1, 'ordered'), row('e', 1), row('f', 1, 'ordered')];
    expect(listToMarkdown(rows)).toBe('- a\n  1. b\n- c\n  1. d\n  - e\n  1. f');
  });

  it('écrit un élément ajouté comme le reste du fichier', () => {
    const { rows, layout } = parseNestedList(['* a', '    * b'])!;
    expect(listToMarkdown([...rows, row('c', 2)], layout)).toBe('* a\n    * b\n        * c');
  });

  it('abandonne le retrait du fichier s’il ne rattache plus l’élément à son parent', () => {
    const { rows, layout } = parseNestedList(['- a', '  - b'])!;
    const ordered = rows.map((item) => (item.depth === 0 ? { ...item, style: 'ordered' as const } : item));
    expect(listToMarkdown(ordered, { ...layout, indent: '  ' })).toBe('1. a\n   - b');
  });

  it('garde une ligne coupée dans son sous-élément', () => {
    expect(listToMarkdown([row('a', 0), row('b\nsuite', 1)])).toBe('- a\n  - b\n    suite');
  });
});

describe('listRows', () => {
  it('ne laisse pas de sous-élément sans parent', () => {
    expect(listRows({ style: 'ordered', items: [row('a', 2), row('b', 2)] })).toEqual([
      row('a', 0, 'ordered'),
      row('b', 1),
    ]);
  });
});
