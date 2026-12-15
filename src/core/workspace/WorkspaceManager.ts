import {
  flattenFiles,
  isDocumentFile,
  isViewableFile,
  normalizeRelativePath,
  type FileSystem,
} from '../filesystem/FileSystem';
import { parseNote, serializeDocument } from '../parser/MDXParser';
import type { FileEntry, Note, Workspace } from './types';

/**
 * Plafond de notes indexées par workspace. Un monorepo peut contenir des
 * milliers de `.md` ; au-delà, l'indexation en mémoire pénalise le démarrage
 * pour un bénéfice nul. La troncature est signalée, jamais silencieuse.
 */
export const MAX_INDEXED_NOTES = 5000;

export interface ScanResult {
  tree: FileEntry[];
  notes: Note[];
  /** `true` si le plafond a été atteint et l'index est incomplet. */
  truncated: boolean;
  /** Fichiers illisibles, avec la raison. Le scan continue malgré eux. */
  failures: Array<{ path: string; reason: string }>;
}

/**
 * Registre des workspaces ouverts et de leur système de fichiers.
 *
 * Volontairement sans état React : le store Zustand s'appuie dessus, mais le
 * manager reste utilisable et testable seul, avec un `MemoryFileSystem`.
 */
export class WorkspaceManager {
  private filesystems = new Map<string, FileSystem>();

  attach(workspaceId: string, fileSystem: FileSystem): void {
    this.filesystems.set(workspaceId, fileSystem);
  }

  detach(workspaceId: string): void {
    this.filesystems.delete(workspaceId);
  }

  has(workspaceId: string): boolean {
    return this.filesystems.has(workspaceId);
  }

  fileSystem(workspaceId: string): FileSystem {
    const fileSystem = this.filesystems.get(workspaceId);
    if (!fileSystem) {
      throw new Error(`Aucun système de fichiers attaché au workspace ${workspaceId}`);
    }
    return fileSystem;
  }

  /** Parcourt le workspace et parse chaque document en `Note`. */
  async scan(workspaceId: string): Promise<ScanResult> {
    const fileSystem = this.fileSystem(workspaceId);
    const tree = await fileSystem.list();
    // L'arbre contient aussi les images et les PDF ; seuls les documents deviennent des notes.
    const files = flattenFiles(tree).filter((file) => isDocumentFile(file.name));

    const notes: Note[] = [];
    const failures: ScanResult['failures'] = [];
    const truncated = files.length > MAX_INDEXED_NOTES;

    for (const file of files.slice(0, MAX_INDEXED_NOTES)) {
      try {
        const raw = await fileSystem.read(file.path);
        const modifiedAt = await fileSystem.modifiedAt(file.path);
        notes.push(parseNote(workspaceId, file.path, raw, modifiedAt));
      } catch (error) {
        // Un fichier illisible (binaire mal nommé, permission) ne doit pas
        // faire échouer l'indexation de tout le workspace.
        failures.push({
          path: file.path,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return { tree, notes, truncated, failures };
  }

  async readRaw(workspaceId: string, path: string): Promise<string> {
    return this.fileSystem(workspaceId).read(path);
  }

  async readBinary(workspaceId: string, path: string): Promise<Uint8Array> {
    return this.fileSystem(workspaceId).readBinary(path);
  }

  async saveNote(workspaceId: string, path: string, raw: string): Promise<Note> {
    const fileSystem = this.fileSystem(workspaceId);
    await fileSystem.write(path, raw);
    const modifiedAt = await fileSystem.modifiedAt(path);
    return parseNote(workspaceId, path, raw, modifiedAt);
  }

  /**
   * Crée un document. Échoue si le fichier existe déjà : écraser une note
   * parce que deux titres se ressemblent serait une perte de données.
   */
  async createNote(workspaceId: string, path: string, title?: string): Promise<Note> {
    const fileSystem = this.fileSystem(workspaceId);
    const normalized = ensureExtension(normalizeRelativePath(path));

    if (await fileSystem.exists(normalized)) {
      throw new Error(`Le fichier ${normalized} existe déjà`);
    }

    const heading = title ?? normalized.slice(normalized.lastIndexOf('/') + 1).replace(/\.mdx?$/i, '');
    const raw = serializeDocument(
      { title: heading, created: new Date().toISOString().slice(0, 10) },
      `# ${heading}\n\n`,
    );

    return this.saveNote(workspaceId, normalized, raw);
  }

  async deleteNote(workspaceId: string, path: string): Promise<void> {
    await this.fileSystem(workspaceId).remove(path);
  }

  async renameNote(workspaceId: string, from: string, to: string): Promise<string> {
    const target = ensureExtension(normalizeRelativePath(to));
    const fileSystem = this.fileSystem(workspaceId);

    if (await fileSystem.exists(target)) {
      throw new Error(`Le fichier ${target} existe déjà`);
    }

    await fileSystem.rename(from, target);
    return target;
  }

  /** Vérifie qu'un workspace est toujours accessible (dossier déplacé, scope perdu). */
  async isAvailable(workspaceId: string): Promise<boolean> {
    try {
      await this.fileSystem(workspaceId).list();
      return true;
    } catch {
      return false;
    }
  }

  async watch(workspaceId: string, onChange: () => void): Promise<(() => void) | null> {
    const fileSystem = this.fileSystem(workspaceId);
    if (!fileSystem.watch) return null;
    return fileSystem.watch(onChange);
  }
}

/** Ajoute `.mdx` à un nom de note sans extension. Une image ou un PDF garde la sienne. */
function ensureExtension(path: string): string {
  return /\.mdx?$/i.test(path) || isViewableFile(path) ? path : `${path}.mdx`;
}

/**
 * Garantit l'unicité du nom d'un workspace.
 *
 * Le nom n'est pas décoratif : c'est le préfixe des liens cross-workspace
 * (`[[Wiki:page]]`). Deux workspaces homonymes rendraient ces liens ambigus.
 */
export function uniqueWorkspaceName(desired: string, existing: Workspace[]): string {
  const taken = new Set(existing.map((workspace) => workspace.name.toLowerCase()));
  const base = desired.trim() || 'Workspace';

  if (!taken.has(base.toLowerCase())) return base;

  let suffix = 2;
  while (taken.has(`${base} ${suffix}`.toLowerCase())) suffix += 1;
  return `${base} ${suffix}`;
}

/** Dérive un nom lisible depuis un chemin absolu. */
export function workspaceNameFromPath(path: string): string {
  const segments = path.replace(/\\/g, '/').replace(/\/+$/, '').split('/');
  return segments[segments.length - 1] || path;
}

export const MAX_WORKSPACE_NAME_LENGTH = 40;

export type WorkspaceNameValidation = { ok: true; name: string } | { ok: false; error: string };

/**
 * Valide le nouveau nom saisi pour un workspace (#63).
 *
 * Le nom remplace celui du dossier partout, y compris comme préfixe des liens
 * cross-workspace : les liens écrits avec l'ancien nom ne sont plus résolus.
 * Il ne peut donc ni contenir les caractères de la syntaxe des liens, ni
 * reprendre le nom d'un autre workspace. Un nom vide rend au workspace le nom
 * de son dossier.
 */
export function validateWorkspaceName(
  input: string,
  workspaceId: string,
  workspaces: Workspace[],
): WorkspaceNameValidation {
  const others = workspaces.filter((workspace) => workspace.id !== workspaceId);
  const desired = input.trim().replace(/\s+/g, ' ');

  if (!desired) {
    const self = workspaces.find((workspace) => workspace.id === workspaceId);
    const folder = self ? workspaceNameFromPath(self.location) : 'Workspace';
    return { ok: true, name: uniqueWorkspaceName(folder, others) };
  }

  if (desired.length > MAX_WORKSPACE_NAME_LENGTH) {
    return { ok: false, error: `${MAX_WORKSPACE_NAME_LENGTH} caractères maximum.` };
  }
  if (/[:[\]|#]/.test(desired)) {
    return { ok: false, error: 'Les caractères : [ ] | # sont réservés aux liens.' };
  }
  if (others.some((workspace) => workspace.name.toLowerCase() === desired.toLowerCase())) {
    return { ok: false, error: `« ${desired} » est déjà le nom d'un autre workspace.` };
  }

  return { ok: true, name: desired };
}
