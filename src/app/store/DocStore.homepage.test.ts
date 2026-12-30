import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MemoryFileSystem } from '../../core/filesystem/MemoryFileSystem';
import type { Workspace } from '../../core/workspace/types';
import { askToLeave } from '../unsavedChanges';
import { useDocStore, workspaceManager } from './DocStore';

vi.mock('../unsavedChanges', () => ({ askToLeave: vi.fn() }));

const ask = vi.mocked(askToLeave);
const workspace: Workspace = {
  id: 'accueil',
  name: 'Accueil',
  type: 'local',
  location: 'memory://accueil',
  status: 'ready',
};

beforeEach(() => {
  ask.mockReset();
  workspaceManager.attach(
    workspace.id,
    new MemoryFileSystem(workspace.location, { 'todo.md': '# Todo', 'autre.md': '# Autre' }),
  );
  useDocStore.setState({
    workspaces: [workspace],
    activeWorkspaceId: workspace.id,
    open: null,
    draft: '',
    persisted: '',
    conflict: null,
    viewedFile: null,
    recents: [],
    view: 'wysiwyg',
    homepage: null,
    status: null,
  });
});

describe("page d'accueil", () => {
  it('ouvre la note liée', async () => {
    useDocStore.getState().setHomepage(workspace.id, 'todo.md');
    await useDocStore.getState().openHomepage();

    expect(useDocStore.getState().open).toEqual({ workspaceId: workspace.id, path: 'todo.md' });
    expect(useDocStore.getState().draft).toBe('# Todo');
  });

  it('revient à l’éditeur depuis le graphe', async () => {
    useDocStore.getState().setHomepage(workspace.id, 'todo.md');
    useDocStore.setState({ view: 'graph' });

    await useDocStore.getState().openHomepage();

    expect(useDocStore.getState().view).toBe('wysiwyg');
  });

  it('affiche l’écran vide si aucune note n’est liée', async () => {
    await useDocStore.getState().openNote(workspace.id, 'autre.md');

    await useDocStore.getState().openHomepage();

    expect(useDocStore.getState().open).toBeNull();
  });

  it('protège le brouillon en cours', async () => {
    await useDocStore.getState().openNote(workspace.id, 'autre.md');
    useDocStore.getState().setHomepage(workspace.id, 'todo.md');
    useDocStore.getState().setDraft('# Autre modifié');
    ask.mockResolvedValue('cancel');

    await useDocStore.getState().openHomepage();

    expect(useDocStore.getState().open?.path).toBe('autre.md');
    expect(useDocStore.getState().draft).toBe('# Autre modifié');
  });

  it('suit le renommage de la note liée', async () => {
    useDocStore.getState().setHomepage(workspace.id, 'todo.md');

    await useDocStore.getState().renameNote(workspace.id, 'todo.md', 'jour.md');

    expect(useDocStore.getState().homepage).toEqual({ workspaceId: workspace.id, path: 'jour.md' });
  });

  it('est déliée quand la note est supprimée', async () => {
    useDocStore.getState().setHomepage(workspace.id, 'todo.md');

    await useDocStore.getState().deleteNote(workspace.id, 'todo.md');

    expect(useDocStore.getState().homepage).toBeNull();
  });

  it('est déliée quand son workspace est retiré', async () => {
    useDocStore.getState().setHomepage(workspace.id, 'todo.md');

    await useDocStore.getState().removeWorkspace(workspace.id);

    expect(useDocStore.getState().homepage).toBeNull();
  });

  it('signale un workspace indisponible sans rien ouvrir', async () => {
    useDocStore.setState({
      workspaces: [{ ...workspace, status: 'unavailable' }],
      homepage: { workspaceId: workspace.id, path: 'todo.md' },
    });

    await useDocStore.getState().openHomepage();

    expect(useDocStore.getState().open).toBeNull();
    expect(useDocStore.getState().status?.tone).toBe('error');
  });
});
