import { describe, expect, it } from 'vitest';

import { isHomeShortcut } from './homepage';

const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, key: 'h' };

describe('isHomeShortcut', () => {
  it('reconnaît Ctrl+Maj+H et Cmd+Maj+H', () => {
    expect(isHomeShortcut({ ...base, ctrlKey: true, shiftKey: true, key: 'H' })).toBe(true);
    expect(isHomeShortcut({ ...base, metaKey: true, shiftKey: true, key: 'H' })).toBe(true);
    expect(isHomeShortcut({ ...base, ctrlKey: true, shiftKey: true, key: 'h' })).toBe(true);
  });

  it('ignore Ctrl+H, Maj+H et les combinaisons avec Alt', () => {
    expect(isHomeShortcut({ ...base, ctrlKey: true, key: 'h' })).toBe(false);
    expect(isHomeShortcut({ ...base, shiftKey: true, key: 'H' })).toBe(false);
    expect(isHomeShortcut({ ...base, ctrlKey: true, altKey: true, shiftKey: true, key: 'H' })).toBe(
      false,
    );
  });

  it('ignore les autres touches', () => {
    expect(isHomeShortcut({ ...base, ctrlKey: true, shiftKey: true, key: 'J' })).toBe(false);
  });
});
