/**
 * Raccourcis Markdown du WYSIWYG : taper `## ` en début de paragraphe en fait
 * un titre, `- ` une liste à puces, etc. — comme dans le fichier source.
 *
 * Deux déclencheurs :
 * - l'**espace** qui suit un marqueur de bloc tapé en tout début de
 *   paragraphe (`#`, `-`, `1.`, `>`, `[ ]`…). Le texte déjà présent après le
 *   curseur devient le contenu du nouveau bloc ;
 * - **Entrée** sur une ligne qui forme un bloc à elle seule (`---`, ```` ``` ````),
 *   puisqu'on ne tape pas d'espace après.
 */

export type MarkdownShortcut =
  | { type: 'header'; level: number }
  | { type: 'list'; style: 'unordered' | 'ordered' }
  | { type: 'checklist'; checked: boolean }
  | { type: 'quote' }
  | { type: 'delimiter' }
  | { type: 'code'; fence: string; language: string };

/** Niveaux proposés par le bloc Titre du WYSIWYG (voir `editor/tools.ts`). */
export const MAX_SHORTCUT_HEADING_LEVEL = 4;

const HEADING_MARKER = /^(#{1,6})$/;
const CHECKBOX_MARKER = /^\[([ xX]?)\]$/;
/** Mêmes règles que le convertisseur (`THEMATIC_BREAK`). */
const THEMATIC_BREAK = /^(?:-{3,}|\*{3,}|_{3,})\s*$/;
/** Pas d'accent grave dans l'info string d'une fence en accents graves (CommonMark). */
const FENCE_OPEN = /^(`{3,})[ \t]*([^`\s]*)[ \t]*$|^(~{3,})[ \t]*(\S*)[ \t]*$/;

/**
 * Bloc à créer quand on tape une espace juste après `marker`, le texte qui
 * précède le curseur dans un paragraphe. `null` si ce n'est pas un marqueur.
 */
export function shortcutBeforeSpace(marker: string): MarkdownShortcut | null {
  const heading = HEADING_MARKER.exec(marker);
  if (heading) {
    const level = heading[1]!.length;
    return level <= MAX_SHORTCUT_HEADING_LEVEL ? { type: 'header', level } : null;
  }

  if (marker === '-' || marker === '*' || marker === '+') return { type: 'list', style: 'unordered' };
  if (marker === '1.' || marker === '1)') return { type: 'list', style: 'ordered' };
  if (marker === '>') return { type: 'quote' };

  const checkbox = CHECKBOX_MARKER.exec(marker);
  if (checkbox) return { type: 'checklist', checked: checkbox[1]!.toLowerCase() === 'x' };

  return null;
}

/**
 * Case à cocher tapée en tête d'une liste à puces : `- [ ] ` se tape en deux
 * temps, `- ` ayant déjà créé la liste.
 */
export function checkboxBeforeSpace(marker: string): MarkdownShortcut | null {
  const shortcut = shortcutBeforeSpace(marker);
  return shortcut?.type === 'checklist' ? shortcut : null;
}

/** Bloc formé par la ligne entière `line` quand on la valide avec Entrée. */
export function shortcutOnEnter(line: string): MarkdownShortcut | null {
  const text = line.replace(/ /g, ' ').trim();

  if (THEMATIC_BREAK.test(text)) return { type: 'delimiter' };

  const fence = FENCE_OPEN.exec(text);
  if (fence) {
    return fence[1] !== undefined
      ? { type: 'code', fence: fence[1], language: fence[2] ?? '' }
      : { type: 'code', fence: fence[3]!, language: fence[4] ?? '' };
  }

  return null;
}

/** Span de code inline refermé par le dernier caractère tapé. */
export interface InlineCodeMatch {
  /** Position de l'accent grave ouvrant dans le texte analysé. */
  start: number;
  /** Contenu du span, sans les accents graves. */
  code: string;
}

/**
 * `` `code` `` vient-il d'être refermé ? `text` est le texte qui précède le
 * curseur, accent grave fermant compris. Un double accent grave (` `` `) ou
 * une fence (```` ``` ````) ne compte pas, ni un span vide ou blanc.
 */
export function inlineCodeBeforeCaret(text: string): InlineCodeMatch | null {
  const match = /(^|[^`])`([^`]+)`$/.exec(text.replace(/ /g, ' '));
  if (!match) return null;
  const code = match[2]!;
  if (!code.trim()) return null;
  return { start: match.index + match[1]!.length, code };
}
