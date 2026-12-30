import { create } from 'zustand';

import type { FileSystem } from '../../core/filesystem/FileSystem';
import { isViewableFile, pathToSlug } from '../../core/filesystem/FileSystem';
import { MemoryFileSystem } from '../../core/filesystem/MemoryFileSystem';
import { buildGraph } from '../../core/graph/KnowledgeGraph';
import type { Graph } from '../../core/graph/types';
import { resolveWikiLink } from '../../core/parser/MDXParser';
import { reconcileWithDisk } from '../../core/workspace/externalChanges';
import {
  WorkspaceManager,
  uniqueWorkspaceName,
  validateWorkspaceName,
  workspaceNameFromPath,
} from '../../core/workspace/WorkspaceManager';
import type {
  FileEntry,
  Note,
  WikiLink,
  Workspace,
  WorkspaceDescriptor,
} from '../../core/workspace/types';
import { noteId } from '../../core/workspace/types';
import { DEMO_ALPHA_NOTES, DEMO_NOTES, loadDemoAlphaFiles } from '../demo';
import {
  loadRecovery,
  loadSession,
  saveRecovery,
  saveSession,
  type HomepageRef,
  type RecoveredDraft,
} from '../persistence';
import { isDesktop } from '../platform';
import { askToLeave } from '../unsavedChanges';
import { isAutoSaveEnabled } from '../autoSavePreference';

export type EditorView = 'wysiwyg' | 'source' | 'preview' | 'graph' | 'history';
export type Scope = 'workspace' | 'global';

export interface OpenDocument {
  workspaceId: string;
  path: string;
}

export interface StatusMessage {
  text: string;
  tone: 'info' | 'error';
}

interface ScanIssues {
  truncated: boolean;
  failures: Array<{ path: string; reason: string }>;
}

interface DocState {
  ready: boolean;
  desktop: boolean;

  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  trees: Record<string, FileEntry[]>;
  notesByWorkspace: Record<string, Note[]>;
  issues: Record<string, ScanIssues>;
  graph: Graph;

  open: OpenDocument | null;
  /** Contenu brut en cours d'édition. */
  draft: string;
  /** Contenu tel qu'il est sur le disque, pour détecter les modifications. */
  persisted: string;
  /**
   * Incrémenté quand le brouillon est remplacé de l'extérieur (rechargement
   * depuis le disque). Le WYSIWYG ne lit le brouillon qu'au montage : ce compteur
   * lui indique qu'il doit se reconstruire.
   */
  revision: number;
  /** Version du disque divergente d'un brouillon modifié, en attente d'arbitrage. */
  conflict: { disk: string } | null;
  /** Documents ouverts récemment, le plus récent en tête. */
  recents: OpenDocument[];
  /**
   * Image ou PDF affiché seul, à la place de la vue courante. Le document ouvert et
   * son brouillon restent intacts derrière : revenir à une vue les retrouve.
   */
  viewedFile: OpenDocument | null;

  view: EditorView;
  graphScope: Scope;
  searchScope: Scope;
  searchQuery: string;
  status: StatusMessage | null;
  /** Brouillon retrouvé après une fermeture inattendue, en attente de décision. */
  recovery: RecoveredDraft | null;
  /** Note ouverte au lancement et par le bouton d'accueil (#73), `null` si aucune. */
  homepage: HomepageRef | null;

  initialize(): Promise<void>;
  addLocalWorkspace(): Promise<void>;
  removeWorkspace(workspaceId: string): Promise<void>;
  setActiveWorkspace(workspaceId: string): void;
  /**
   * Renomme le workspace (#63) — vide pour revenir au nom du dossier.
   * Renvoie le message d'erreur si le nom est refusé, `null` sinon.
   */
  renameWorkspace(workspaceId: string, name: string): string | null;
  refreshWorkspace(workspaceId: string): Promise<void>;
  /**
   * Actualisation demandée par l'utilisateur (#77) : relit tout le workspace,
   * puis le document ouvert s'il en fait partie, et le confirme par un message.
   */
  reloadWorkspace(workspaceId: string): Promise<void>;

  openNote(workspaceId: string, path: string): Promise<void>;
  followLink(link: WikiLink, fromWorkspaceId: string): Promise<void>;
  viewFile(workspaceId: string, path: string): void;
  closeViewedFile(): void;
  restoreRecovery(): Promise<void>;
  /** Lie la page d'accueil à une note d'un workspace. */
  setHomepage(workspaceId: string, path: string): void;
  clearHomepage(): void;
  /**
   * Affiche la page d'accueil : la note liée, ou l'écran vide si aucune ne
   * l'est. Le brouillon en cours est protégé comme pour toute ouverture.
   */
  openHomepage(): Promise<void>;
  dismissRecovery(): void;
  setDraft(draft: string): void;
  /** `quiet` : pas de message « enregistré » (sauvegarde automatique). Les erreurs s'affichent toujours. */
  save(options?: { quiet?: boolean }): Promise<void>;
  /** Compare le document ouvert au disque et recharge ou signale un conflit. */
  checkExternalChanges(): Promise<void>;
  resolveConflict(choice: 'disk' | 'mine'): void;
  createNote(workspaceId: string, path: string): Promise<void>;
  deleteNote(workspaceId: string, path: string): Promise<void>;
  renameNote(workspaceId: string, from: string, to: string): Promise<void>;

  setView(view: EditorView): void;
  setGraphScope(scope: Scope): void;
  setSearchScope(scope: Scope): void;
  setSearchQuery(query: string): void;
  setStatus(status: StatusMessage | null): void;
}

const manager = new WorkspaceManager();
/** Arrêt des surveillances de fichiers, par workspace. */
const watchers = new Map<string, () => void>();
/** Scan en cours par workspace, et workspaces à rescanner une fois celui-ci terminé. */
const refreshRuns = new Map<string, Promise<void>>();
const refreshPending = new Set<string>();

export const useDocStore = create<DocState>()((set, get) => ({
  ready: false,
  desktop: isDesktop(),

  workspaces: [],
  activeWorkspaceId: null,
  trees: {},
  notesByWorkspace: {},
  issues: {},
  graph: { nodes: [], edges: [] },

  open: null,
  draft: '',
  persisted: '',
  revision: 0,
  conflict: null,
  recents: [],
  viewedFile: null,

  view: 'wysiwyg',
  graphScope: 'workspace',
  searchScope: 'workspace',
  searchQuery: '',
  status: null,
  recovery: null,
  homepage: null,

  async initialize() {
    if (!isDesktop()) {
      await loadDemoWorkspaces(set, get);
      set({ ready: true });
      return;
    }

    const session = await loadSession();
    const workspaces: Workspace[] = [];

    for (const descriptor of session.workspaces) {
      // Le chemin est mémorisé, l'autorisation d'accès ne l'est peut-être plus.
      // On revalide chaque workspace plutôt que de le supposer disponible.
      const workspace = await attachLocalWorkspace(descriptor);
      workspaces.push(workspace);
    }

    set({
      workspaces,
      activeWorkspaceId:
        session.activeWorkspaceId && workspaces.some((w) => w.id === session.activeWorkspaceId)
          ? session.activeWorkspaceId
          : (workspaces[0]?.id ?? null),
      homepage: session.homepage ?? null,
      ready: true,
    });

    await openHomepageAtLaunch(set, get);

    // Ne proposer la restauration que si le workspace existe encore.
    const recovery = await loadRecovery();
    if (recovery && workspaces.some((w) => w.id === recovery.workspaceId)) set({ recovery });
    else if (recovery) await saveRecovery(null);

    for (const workspace of workspaces) {
      if (workspace.status === 'ready') await get().refreshWorkspace(workspace.id);
    }
  },

  async addLocalWorkspace() {
    if (!isDesktop()) {
      set({
        status: {
          text: "Ouvrir un dossier nécessite l'application desktop (npm run tauri dev).",
          tone: 'error',
        },
      });
      return;
    }

    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      directory: true,
      // Sans `recursive`, seul le premier niveau du dossier est autorisé :
      // les notes des sous-dossiers ne se lisent ni ne s'écrivent (#42).
      recursive: true,
      multiple: false,
      title: 'Choisir un dossier de documentation',
    });

    if (typeof selected !== 'string') return;

    const existing = get().workspaces;
    if (existing.some((workspace) => workspace.location === selected)) {
      set({ status: { text: 'Ce dossier est déjà ouvert.', tone: 'info' } });
      return;
    }

    const descriptor: WorkspaceDescriptor = {
      id: crypto.randomUUID(),
      name: uniqueWorkspaceName(workspaceNameFromPath(selected), existing),
      type: 'local',
      location: selected,
    };

    const workspace = await attachLocalWorkspace(descriptor);
    set({
      workspaces: [...existing, workspace],
      activeWorkspaceId: workspace.id,
    });

    await persist(get);
    if (workspace.status === 'ready') await get().refreshWorkspace(workspace.id);
  },

  async removeWorkspace(workspaceId) {
    refreshPending.delete(workspaceId);
    watchers.get(workspaceId)?.();
    watchers.delete(workspaceId);
    manager.detach(workspaceId);

    if (get().viewedFile?.workspaceId === workspaceId) set({ viewedFile: null });

    const workspaces = get().workspaces.filter((workspace) => workspace.id !== workspaceId);
    const { [workspaceId]: _tree, ...trees } = get().trees;
    const { [workspaceId]: _notes, ...notesByWorkspace } = get().notesByWorkspace;
    const { [workspaceId]: _issues, ...issues } = get().issues;

    const open = get().open?.workspaceId === workspaceId ? null : get().open;
    const homepage = get().homepage?.workspaceId === workspaceId ? null : get().homepage;

    set({
      homepage,
      workspaces,
      trees,
      notesByWorkspace,
      issues,
      open,
      ...(open ? {} : { draft: '', persisted: '', conflict: null }),
      activeWorkspaceId:
        get().activeWorkspaceId === workspaceId ? (workspaces[0]?.id ?? null) : get().activeWorkspaceId,
    });

    reindex(set, get);
    await persist(get);
  },

  setActiveWorkspace(workspaceId) {
    set({ activeWorkspaceId: workspaceId });
    void persist(get);
  },

  renameWorkspace(workspaceId, input) {
    const result = validateWorkspaceName(input, workspaceId, get().workspaces);
    if (!result.ok) return result.error;

    set((state) => ({
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === workspaceId ? { ...workspace, name: result.name } : workspace,
      ),
    }));
    // Le nom est le préfixe des liens cross-workspace : les liens écrits avec
    // l'ancien nom ne sont plus résolus, ceux avec le nouveau le deviennent.
    reindex(set, get);
    void persist(get);
    return null;
  },

  refreshWorkspace(workspaceId) {
    // Un seul scan à la fois par workspace. Le watcher peut émettre en rafale
    // (git, build, IDE) : lancer un scan complet par évènement empilerait des
    // parcours concurrents du disque. Les demandes arrivées pendant un scan se
    // fondent en un unique nouveau passage.
    const running = refreshRuns.get(workspaceId);
    if (running) {
      refreshPending.add(workspaceId);
      return running;
    }

    const run = (async () => {
      try {
        do {
          refreshPending.delete(workspaceId);
          await scanWorkspace(set, get, workspaceId);
        } while (refreshPending.has(workspaceId));
      } finally {
        refreshRuns.delete(workspaceId);
      }
    })();
    refreshRuns.set(workspaceId, run);
    return run;
  },

  async reloadWorkspace(workspaceId) {
    await get().refreshWorkspace(workspaceId);

    // Dossier inaccessible (déjà signalé dans la barre latérale) ou workspace
    // retiré pendant le scan : rien n'a été actualisé.
    const workspace = get().workspaces.find((candidate) => candidate.id === workspaceId);
    if (workspace?.status !== 'ready') return;

    set({ status: { text: `Fichiers de « ${workspace.name} » actualisés`, tone: 'info' } });
    // En dernier : si le document ouvert est rechargé, c'est ce message qui compte.
    if (get().open?.workspaceId === workspaceId) await get().checkExternalChanges();
  },

  async openNote(workspaceId, path) {
    const { open } = get();
    if (open?.workspaceId === workspaceId && open.path === path) {
      // Déjà ouvert : relire le disque écraserait le brouillon en cours. Les
      // modifications faites ailleurs passent par `checkExternalChanges`.
      set({ viewedFile: null, activeWorkspaceId: workspaceId });
      return;
    }

    if (!(await confirmLeave(get))) return;
    await loadNote(set, workspaceId, path);
  },

  /**
   * Suit un wiki-link. Si la cible n'existe pas, on ne crée rien
   * automatiquement : on le signale. Créer des fichiers sur simple clic
   * remplirait vite le dépôt de pages vides accidentelles.
   */
  async followLink(link, fromWorkspaceId) {
    const state = get();
    const allNotes = Object.values(state.notesByWorkspace).flat();
    const existing = new Set(allNotes.map((note) => note.id));

    const resolved = resolveWikiLink(link, fromWorkspaceId, state.workspaces, (workspaceId, slug) =>
      existing.has(noteId(workspaceId, slug)),
    );

    if (!resolved.targetId) {
      set({
        status: {
          text: `« ${resolved.targetSlug} » n'existe pas encore dans ce workspace.`,
          tone: 'info',
        },
      });
      return;
    }

    const target = allNotes.find((note) => note.id === resolved.targetId);
    if (target) await get().openNote(target.workspaceId, target.path);
  },

  viewFile(workspaceId, path) {
    set({ viewedFile: { workspaceId, path }, activeWorkspaceId: workspaceId, status: null });
  },

  closeViewedFile() {
    set({ viewedFile: null });
  },

  async restoreRecovery() {
    const { recovery } = get();
    if (!recovery) return;

    await get().openNote(recovery.workspaceId, recovery.path);
    // `persisted` reste le contenu du disque : le document apparaît modifié
    // et rien n'est écrit tant que l'utilisateur n'enregistre pas.
    const { open } = get();
    if (open?.workspaceId === recovery.workspaceId && open.path === recovery.path) {
      set({ draft: recovery.draft, recovery: null });
    }
  },

  setHomepage(workspaceId, path) {
    set({
      homepage: { workspaceId, path },
      status: { text: `${path} est maintenant la page d'accueil`, tone: 'info' },
    });
    void persist(get);
  },

  clearHomepage() {
    set({ homepage: null, status: { text: "Page d'accueil retirée", tone: 'info' } });
    void persist(get);
  },

  async openHomepage() {
    const { homepage } = get();
    // L'accueil se lit dans l'éditeur : depuis le graphe ou l'historique, on y revient.
    const view = homeView(get().view);

    if (!homepage) {
      if (!(await confirmLeave(get))) return;
      set({ open: null, draft: '', persisted: '', conflict: null, viewedFile: null, view });
      return;
    }

    const workspace = get().workspaces.find((candidate) => candidate.id === homepage.workspaceId);
    if (workspace?.status !== 'ready') {
      set({
        status: {
          text: `Page d'accueil indisponible : le workspace ${workspace?.name ?? 'lié'} n'est pas accessible.`,
          tone: 'error',
        },
      });
      return;
    }

    await get().openNote(homepage.workspaceId, homepage.path);
    const { open } = get();
    if (open?.workspaceId === homepage.workspaceId && open.path === homepage.path) {
      set({ view, viewedFile: null });
    }
  },

  dismissRecovery() {
    set({ recovery: null });
    void saveRecovery(null);
  },

  setDraft(draft) {
    set({ draft });
  },

  async save(options = {}) {
    const { open, revision } = get();
    if (!open) return;

    // Dernier rempart : si le fichier a été modifié ailleurs depuis son
    // ouverture, l'écraser ferait disparaître ces modifications sans que
    // personne ne l'ait décidé.
    await get().checkExternalChanges();
    // Conflit à arbitrer, autre document, ou brouillon rechargé depuis le
    // disque : dans tous les cas, il n'y a rien à écrire.
    if (get().conflict || get().open !== open || get().revision !== revision) return;

    const { draft } = get();

    try {
      const note = await manager.saveNote(open.workspaceId, open.path, draft);

      set((state) => {
        const notes = state.notesByWorkspace[open.workspaceId] ?? [];
        const index = notes.findIndex((candidate) => candidate.path === open.path);
        const updated =
          index === -1
            ? [...notes, note]
            : notes.map((candidate, position) => (position === index ? note : candidate));

        return {
          persisted: draft,
          notesByWorkspace: { ...state.notesByWorkspace, [open.workspaceId]: updated },
          ...(options.quiet
            ? {}
            : { status: { text: `${open.path} enregistré`, tone: 'info' as const } }),
        };
      });

      reindex(set, get);
    } catch (error) {
      set({ status: { text: `Enregistrement impossible : ${describeError(error)}`, tone: 'error' } });
    }
  },

  async checkExternalChanges() {
    const { open } = get();
    if (!open) return;

    let disk: string;
    try {
      disk = await manager.readRaw(open.workspaceId, open.path);
    } catch {
      // Fichier supprimé ou renommé ailleurs : le brouillon reste ouvert, et
      // l'enregistrer le recréera. Le rescan du workspace mettra l'arbre à jour.
      return;
    }

    // Le document a pu changer pendant la lecture.
    const state = get();
    if (state.open !== open) return;

    const change = reconcileWithDisk({ draft: state.draft, persisted: state.persisted, disk });

    switch (change.kind) {
      case 'none':
        if (state.conflict) set({ conflict: null });
        return;
      case 'adopt':
        set({ persisted: change.disk, conflict: null });
        return;
      case 'reload':
        set((current) => ({
          draft: change.disk,
          persisted: change.disk,
          revision: current.revision + 1,
          conflict: null,
          status: { text: `${open.path} rechargé depuis le disque`, tone: 'info' as const },
        }));
        return;
      case 'conflict':
        if (state.conflict?.disk !== change.disk) set({ conflict: { disk: change.disk } });
        return;
    }
  },

  resolveConflict(choice) {
    const { conflict } = get();
    if (!conflict) return;

    if (choice === 'disk') {
      set((state) => ({
        draft: conflict.disk,
        persisted: conflict.disk,
        revision: state.revision + 1,
        conflict: null,
      }));
    } else {
      // On garde le brouillon, mais en sachant ce qu'il y a sur le disque : le
      // prochain enregistrement l'écrasera, cette fois délibérément.
      set({ persisted: conflict.disk, conflict: null });
    }
  },

  async createNote(workspaceId, path) {
    // Demander avant de créer : annuler ne doit pas laisser de note vide derrière.
    if (!(await confirmLeave(get))) return;

    try {
      const note = await manager.createNote(workspaceId, path);
      await get().refreshWorkspace(workspaceId);
      await loadNote(set, workspaceId, note.path);
      set({ view: 'wysiwyg' });
    } catch (error) {
      set({ status: { text: describeError(error), tone: 'error' } });
    }
  },

  async deleteNote(workspaceId, path) {
    try {
      await manager.deleteNote(workspaceId, path);
      const { open, viewedFile } = get();
      if (open?.workspaceId === workspaceId && open.path === path) {
        set({ open: null, draft: '', persisted: '', conflict: null });
      }
      if (viewedFile?.workspaceId === workspaceId && viewedFile.path === path) {
        set({ viewedFile: null });
      }
      if (isHomepage(get().homepage, workspaceId, path)) {
        set({ homepage: null });
        void persist(get);
      }
      await get().refreshWorkspace(workspaceId);
      set({ status: { text: `${path} supprimé`, tone: 'info' } });
    } catch (error) {
      set({ status: { text: `Suppression impossible : ${describeError(error)}`, tone: 'error' } });
    }
  },

  async renameNote(workspaceId, from, to) {
    try {
      const target = await manager.renameNote(workspaceId, from, to);
      await get().refreshWorkspace(workspaceId);

      const { open, viewedFile } = get();
      if (open?.workspaceId === workspaceId && open.path === from) {
        // Le contenu n'a pas bougé, seul le chemin change : on garde le
        // brouillon tel quel plutôt que de le relire depuis le disque.
        const renamed: OpenDocument = { workspaceId, path: target };
        set((state) => ({
          open: renamed,
          recents: state.recents.map((entry) =>
            entry.workspaceId === workspaceId && entry.path === from ? renamed : entry,
          ),
        }));
      }
      if (viewedFile?.workspaceId === workspaceId && viewedFile.path === from) {
        set({ viewedFile: { workspaceId, path: target } });
      }
      // La page d'accueil suit son fichier, sinon elle pointerait dans le vide.
      if (isHomepage(get().homepage, workspaceId, from)) {
        set({ homepage: { workspaceId, path: target } });
        void persist(get);
      }

      // Les liens vers l'ancien nom ne sont pas réécrits : les wiki-links
      // apparaîtront comme cassés dans le graphe, ce qui les rend repérables.
      set({
        status: {
          text: isViewableFile(from)
            ? `Renommé en ${target}. Les notes qui pointent vers « ${from} » ne le trouveront plus.`
            : `Renommé en ${target}. Les liens vers « ${pathToSlug(from)} » sont maintenant cassés.`,
          tone: 'info',
        },
      });
    } catch (error) {
      set({ status: { text: `Renommage impossible : ${describeError(error)}`, tone: 'error' } });
    }
  },

  setView(view) {
    set({ view, viewedFile: null });
  },
  setGraphScope(graphScope) {
    set({ graphScope });
  },
  setSearchScope(searchScope) {
    set({ searchScope });
  },
  setSearchQuery(searchQuery) {
    set({ searchQuery });
  },
  setStatus(status) {
    set({ status });
  },
}));

// ---------------------------------------------------------------------------
// Helpers internes
// ---------------------------------------------------------------------------

type SetState = (partial: Partial<DocState> | ((state: DocState) => Partial<DocState>)) => void;
type GetState = () => DocState;

/**
 * Laisse quitter le document ouvert, après accord si son brouillon est modifié.
 * `false` : l'utilisateur annule, ou l'enregistrement n'a pas abouti (erreur,
 * conflit à arbitrer) — le brouillon reste alors ouvert.
 */
async function confirmLeave(get: GetState): Promise<boolean> {
  const { open, draft, persisted } = get();
  if (!open || draft === persisted) return true;

  // Sauvegarde automatique activée : on enregistre sans demander, comme VS Code.
  // Si l'écriture échoue (erreur, conflit), on retombe sur la question.
  if (isAutoSaveEnabled()) {
    await get().save({ quiet: true });
    const after = get();
    if (after.open !== open) return false;
    if (after.draft === after.persisted) return true;
  }

  const choice = await askToLeave(open.path);
  if (choice === 'cancel') return false;
  if (choice === 'discard') return true;

  await get().save();
  const after = get();
  return after.open === open && after.draft === after.persisted;
}

function isHomepage(homepage: HomepageRef | null, workspaceId: string, path: string): boolean {
  return homepage?.workspaceId === workspaceId && homepage.path === path;
}

/** Vue dans laquelle afficher la page d'accueil : l'une des vues du document. */
function homeView(view: EditorView): EditorView {
  return view === 'graph' || view === 'history' ? 'wysiwyg' : view;
}

/**
 * Ouvre la page d'accueil au démarrage. Un lien devenu invalide (workspace
 * indisponible, fichier déplacé hors de l'application) n'est pas supprimé : le
 * disque peut revenir. On le signale sans bloquer, et l'écran reste vide.
 */
async function openHomepageAtLaunch(set: SetState, get: GetState): Promise<void> {
  const { homepage, workspaces } = get();
  if (!homepage) return;

  const workspace = workspaces.find((candidate) => candidate.id === homepage.workspaceId);
  if (workspace?.status !== 'ready') {
    set({
      status: {
        text: `Page d'accueil indisponible : le workspace ${workspace?.name ?? 'lié'} n'est pas accessible.`,
        tone: 'info',
      },
    });
    return;
  }

  await loadNote(set, homepage.workspaceId, homepage.path, (reason) => ({
    text: `Page d'accueil introuvable (${homepage.path}) : ${reason}`,
    tone: 'info',
  }));
}

/** Charge une note depuis le disque, sans se soucier du brouillon en cours. */
async function loadNote(
  set: SetState,
  workspaceId: string,
  path: string,
  failure: (reason: string) => StatusMessage = (reason) => ({
    text: `Ouverture impossible : ${reason}`,
    tone: 'error',
  }),
): Promise<void> {
  try {
    const raw = await manager.readRaw(workspaceId, path);
    const entry: OpenDocument = { workspaceId, path };

    set((state) => ({
      open: entry,
      viewedFile: null,
      draft: raw,
      persisted: raw,
      conflict: null,
      activeWorkspaceId: workspaceId,
      status: null,
      recents: [
        entry,
        ...state.recents.filter(
          (candidate) => candidate.workspaceId !== workspaceId || candidate.path !== path,
        ),
      ].slice(0, 12),
    }));
  } catch (error) {
    set({ status: failure(describeError(error)) });
  }
}

/**
 * Attache un système de fichiers à un workspace et vérifie qu'il répond.
 *
 * Un workspace injoignable n'est jamais supprimé de la liste : il est marqué
 * `unavailable`. Le dossier peut être sur un disque externe débranché — le
 * retirer silencieusement ferait disparaître le travail de l'utilisateur.
 */
/** Scan complet d'un workspace ; voir `refreshWorkspace` pour la sérialisation. */
async function scanWorkspace(set: SetState, get: GetState, workspaceId: string): Promise<void> {
    if (!manager.has(workspaceId)) return;

    try {
      const result = await manager.scan(workspaceId);

      set((state) => ({
        trees: { ...state.trees, [workspaceId]: result.tree },
        notesByWorkspace: { ...state.notesByWorkspace, [workspaceId]: result.notes },
        issues: {
          ...state.issues,
          [workspaceId]: { truncated: result.truncated, failures: result.failures },
        },
        workspaces: state.workspaces.map((workspace) =>
          workspace.id === workspaceId ? { ...workspace, status: 'ready' as const } : workspace,
        ),
      }));

      reindex(set, get);
      await startWatching(workspaceId, get);
    } catch (error) {
      markUnavailable(set, workspaceId, describeError(error));
    }
  }

async function attachLocalWorkspace(descriptor: WorkspaceDescriptor): Promise<Workspace> {
  try {
    const { TauriFileSystem } = await import('../../core/filesystem/TauriFileSystem');
    const fileSystem: FileSystem = new TauriFileSystem(descriptor.location);
    manager.attach(descriptor.id, fileSystem);

    if (!(await manager.isAvailable(descriptor.id))) {
      return {
        ...descriptor,
        status: 'unavailable',
        error: "Dossier inaccessible (déplacé, débranché, ou autorisation perdue).",
      };
    }

    const gitRoot = await detectGitRoot(descriptor.location);
    return { ...descriptor, status: 'ready', ...(gitRoot ? { gitRoot } : {}) };
  } catch (error) {
    return { ...descriptor, status: 'unavailable', error: describeError(error) };
  }
}

async function detectGitRoot(path: string): Promise<string | null> {
  try {
    const { findGitRoot } = await import('../../core/git/LocalGitLog');
    return await findGitRoot(path);
  } catch {
    // `git` absent du PATH : l'onglet Historique sera simplement masqué.
    return null;
  }
}

async function loadDemoWorkspaces(set: SetState, get: GetState): Promise<void> {
  const notes: Workspace = {
    id: 'demo-notes',
    name: 'Notes',
    type: 'local',
    location: 'memory://notes',
    status: 'ready',
  };
  const alpha: Workspace = {
    id: 'demo-alpha',
    name: 'Projet Alpha',
    type: 'local',
    location: 'memory://alpha',
    status: 'ready',
  };

  manager.attach(notes.id, new MemoryFileSystem(notes.location, DEMO_NOTES));
  const alphaFiles = await loadDemoAlphaFiles().catch(() => ({}));
  manager.attach(
    alpha.id,
    new MemoryFileSystem(alpha.location, { ...DEMO_ALPHA_NOTES, ...alphaFiles }),
  );

  set({
    workspaces: [notes, alpha],
    activeWorkspaceId: notes.id,
    homepage: { workspaceId: notes.id, path: 'index.mdx' },
    status: {
      text: 'Mode démonstration (navigateur) : les workspaces sont en mémoire, rien n’est écrit sur le disque.',
      tone: 'info',
    },
  });

  await get().refreshWorkspace(notes.id);
  await get().refreshWorkspace(alpha.id);
  await get().openHomepage();
}

function markUnavailable(set: SetState, workspaceId: string, error: string): void {
  set((state) => ({
    workspaces: state.workspaces.map((workspace) =>
      workspace.id === workspaceId
        ? { ...workspace, status: 'unavailable' as const, error }
        : workspace,
    ),
  }));
}

/** Recalcule le graphe global. Appelé après tout changement de l'index. */
function reindex(set: SetState, get: GetState): void {
  const state = get();
  const notes = Object.values(state.notesByWorkspace).flat();
  set({ graph: buildGraph(notes, state.workspaces) });
}

/**
 * Surveille le dossier pour se resynchroniser quand la doc est modifiée
 * ailleurs (IDE, `git checkout`…).
 *
 * Le rescan n'écrase jamais un brouillon modifié : le document ouvert n'est
 * rechargé que s'il est intact, sinon un conflit est signalé (voir
 * `checkExternalChanges`). Écraser l'éditeur pendant la frappe serait une
 * perte de travail.
 */
async function startWatching(workspaceId: string, get: GetState): Promise<void> {
  if (watchers.has(workspaceId)) return;

  try {
    const stop = await manager.watch(workspaceId, () => {
      void get().refreshWorkspace(workspaceId);
      if (get().open?.workspaceId === workspaceId) void get().checkExternalChanges();
    });
    if (stop) watchers.set(workspaceId, stop);
  } catch {
    // La surveillance est un confort : son échec ne doit rien casser.
  }
}

async function persist(get: GetState): Promise<void> {
  const state = get();
  if (!state.desktop) return;

  await saveSession({
    workspaces: state.workspaces.map(({ id, name, type, location, color }) => ({
      id,
      name,
      type,
      location,
      ...(color ? { color } : {}),
    })),
    activeWorkspaceId: state.activeWorkspaceId,
    homepage: state.homepage,
  });
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export { manager as workspaceManager };
