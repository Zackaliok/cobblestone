import { describe, expect, it } from 'vitest';

import { changedBlockRange } from './blockDiff';

describe('changedBlockRange', () => {
  it('ne rend rien pour deux états identiques', () => {
    expect(changedBlockRange(['a', 'b'], ['a', 'b'])).toBeNull();
    expect(changedBlockRange([], [])).toBeNull();
  });

  it('repère un bloc modifié', () => {
    expect(changedBlockRange(['a', 'b', 'c'], ['a', 'B', 'c'])).toEqual({ start: 1, removed: 1, added: 1 });
  });

  it('repère des blocs insérés après le bloc courant', () => {
    expect(changedBlockRange(['a', 'b'], ['a', 'x', 'y', 'b'])).toEqual({ start: 1, removed: 0, added: 2 });
  });

  it('repère un bloc vide remplacé par des blocs collés', () => {
    expect(changedBlockRange(['a', '', 'c'], ['a', 'h', 'p', 'c'])).toEqual({ start: 1, removed: 1, added: 2 });
  });

  it('ne compte pas deux fois un bloc commun en tête et en queue', () => {
    expect(changedBlockRange(['a'], ['a', 'a'])).toEqual({ start: 1, removed: 0, added: 1 });
    expect(changedBlockRange(['a', 'a'], ['a'])).toEqual({ start: 1, removed: 1, added: 0 });
  });
});
