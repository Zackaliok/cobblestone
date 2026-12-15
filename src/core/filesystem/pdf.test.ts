import { describe, expect, it } from 'vitest';

import { WorkspaceManager } from '../workspace/WorkspaceManager';
import { isPdfFile, isViewableFile, isWorkspaceFile } from './FileSystem';
import { MemoryFileSystem } from './MemoryFileSystem';

const PDF = new TextEncoder().encode('%PDF-1.7\n');

describe('détection des PDF', () => {
  it('reconnaît .pdf quelle que soit la casse', () => {
    expect(isPdfFile('specs/client.pdf')).toBe(true);
    expect(isPdfFile('CAHIER.PDF')).toBe(true);
    expect(isPdfFile('pdf.mdx')).toBe(false);
    expect(isPdfFile('notes.pdf.txt')).toBe(false);
  });

  it('en fait un fichier du workspace, affiché par une visionneuse', () => {
    expect(isWorkspaceFile('client.pdf')).toBe(true);
    expect(isViewableFile('client.pdf')).toBe(true);
    expect(isViewableFile('logo.png')).toBe(true);
    expect(isViewableFile('index.mdx')).toBe(false);
  });
});

describe('workspace avec des PDF', () => {
  const setup = () => {
    const manager = new WorkspaceManager();
    manager.attach(
      'w',
      new MemoryFileSystem('memory://w', {
        'index.mdx': '# Accueil\n',
        'docs/specs-client.pdf': PDF,
      }),
    );
    return manager;
  };

  it("montre les PDF dans l'arborescence sans en faire des notes", async () => {
    const result = await setup().scan('w');
    expect(result.tree.map((entry) => entry.path)).toEqual(['docs', 'index.mdx']);
    expect(result.tree[0]!.children!.map((entry) => entry.path)).toEqual(['docs/specs-client.pdf']);
    expect(result.notes.map((note) => note.path)).toEqual(['index.mdx']);
  });

  it('lit le contenu binaire', async () => {
    expect(await setup().readBinary('w', 'docs/specs-client.pdf')).toEqual(PDF);
  });

  it("garde l'extension d'un PDF renommé", async () => {
    expect(await setup().renameNote('w', 'docs/specs-client.pdf', 'docs/specs.pdf')).toBe(
      'docs/specs.pdf',
    );
  });
});
