import { useMemo } from 'react';

import { useDocStore } from '../store/DocStore';
import { useAllNotes } from './useWorkspace';

/**
 * Cibles de wiki-link proposables depuis la note ouverte : `slug` dans son
 * workspace, `Nom:slug` dans les autres (mêmes règles que l'éditeur source).
 */
export function useLinkTargets(): string[] {
  const open = useDocStore((state) => state.open);
  const workspaces = useDocStore((state) => state.workspaces);
  const notes = useAllNotes();

  return useMemo(() => {
    if (!open) return [];
    const own: string[] = [];
    const others: string[] = [];
    for (const note of notes) {
      if (note.workspaceId === open.workspaceId) {
        // La note ouverte ne se propose pas à elle-même.
        if (note.path !== open.path) own.push(note.slug);
        continue;
      }
      const workspace = workspaces.find((candidate) => candidate.id === note.workspaceId);
      others.push(workspace ? `${workspace.name}:${note.slug}` : note.slug);
    }
    return [...own, ...others];
  }, [notes, workspaces, open]);
}
