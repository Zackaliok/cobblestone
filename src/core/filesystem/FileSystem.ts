import type { FileEntry } from '../workspace/types';

/**
 * Abstraction sur le stockage d'un workspace.
 *
 * Contrat commun à toutes les implémentations :
 *  - tous les chemins passés en argument sont **relatifs à la racine du workspace**
 *    et utilisent `/` comme séparateur, y compris sur Windows ;
 *  - aucun chemin ne doit sortir de la racine (`..` est rejeté) ;
 *  - les erreurs remontent sous forme de `FileSystemError`.
 */
export interface FileSystem {
  /** Racine du workspace : chemin absolu (local) ou URL de base (serveur). */
  readonly root: string;

  /** Arborescence complète, dossiers d'abord, triée par nom. */
  list(): Promise<FileEntry[]>;

  read(path: string): Promise<string>;

  /** Contenu brut d'un fichier binaire (image). */
  readBinary(path: string): Promise<Uint8Array>;

  /** Crée les dossiers parents manquants si nécessaire. */
  write(path: string, content: string): Promise<void>;

  remove(path: string): Promise<void>;

  rename(from: string, to: string): Promise<void>;

  exists(path: string): Promise<boolean>;

  mkdir(path: string): Promise<void>;

  /** Date de dernière modification en millisecondes, `undefined` si indisponible. */
  modifiedAt(path: string): Promise<number | undefined>;

  /**
   * Surveille la racine et notifie sur changement. Renvoie une fonction d'arrêt.
   * Optionnel : toutes les implémentations n'en sont pas capables.
   */
  watch?(onChange: () => void): Promise<() => void>;
}

export class FileSystemError extends Error {
  constructor(
    message: string,
    readonly path: string,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'FileSystemError';
  }
}

/** Dossiers ignorés au parcours : bruit inutile et coûteux dans un monorepo. */
export const IGNORED_DIRECTORIES = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  'target',
  'coverage',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.venv',
  '__pycache__',
  'vendor',
]);

export const MDX_EXTENSIONS = ['.mdx', '.md'];

export function isDocumentFile(name: string): boolean {
  const lower = name.toLowerCase();
  return MDX_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Images affichées par Cobblestone : dans l'arborescence, le WYSIWYG et l'aperçu. */
export const IMAGE_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

export function imageMimeType(name: string): string | undefined {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot === -1 ? undefined : IMAGE_MIME_TYPES[lower.slice(dot)];
}

export function isImageFile(name: string): boolean {
  return imageMimeType(name) !== undefined;
}

/** Documents PDF (specs clients…), affichés en lecture seule. */
export function isPdfFile(name: string): boolean {
  return name.toLowerCase().endsWith('.pdf');
}

/**
 * Fichiers affichés par une visionneuse plutôt qu'ouverts comme notes :
 * images et PDF. Ils ne sont jamais modifiés par Cobblestone.
 */
export function isViewableFile(name: string): boolean {
  return isImageFile(name) || isPdfFile(name);
}

/** Fichiers remontés dans l'arborescence d'un workspace : documents, images et PDF. */
export function isWorkspaceFile(name: string): boolean {
  return isDocumentFile(name) || isViewableFile(name);
}

/**
 * Résout la source d'une image Markdown en chemin relatif à la racine du
 * workspace.
 *
 * - `img/a.png`, `./img/a.png`, `../img/a.png` : relatifs au dossier de la note ;
 * - `/img/a.png` : relatif à la racine du workspace ;
 * - `https://…`, `data:…`, ou un chemin qui sort du workspace : `null`, l'image
 *   n'est pas un fichier du workspace.
 */
export function resolveImagePath(notePath: string, src: string): string | null {
  const trimmed = src.trim();
  if (!trimmed || /^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//')) return null;

  let decoded = trimmed;
  try {
    decoded = decodeURI(trimmed);
  } catch {
    // `%` isolé : on garde la source telle quelle.
  }

  const target = decoded.startsWith('/') ? decoded : joinPath(dirname(notePath), decoded);
  try {
    return normalizeRelativePath(target) || null;
  } catch {
    return null;
  }
}

/**
 * Normalise un chemin relatif et refuse toute évasion hors de la racine.
 *
 * C'est la seule barrière entre un chemin venant de l'UI (ou d'un wiki-link
 * malformé) et un appel filesystem réel : elle doit rester stricte.
 */
export function normalizeRelativePath(path: string): string {
  const cleaned = path.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments: string[] = [];

  for (const segment of cleaned.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (segments.length === 0) {
        throw new FileSystemError('Le chemin sort de la racine du workspace', path);
      }
      segments.pop();
      continue;
    }
    segments.push(segment);
  }

  return segments.join('/');
}

/** Concatène des segments en chemin POSIX, en écartant les segments vides. */
export function joinPath(...segments: string[]): string {
  return segments
    .filter((segment) => segment.length > 0)
    .join('/')
    .replace(/\/{2,}/g, '/');
}

export function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

export function basename(path: string, stripExtension = false): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (!stripExtension) return name;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** `process/onboarding.mdx` -> `process/onboarding`. */
export function pathToSlug(path: string): string {
  const dir = dirname(path);
  const name = basename(path, true);
  return dir ? `${dir}/${name}` : name;
}

/** Tri stable de l'arborescence : dossiers d'abord, puis alphabétique. */
export function sortEntries(entries: FileEntry[]): FileEntry[] {
  return [...entries].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' });
  });
}

/** Aplatit une arborescence en liste de fichiers (dossiers exclus). */
export function flattenFiles(entries: FileEntry[]): FileEntry[] {
  const files: FileEntry[] = [];
  const walk = (nodes: FileEntry[]) => {
    for (const node of nodes) {
      if (node.isDirectory) {
        if (node.children) walk(node.children);
      } else {
        files.push(node);
      }
    }
  };
  walk(entries);
  return files;
}
