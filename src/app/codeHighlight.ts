import { common, createLowlight } from 'lowlight';

/**
 * Coloration syntaxique des blocs de code du WYSIWYG (#64). Même moteur
 * (lowlight / highlight.js, langages « common ») et mêmes classes `hljs-*` que
 * l'aperçu (`rehype-highlight`) : un bloc a les mêmes couleurs des deux côtés.
 */
const lowlight = createLowlight(common);

type HastNode = ReturnType<typeof lowlight.highlight>['children'][number];

/** Langages proposés dans le sélecteur du bloc de code, par nom affiché. */
export const CODE_LANGUAGES: ReadonlyArray<{ id: string; label: string }> = [
  { id: '', label: 'Texte brut' },
  { id: 'bash', label: 'Bash' },
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'csharp', label: 'C#' },
  { id: 'css', label: 'CSS' },
  { id: 'diff', label: 'Diff' },
  { id: 'go', label: 'Go' },
  { id: 'graphql', label: 'GraphQL' },
  { id: 'html', label: 'HTML' },
  { id: 'ini', label: 'INI' },
  { id: 'java', label: 'Java' },
  { id: 'js', label: 'JavaScript' },
  { id: 'jsx', label: 'JSX' },
  { id: 'json', label: 'JSON' },
  { id: 'kotlin', label: 'Kotlin' },
  { id: 'less', label: 'Less' },
  { id: 'lua', label: 'Lua' },
  { id: 'makefile', label: 'Makefile' },
  { id: 'md', label: 'Markdown' },
  { id: 'objectivec', label: 'Objective-C' },
  { id: 'perl', label: 'Perl' },
  { id: 'php', label: 'PHP' },
  { id: 'python', label: 'Python' },
  { id: 'r', label: 'R' },
  { id: 'ruby', label: 'Ruby' },
  { id: 'rust', label: 'Rust' },
  { id: 'scss', label: 'SCSS' },
  { id: 'sh', label: 'Shell' },
  { id: 'sql', label: 'SQL' },
  { id: 'swift', label: 'Swift' },
  { id: 'toml', label: 'TOML' },
  { id: 'ts', label: 'TypeScript' },
  { id: 'tsx', label: 'TSX' },
  { id: 'xml', label: 'XML' },
  { id: 'yaml', label: 'YAML' },
];

/**
 * Remplit `target` avec `code` coloré pour `language`. Un langage inconnu de
 * lowlight laisse le code en texte brut. Les nœuds sont créés un à un, sans
 * `innerHTML` : le code n'est jamais interprété comme du HTML.
 */
export function highlightCodeInto(target: HTMLElement, code: string, language: string): void {
  const id = language.toLowerCase();
  if (!id || !lowlight.registered(id)) {
    target.replaceChildren(document.createTextNode(code));
    return;
  }
  const tree = lowlight.highlight(id, code);
  target.replaceChildren(...tree.children.map(toDom));
}

function toDom(node: HastNode): Node {
  if (node.type === 'text') return document.createTextNode(node.value);
  if (node.type !== 'element') return document.createTextNode('');

  const element = document.createElement(node.tagName);
  const className = node.properties.className;
  if (Array.isArray(className)) element.className = className.join(' ');
  element.append(...node.children.map((child) => toDom(child as HastNode)));
  return element;
}
