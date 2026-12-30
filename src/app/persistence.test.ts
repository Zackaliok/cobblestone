import { describe, expect, it } from 'vitest';

import { normalizeSession } from './persistence';

describe('normalizeSession', () => {
  it('lit une session antérieure à la page d’accueil', () => {
    const session = normalizeSession({ workspaces: [], activeWorkspaceId: 'a' });
    expect(session).toEqual({ workspaces: [], activeWorkspaceId: 'a', homepage: null });
  });

  it('garde une page d’accueil valide', () => {
    const homepage = { workspaceId: 'a', path: 'todo.md' };
    expect(normalizeSession({ workspaces: [], activeWorkspaceId: null, homepage }).homepage).toEqual(
      homepage,
    );
  });

  it('écarte une page d’accueil malformée', () => {
    const session = normalizeSession({
      workspaces: [],
      activeWorkspaceId: null,
      homepage: { workspaceId: 3 } as never,
    });
    expect(session.homepage).toBeNull();
  });

  it('repart vide sans session', () => {
    expect(normalizeSession(undefined)).toEqual({
      workspaces: [],
      activeWorkspaceId: null,
      homepage: null,
    });
  });
});
