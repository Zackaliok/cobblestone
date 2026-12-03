/**
 * Couleur du texte (#56).
 *
 * Le Markdown n'a pas de syntaxe pour la couleur : on écrit un `<span>`, sous
 * la forme valide pour le format du fichier.
 *
 * - `.mdx` : `<span style={{color: '#9ece6a'}}>texte</span>` (JSX : `style`
 *   y est un objet, une chaîne ferait échouer la compilation) ;
 * - `.md` : `<span style="color: #9ece6a">texte</span>` (HTML, rendu tel quel
 *   par Obsidian, VS Code, Typora…).
 *
 * Les deux formes sont relues quel que soit le format, pour qu'un fichier
 * renommé ou copié garde ses couleurs.
 */

export type MarkdownFormat = 'mdx' | 'md';

export interface TextColor {
  id: string;
  label: string;
  value: string;
}

/** Palette du WYSIWYG : des teintes franches mais douces, lisibles sur le thème sombre. */
export const TEXT_COLORS: readonly TextColor[] = [
  { id: 'vert', label: 'Vert', value: '#9ece6a' },
  { id: 'bleu', label: 'Bleu', value: '#7aa2f7' },
  { id: 'jaune', label: 'Jaune', value: '#e0c068' },
  { id: 'rouge', label: 'Rouge', value: '#f7768e' },
  { id: 'orange', label: 'Orange', value: '#ff9e64' },
  { id: 'blanc', label: 'Blanc', value: '#ffffff' },
];

/** Format d'un fichier d'après son chemin : `.md` pour du Markdown pur, `.mdx` sinon. */
export function markdownFormat(path: string | null | undefined): MarkdownFormat {
  return path && /\.md$/i.test(path) ? 'md' : 'mdx';
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_COLOR = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/i;
const NAMED_COLOR = /^[a-z]{3,20}$/i;

/**
 * Couleur sûre à réécrire dans le fichier, en minuscules ; `rgb(…)` (forme que
 * rend parfois le navigateur) devient un `#rrggbb`. `null` si la valeur n'est
 * pas une couleur simple : rien d'autre ne doit finir dans l'attribut.
 */
export function normalizeColor(value: string): string | null {
  const color = value.trim();
  if (HEX_COLOR.test(color) || NAMED_COLOR.test(color)) return color.toLowerCase();
  const rgb = RGB_COLOR.exec(color);
  if (!rgb) return null;
  const channels = rgb.slice(1, 4).map(Number);
  if (channels.some((channel) => channel > 255)) return null;
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/** `<span>` coloré, écrit pour `format`. */
export function colorSpanMarkdown(color: string, content: string, format: MarkdownFormat): string {
  return format === 'mdx'
    ? `<span style={{color: '${color}'}}>${content}</span>`
    : `<span style="color: ${color}">${content}</span>`;
}

/**
 * `<span>` coloré du fichier, une fois le texte échappé (`<` -> `&lt;`) :
 * JSX `style={{color: '…'}}` ou HTML `style="color: …"`. Le contenu ne doit
 * pas contenir d'autre `<span>` : les imbrications se défont de l'intérieur.
 */
export const ESCAPED_COLOR_SPAN =
  /&lt;span\s+style=(?:\{\{\s*color:\s*(['"])([^'"{}&]+?)\1\s*,?\s*\}\}|"\s*color:\s*([^";&]+?)\s*;?\s*")\s*&gt;((?:(?!&lt;\/?span[\s&])[\s\S])*?)&lt;\/span&gt;/g;

/** Couleur d'un `<span>` du WYSIWYG (`style="color: …"`), normalisée ; `null` sinon. */
export function spanColor(attributes: string): string | null {
  const style = /\sstyle\s*=\s*"([^"]*)"/i.exec(attributes)?.[1];
  const color = style && /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(style)?.[1];
  return color ? normalizeColor(color) : null;
}

/**
 * La ligne commence-t-elle par un texte coloré ? Elle reste alors un
 * paragraphe, et non un bloc JSX brut comme les autres lignes qui commencent
 * par `<`.
 */
export function startsWithColorSpan(line: string): boolean {
  return /^<span\s+style=(?:\{\{\s*color\s*:|"\s*color\s*:)[^>]*>/.test(line) && line.includes('</span>');
}
