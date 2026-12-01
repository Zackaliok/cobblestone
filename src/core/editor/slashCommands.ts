/**
 * Menu « / » du WYSIWYG : repérer la recherche tapée dans le bloc, puis classer
 * les commandes pour que la plus pertinente arrive en tête — c'est elle que
 * valide la touche Entrée.
 */

export interface SearchableCommand {
  title: string;
  /** Autres mots qui trouvent la commande : nom anglais, balise HTML, syntaxe Markdown… */
  keywords?: readonly string[];
}

/**
 * `/` en tête de bloc, suivi de la recherche. Une espace juste après le `/`
 * (« / ») ou un second `/` (un chemin, `/usr/bin`) referment le menu.
 */
const SLASH_QUERY = /^\/(?![ \t])([^/\n]{0,40})$/;

/**
 * Recherche tapée après le `/`, ou `null` si le texte du bloc n'en est pas une.
 *
 * Le menu ne s'ouvre que dans un bloc qui ne contient rien d'autre : la
 * commande choisie remplace le bloc entier.
 */
export function activeSlashQuery(blockText: string): string | null {
  // Une espace tapée en fin de `contenteditable` arrive en insécable.
  const match = SLASH_QUERY.exec(blockText.replace(/ /g, ' '));
  return match ? match[1]! : null;
}

/**
 * Commandes qui correspondent à la recherche, de la plus pertinente à la moins
 * pertinente. À pertinence égale, l'ordre d'origine est conservé ; sans
 * recherche, toutes les commandes sont rendues dans cet ordre.
 */
export function rankCommands<T extends SearchableCommand>(commands: readonly T[], query: string): T[] {
  const needle = normalize(query);
  if (!needle) return [...commands];

  return commands
    .map((command, index) => ({ command, index, rank: commandRank(command, needle) }))
    .filter((entry): entry is { command: T; index: number; rank: number } => entry.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.command);
}

/**
 * 0 : titre ou mot-clé exact (`h2` → « Titre 2 », `checklist`) ;
 * 1 : début du titre ; 2 : début d'un mot-clé ;
 * 3 : début d'un mot du titre (`code` → « Bloc de code ») ;
 * 4 : ailleurs dans le titre ; 5 : ailleurs dans un mot-clé.
 */
function commandRank(command: SearchableCommand, needle: string): number | null {
  const title = normalize(command.title);
  const keywords = (command.keywords ?? []).map(normalize);

  if (title === needle || keywords.includes(needle)) return 0;
  if (title.startsWith(needle)) return 1;
  if (keywords.some((keyword) => keyword.startsWith(needle))) return 2;
  if (title.split(' ').some((word) => word.startsWith(needle))) return 3;
  if (title.includes(needle)) return 4;
  if (keywords.some((keyword) => keyword.includes(needle))) return 5;
  return null;
}

/** Sans casse ni accents : « tache » trouve « Liste de tâches ». */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
