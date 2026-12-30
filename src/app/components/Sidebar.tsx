import { useState } from 'react';

import { dirname, isImageFile, isPdfFile } from '../../core/filesystem/FileSystem';
import type { FileEntry } from '../../core/workspace/types';
import { useSearch } from '../hooks/useSearch';
import { useActiveTree, useActiveWorkspace } from '../hooks/useWorkspace';
import { useDocStore } from '../store/DocStore';

export function Sidebar() {
  const workspace = useActiveWorkspace();
  const tree = useActiveTree();
  const { query, hits } = useSearch();
  const issues = useDocStore((state) => (workspace ? state.issues[workspace.id] : undefined));

  const searching = query.trim().length >= 2;

  if (!workspace) {
    return (
      <aside className="sidebar">
        <div className="sidebar__empty">
          <p>Aucun workspace ouvert.</p>
          <p>Utilisez « + Nouveau workspace » pour choisir un dossier.</p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      {workspace.status === 'unavailable' && (
        <p className="sidebar__alert">
          Dossier inaccessible. {workspace.error} Le workspace est conservé : rebranchez le
          disque ou rouvrez le dossier.
        </p>
      )}

      <div className="sidebar__toolbar">
        <NewNoteRow workspaceId={workspace.id} />
        {/* `key` : l'état « en cours » appartient à un workspace, pas au bouton. */}
        <RefreshButton key={workspace.id} workspaceId={workspace.id} />
      </div>

      {issues?.truncated && (
        <p className="sidebar__alert sidebar__alert--soft">
          Index tronqué : ce workspace contient plus de fichiers que la limite d'indexation.
        </p>
      )}

      <div className="sidebar__scroll">
        {searching ? (
          <SearchResults hits={hits} />
        ) : (
          <FileTree entries={tree} workspaceId={workspace.id} />
        )}
      </div>
    </aside>
  );
}

function SearchResults({ hits }: { hits: ReturnType<typeof useSearch>['hits'] }) {
  const openNote = useDocStore((state) => state.openNote);
  const workspaces = useDocStore((state) => state.workspaces);

  if (hits.length === 0) {
    return <p className="sidebar__empty">Aucun résultat.</p>;
  }

  return (
    <ul className="results">
      {hits.map((hit) => (
        <li key={hit.note.id}>
          <button
            type="button"
            className="results__item"
            title={hit.note.path}
            onClick={() => void openNote(hit.note.workspaceId, hit.note.path)}
          >
            <span className="results__title">{hit.note.title}</span>
            <span className="results__path">
              {workspaces.find((w) => w.id === hit.note.workspaceId)?.name} · {hit.note.path}
            </span>
            <span className="results__excerpt">
              {highlight(hit.excerpt, hit.highlights)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Découpe l'extrait pour mettre les termes trouvés en évidence. */
function highlight(text: string, ranges: Array<{ start: number; end: number }>) {
  if (ranges.length === 0) return text;

  const parts: Array<string | { match: string }> = [];
  let cursor = 0;

  for (const range of ranges) {
    if (range.start > cursor) parts.push(text.slice(cursor, range.start));
    parts.push({ match: text.slice(range.start, range.end) });
    cursor = range.end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));

  return parts.map((part, index) =>
    typeof part === 'string' ? (
      <span key={index}>{part}</span>
    ) : (
      <mark key={index}>{part.match}</mark>
    ),
  );
}

function FileTree({ entries, workspaceId }: { entries: FileEntry[]; workspaceId: string }) {
  if (entries.length === 0) {
    return <p className="sidebar__empty">Aucun fichier .mdx, .md ou image dans ce dossier.</p>;
  }
  return (
    <ul className="tree">
      {entries.map((entry) => (
        <TreeNode key={entry.path} entry={entry} workspaceId={workspaceId} depth={0} />
      ))}
    </ul>
  );
}

function TreeNode({
  entry,
  workspaceId,
  depth,
}: {
  entry: FileEntry;
  workspaceId: string;
  depth: number;
}) {
  const [expanded, setExpanded] = useState(depth < 1);
  const open = useDocStore((state) => state.open);
  const viewedFile = useDocStore((state) => state.viewedFile);
  const openNote = useDocStore((state) => state.openNote);
  const viewFile = useDocStore((state) => state.viewFile);
  const homepage = useDocStore((state) => state.homepage);

  if (entry.isDirectory) {
    return (
      <li className="tree__folder">
        <button
          type="button"
          className="tree__row"
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          title={entry.name}
        >
          <span className={expanded ? 'chevron is-open' : 'chevron'} aria-hidden="true">
            ▶
          </span>
          <span className="tree__label">{entry.name}</span>
        </button>
        {expanded && entry.children && (
          <ul>
            {entry.children.map((child) => (
              <TreeNode
                key={child.path}
                entry={child}
                workspaceId={workspaceId}
                depth={depth + 1}
              />
            ))}
          </ul>
        )}
      </li>
    );
  }

  const image = isImageFile(entry.name);
  const pdf = isPdfFile(entry.name);
  // Une image ou un PDF affiché masque le document ouvert : c'est lui qu'on surligne.
  const shown = viewedFile ?? open;
  const isOpen = shown?.workspaceId === workspaceId && shown.path === entry.path;
  const isHome = homepage?.workspaceId === workspaceId && homepage.path === entry.path;

  return (
    <li
      className={
        image ? 'tree__file tree__file--image' : pdf ? 'tree__file tree__file--pdf' : 'tree__file'
      }
    >
      <div className={isOpen ? 'tree__row is-open' : 'tree__row'}>
        <button
          type="button"
          className="tree__name"
          style={{ paddingLeft: `${depth * 12 + 20}px` }}
          title={entry.name}
          onClick={() =>
            image || pdf ? viewFile(workspaceId, entry.path) : void openNote(workspaceId, entry.path)
          }
        >
          {image && (
            <svg
              className="tree__icon"
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
              aria-label="Image"
            >
              <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
              <circle cx="5.5" cy="6.5" r="1.3" />
              <path d="m2 12.5 4-4 3 3 2-2 3.5 3.5" />
            </svg>
          )}
          {pdf && (
            <svg
              className="tree__icon"
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
              aria-label="PDF"
            >
              <path d="M3.5 1.5h6l3.5 3.5v9.5h-9.5z" />
              <path d="M9.5 1.5V5H13" />
              <path d="M5.5 8.5h5M5.5 11h5" />
            </svg>
          )}
          {entry.name}
        </button>
        {isHome && (
          <span className="tree__home-mark" title="Page d'accueil" aria-label="Page d'accueil">
            ⌂
          </span>
        )}
        <FileActions
          workspaceId={workspaceId}
          path={entry.path}
          name={entry.name}
          canBeHome={!image && !pdf}
          isHome={isHome}
        />
      </div>
    </li>
  );
}

/**
 * Page d'accueil, renommage et suppression.
 *
 * La suppression demande une confirmation en deux temps, dans l'interface
 * plutôt que via une boîte système : c'est une action irréversible sur un
 * fichier réel de l'utilisateur.
 */
function FileActions({
  workspaceId,
  path,
  name,
  canBeHome,
  isHome,
}: {
  workspaceId: string;
  path: string;
  name: string;
  /** Une note seulement : une image ou un PDF ne peut pas servir de page d'accueil. */
  canBeHome: boolean;
  isHome: boolean;
}) {
  const renameNote = useDocStore((state) => state.renameNote);
  const deleteNote = useDocStore((state) => state.deleteNote);
  const setHomepage = useDocStore((state) => state.setHomepage);
  const clearHomepage = useDocStore((state) => state.clearHomepage);

  const [mode, setMode] = useState<'idle' | 'rename' | 'confirm-delete'>('idle');
  const [value, setValue] = useState(name);

  if (mode === 'rename') {
    const submit = () => {
      const folder = dirname(path);
      const target = folder ? `${folder}/${value.trim()}` : value.trim();
      if (value.trim() && target !== path) void renameNote(workspaceId, path, target);
      setMode('idle');
    };

    return (
      <input
        className="tree__rename"
        autoFocus
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={submit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') submit();
          if (event.key === 'Escape') {
            setValue(name);
            setMode('idle');
          }
        }}
      />
    );
  }

  if (mode === 'confirm-delete') {
    return (
      <span className="tree__confirm">
        <button
          type="button"
          className="tree__action tree__action--danger"
          onClick={() => {
            void deleteNote(workspaceId, path);
            setMode('idle');
          }}
        >
          Supprimer
        </button>
        <button type="button" className="tree__action" onClick={() => setMode('idle')}>
          Annuler
        </button>
      </span>
    );
  }

  return (
    <span className="tree__actions">
      {canBeHome && (
        <button
          type="button"
          className={isHome ? 'tree__action is-active' : 'tree__action'}
          title={isHome ? "Retirer la page d'accueil" : "Définir comme page d'accueil"}
          aria-pressed={isHome}
          onClick={() => (isHome ? clearHomepage() : setHomepage(workspaceId, path))}
        >
          ⌂
        </button>
      )}
      <button
        type="button"
        className="tree__action"
        title="Renommer"
        onClick={() => setMode('rename')}
      >
        ✎
      </button>
      <button
        type="button"
        className="tree__action"
        title="Supprimer"
        onClick={() => setMode('confirm-delete')}
      >
        🗑
      </button>
    </span>
  );
}

/** Relit tous les fichiers du workspace, si la surveillance du dossier a manqué un changement. */
function RefreshButton({ workspaceId }: { workspaceId: string }) {
  const reloadWorkspace = useDocStore((state) => state.reloadWorkspace);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await reloadWorkspace(workspaceId);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <button
      type="button"
      className={refreshing ? 'sidebar__refresh is-refreshing' : 'sidebar__refresh'}
      title="Actualiser les fichiers du workspace"
      aria-label="Actualiser les fichiers du workspace"
      aria-busy={refreshing}
      disabled={refreshing}
      onClick={() => void refresh()}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9L13.5 5.7" />
        <path d="M13.5 2.2v3.5H10" />
      </svg>
    </button>
  );
}

function NewNoteRow({ workspaceId }: { workspaceId: string }) {
  const createNote = useDocStore((state) => state.createNote);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');

  if (!editing) {
    return (
      <button type="button" className="sidebar__new" onClick={() => setEditing(true)}>
        + Nouvelle note
      </button>
    );
  }

  const submit = () => {
    const path = value.trim();
    if (path) void createNote(workspaceId, path);
    setValue('');
    setEditing(false);
  };

  return (
    <input
      className="sidebar__new-input"
      autoFocus
      value={value}
      placeholder="dossier/ma-note"
      onChange={(event) => setValue(event.target.value)}
      onBlur={submit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') submit();
        if (event.key === 'Escape') {
          setValue('');
          setEditing(false);
        }
      }}
    />
  );
}
