/**
 * Saisie des wiki-links (`[[cible]]`, `[[cible|libellé]]`), partagée par
 * l'éditeur source et le WYSIWYG.
 */

/**
 * Texte tapé depuis le dernier `[[` non fermé, `textBeforeCaret` étant le
 * texte qui précède le curseur. `null` hors d'un wiki-link en cours d'écriture.
 */
export function wikiLinkQuery(textBeforeCaret: string): string | null {
  const opening = textBeforeCaret.lastIndexOf('[[');
  if (opening === -1) return null;

  const between = textBeforeCaret.slice(opening + 2);
  if (between.includes(']]') || between.includes('\n')) return null;

  return between;
}

/**
 * Wiki-link que l'on vient de fermer en tapant `]]` : son contenu et la
 * position de son `[[` dans `textBeforeCaret`. `null` s'il n'y en a pas, ou
 * s'il est vide.
 */
export function closedWikiLinkBeforeCaret(textBeforeCaret: string): { start: number; raw: string } | null {
  const match = /\[\[([^\][\n]+)\]\]$/.exec(textBeforeCaret);
  if (!match || !match[1]!.trim()) return null;
  return { start: match.index, raw: match[1]! };
}

/**
 * Lien à écrire quand on choisit `target` dans les suggestions, `query` étant
 * la saisie en cours : un libellé déjà tapé (`[[pa|Ma page`) est conservé.
 */
export function completeWikiLink(query: string, target: string): string {
  const pipe = query.indexOf('|');
  const label = pipe === -1 ? '' : query.slice(pipe + 1).trim();
  return label ? `${target}|${label}` : target;
}

/** Cibles qui correspondent à la saisie (la partie avant un éventuel `|`). */
export function filterWikiLinkTargets(targets: string[], query: string, limit = 8): string[] {
  const pipe = query.indexOf('|');
  const needle = (pipe === -1 ? query : query.slice(0, pipe)).trim().toLowerCase();
  const starts: string[] = [];
  const contains: string[] = [];
  for (const target of targets) {
    const lower = target.toLowerCase();
    if (!lower.includes(needle)) continue;
    // Le nom de la page (après le dernier `/` ou `:`) qui commence par la saisie passe en tête.
    const name = lower.slice(Math.max(lower.lastIndexOf('/'), lower.lastIndexOf(':')) + 1);
    (needle && (lower.startsWith(needle) || name.startsWith(needle)) ? starts : contains).push(target);
  }
  return [...starts, ...contains].slice(0, limit);
}
