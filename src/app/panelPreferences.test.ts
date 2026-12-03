import { describe, expect, it } from 'vitest';

import { readBottomPanelCollapsed, rememberBottomPanelCollapsed } from './panelPreferences';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe('préférence du panneau des références', () => {
  it('est replié par défaut', () => {
    expect(readBottomPanelCollapsed(memoryStorage())).toBe(true);
    expect(readBottomPanelCollapsed(null)).toBe(true);
  });

  it('garde le choix de l’utilisateur', () => {
    const storage = memoryStorage();
    rememberBottomPanelCollapsed(false, storage);
    expect(readBottomPanelCollapsed(storage)).toBe(false);
    rememberBottomPanelCollapsed(true, storage);
    expect(readBottomPanelCollapsed(storage)).toBe(true);
  });

  it('se rabat sur replié si le stockage échoue', () => {
    const broken = {
      getItem: () => {
        throw new Error('indisponible');
      },
      setItem: () => {
        throw new Error('indisponible');
      },
    };
    expect(readBottomPanelCollapsed(broken)).toBe(true);
    expect(() => rememberBottomPanelCollapsed(false, broken)).not.toThrow();
  });
});
