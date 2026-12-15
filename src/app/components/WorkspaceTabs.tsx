import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { MAX_WORKSPACE_ALIAS_LENGTH, workspaceDisplayName } from '../../core/workspace/alias';
import type { Workspace } from '../../core/workspace/types';
import { useDocStore } from '../store/DocStore';

/**
 * Onglets des workspaces ouverts.
 *
 * Un workspace `unavailable` reste affiché, barré : son dossier peut être sur
 * un disque débranché. Le faire disparaître donnerait l'impression que le
 * travail a été perdu.
 */
export function WorkspaceTabs() {
  const workspaces = useDocStore((state) => state.workspaces);
  const activeId = useDocStore((state) => state.activeWorkspaceId);
  const add = useDocStore((state) => state.addLocalWorkspace);
  const [editingId, setEditingId] = useState<string | null>(null);

  return (
    <nav className="workspace-tabs" aria-label="Workspaces">
      {workspaces.map((workspace) => (
        <WorkspaceTab
          key={workspace.id}
          workspace={workspace}
          active={workspace.id === activeId}
          editing={workspace.id === editingId}
          onEdit={(editing) => setEditingId(editing ? workspace.id : null)}
        />
      ))}

      <button type="button" className="workspace-tabs__add" onClick={() => void add()}>
        + Nouveau workspace
      </button>
    </nav>
  );
}

interface WorkspaceTabProps {
  workspace: Workspace;
  active: boolean;
  editing: boolean;
  onEdit(editing: boolean): void;
}

function WorkspaceTab({ workspace, active, editing, onEdit }: WorkspaceTabProps) {
  const setActive = useDocStore((state) => state.setActiveWorkspace);
  const remove = useDocStore((state) => state.removeWorkspace);
  const displayName = workspaceDisplayName(workspace);
  const tooltip = workspace.error ?? workspace.location;

  return (
    <div
      className={[
        'workspace-tab',
        active ? 'is-active' : '',
        workspace.status === 'unavailable' ? 'is-unavailable' : '',
        editing ? 'is-editing' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {editing ? (
        <AliasInput workspace={workspace} onDone={() => onEdit(false)} />
      ) : (
        <>
          <button
            type="button"
            className="workspace-tab__label"
            onClick={() => setActive(workspace.id)}
            onDoubleClick={() => onEdit(true)}
            title={workspace.alias ? `${workspace.name} — ${tooltip}` : tooltip}
          >
            {displayName}
            {workspace.status === 'unavailable' && (
              <span className="workspace-tab__badge" aria-label="indisponible">
                !
              </span>
            )}
          </button>
          <button
            type="button"
            className="workspace-tab__rename"
            onClick={() => onEdit(true)}
            aria-label={`Renommer ${displayName}`}
            title="Renommer ce workspace (le dossier n'est pas renommé)"
          >
            ✎
          </button>
        </>
      )}
      <button
        type="button"
        className="workspace-tab__close"
        onClick={() => void remove(workspace.id)}
        aria-label={`Fermer ${displayName}`}
        title="Fermer ce workspace (les fichiers ne sont pas supprimés)"
      >
        ×
      </button>
    </div>
  );
}

/**
 * Saisie de l'alias, à la place du nom (#63). Entrée valide, Échap annule ;
 * un champ vidé rend au workspace le nom de son dossier.
 */
function AliasInput({ workspace, onDone }: { workspace: Workspace; onDone(): void }) {
  const setAlias = useDocStore((state) => state.setWorkspaceAlias);
  const setStatus = useDocStore((state) => state.setStatus);
  const [value, setValue] = useState(workspaceDisplayName(workspace));
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** Posé dès que la saisie est tranchée : le `blur` du démontage ne doit rien refaire. */
  const closed = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const close = () => {
    closed.current = true;
    onDone();
  };

  const commit = () => {
    const failure = setAlias(workspace.id, value);
    if (failure) setError(failure);
    else close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };

  return (
    <span className="workspace-tab__alias">
      <input
        ref={inputRef}
        className={['workspace-tab__input', error ? 'is-invalid' : ''].filter(Boolean).join(' ')}
        value={value}
        maxLength={MAX_WORKSPACE_ALIAS_LENGTH}
        size={Math.max(8, value.length + 1)}
        placeholder={workspace.name}
        aria-label={`Nouveau nom pour ${workspace.name}`}
        aria-invalid={error ? true : undefined}
        title={error ?? 'Entrée pour valider, Échap pour annuler. Vide : nom du dossier.'}
        onChange={(event) => {
          setValue(event.target.value);
          setError(null);
        }}
        onKeyDown={onKeyDown}
        // Quitter le champ valide la saisie ; si elle est refusée, on l'abandonne
        // en le signalant, plutôt que de garder un champ en erreur hors du focus.
        onBlur={() => {
          if (closed.current) return;
          const failure = setAlias(workspace.id, value);
          if (failure) setStatus({ text: `Alias refusé : ${failure}`, tone: 'error' });
          close();
        }}
      />
      {error && (
        <span className="workspace-tab__error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
