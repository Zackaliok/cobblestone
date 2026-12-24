import { beforeEach, describe, expect, it } from 'vitest';

import { MemoryFileSystem } from '../../core/filesystem/MemoryFileSystem';
import type { Workspace } from '../../core/workspace/types';
import { useDocStore, workspaceManager } from './DocStore';

const ID = 'actualiser';
let fileSystem: MemoryFileSystem;

const store = () => useDocStore.getState();

beforeEach(async () => {
  fileSystem = new MemoryFileSystem('memory://actualiser', { 'a.md': '# A', 'b.md': '# B' });
  // Surveillance muette : seul le bouton doit faire remonter les changements.
  fileSystem.watch = async () => () => {};
  workspaceManager.attach(ID, fileSystem);

  const workspace: Workspace = {
    id: ID,
    name: 'Docs',
    type: 'local',
    location: 'memory://actualiser',
    status: 'ready',
  };
  useDocStore.setState({
    workspaces: [workspace],
    activeWorkspaceId: ID,
    open: null,
    draft: '',
    persisted: '',
    conflict: null,
    status: null,
  });
  await store().refreshWorkspace(ID);
  await store().openNote(ID, 'a.md');
});

describe('reloadWorkspace', () => {
  it('fait apparaître les fichiers ajoutés et disparaître les fichiers supprimés', async () => {
    await fileSystem.write('dossier/c.md', '# C');
    await fileSystem.remove('b.md');

    await store().reloadWorkspace(ID);

    expect(store().trees[ID]?.map((entry) => entry.name)).toEqual(['dossier', 'a.md']);
    expect(store().notesByWorkspace[ID]?.map((note) => note.path).sort()).toEqual([
      'a.md',
      'dossier/c.md',
    ]);
    expect(store().status).toEqual({ text: 'Fichiers de « Docs » actualisés', tone: 'info' });
  });

  it('recharge le document ouvert si son brouillon est intact', async () => {
    await fileSystem.write('a.md', '# A modifié ailleurs');

    await store().reloadWorkspace(ID);

    expect(store().draft).toBe('# A modifié ailleurs');
    expect(store().status?.text).toBe('a.md rechargé depuis le disque');
  });

  it('n’écrase pas un brouillon modifié : signale un conflit', async () => {
    store().setDraft('# Mon brouillon');
    await fileSystem.write('a.md', '# A modifié ailleurs');

    await store().reloadWorkspace(ID);

    expect(store().draft).toBe('# Mon brouillon');
    expect(store().conflict).toEqual({ disk: '# A modifié ailleurs' });
  });

  it('n’annonce pas de succès si le dossier est inaccessible, puis le retrouve', async () => {
    useDocStore.setState({ status: null });
    const list = fileSystem.list.bind(fileSystem);
    fileSystem.list = async () => {
      throw new Error('disque débranché');
    };

    await store().reloadWorkspace(ID);
    expect(store().workspaces[0]?.status).toBe('unavailable');
    expect(store().status).toBeNull();

    fileSystem.list = list;
    await store().reloadWorkspace(ID);
    expect(store().workspaces[0]?.status).toBe('ready');
  });
});
