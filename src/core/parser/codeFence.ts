/**
 * Bloc de code clôturé (```` ``` ````) vu comme un tout : langage d'un côté,
 * code de l'autre. Le WYSIWYG s'en sert pour n'afficher que le code, avec un
 * sélecteur de langage, sans jamais montrer les fences (#64).
 *
 * La donnée du bloc reste le MDX verbatim : `parseCodeFence` puis
 * `serializeCodeFence` sans modification redonnent le texte d'origine.
 */
export interface CodeFence {
  /** Fence d'ouverture (```` ``` ````, ```` ```` ````, `~~~`…). */
  fence: string;
  /** Info string telle qu'écrite après la fence (`ts`, ` python title="x"`…). */
  info: string;
  /** Code entre les fences. */
  code: string;
  /** Ligne fermante telle qu'écrite. */
  closing: string;
  /**
   * Faux pour une fence refermée aussitôt (```` ```ts ```` puis ```` ``` ````) :
   * sans ça, un code vide ne dirait pas s'il tenait sur zéro ou une ligne.
   */
  hasBody: boolean;
}

const FENCE_OPEN = /^(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
/** Ligne du code qui ressemble à une fence, ouvrante ou fermante. */
const FENCE_LIKE = /^ {0,3}(`{3,}|~{3,})/;
/** Espaces de tête, langage (premier mot), reste de l'info string. */
const INFO = /^(\s*)(\S*)([\s\S]*)$/;

/**
 * Bloc `mdx` qui ne contient qu'un bloc de code refermé, sinon `null`. Une
 * fence ouverte mais pas refermée, ou du texte après la fence fermante,
 * laissent le bloc en MDX brut : on ne réécrit pas ce qu'on ne comprend pas.
 */
export function parseCodeFence(source: string): CodeFence | null {
  const [first = '', ...lines] = source.replace(/\r\n/g, '\n').split('\n');
  const open = FENCE_OPEN.exec(first);
  if (!open) return null;

  const fence = open[1]!;
  const info = open[2]!;
  // Après des backticks, l'info string ne peut pas en contenir (CommonMark).
  if (fence.startsWith('`') && info.includes('`')) return null;

  const closingIndex = lines.findIndex((line) => {
    const match = FENCE_CLOSE.exec(line);
    return match !== null && match[1]![0] === fence[0] && match[1]!.length >= fence.length;
  });
  if (closingIndex === -1) return null;
  if (lines.slice(closingIndex + 1).some((line) => line.trim() !== '')) return null;

  return {
    fence,
    info,
    code: lines.slice(0, closingIndex).join('\n'),
    closing: lines[closingIndex]!,
    hasBody: closingIndex > 0,
  };
}

/** Langage d'une info string : son premier mot, vide s'il n'y en a pas. */
export function fenceLanguage(info: string): string {
  return INFO.exec(info)![2]!;
}

/**
 * Info string avec `language` pour langage. Le reste (` title="x"`) est gardé,
 * sauf sans langage : son premier mot passerait sinon pour le langage.
 */
export function withFenceLanguage(info: string, language: string): string {
  const [, leading, , rest] = INFO.exec(info)!;
  return language ? `${leading}${language}${rest}` : '';
}

/**
 * MDX du bloc de code. Si le code contient une ligne qui refermerait la fence,
 * celle-ci est allongée pour que le bloc reste d'un seul tenant.
 */
export function serializeCodeFence(block: CodeFence): string {
  const char = block.fence[0] === '~' ? '~' : '`';
  let length = block.fence.length;
  for (const line of block.code.split('\n')) {
    const match = FENCE_LIKE.exec(line);
    if (match && match[1]![0] === char) length = Math.max(length, match[1]!.length + 1);
  }

  const fence = char.repeat(length);
  const closing = length === block.fence.length ? block.closing : fence;
  const body = block.code === '' && !block.hasBody ? '' : `${block.code}\n`;
  return `${fence}${block.info}\n${body}${closing}`;
}
