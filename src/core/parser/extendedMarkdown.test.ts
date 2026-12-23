import { compile } from '@mdx-js/mdx';
import { defListHastHandlers, remarkDefinitionList } from 'remark-definition-list';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';

import {
  escapeHeadingIds,
  escapeMarkdownForMdx,
  styleAttributeToJsx,
  findTaskMarkers,
  isPlainMarkdown,
  rehypeTaskListIndex,
  remarkExtendedMarkdown,
  replaceWikiLinks,
  setTaskChecked,
  splitWikiLinks,
} from './extendedMarkdown';
import { blocksToMdx, mdxToBlocks } from './MDXEditorConverter';
import { extractHeadings } from './MDXParser';

/** Compile comme l'aperçu, et renvoie le JavaScript produit. */
async function render(source: string): Promise<string> {
  const output = await compile(escapeHeadingIds(source), {
    remarkPlugins: [[remarkGfm, { singleTilde: false }], remarkDefinitionList, remarkExtendedMarkdown],
    rehypePlugins: [rehypeTaskListIndex],
    remarkRehypeOptions: { handlers: defListHastHandlers },
  });
  return String(output);
}

describe('rendu de la syntaxe étendue', () => {
  it('surligne, met en indice et en exposant', async () => {
    const js = await render('Un ==mot== dans H~2~O et x^2^, ~~barré~~.');
    expect(js).toContain('_components.mark');
    expect(js).toContain('_components.sub');
    expect(js).toContain('_components.sup');
    expect(js).toContain('_components.del');
  });

  it('ne touche pas au code', async () => {
    const js = await render('`==pas surligné==`');
    expect(js).not.toContain('_components.mark');
  });

  it('applique les identifiants de titre explicites', async () => {
    const js = await render('## Mon titre {#ancre-perso}');
    expect(js).toContain('id: "ancre-perso"');
    expect(js).toContain('"Mon titre"');
  });

  it('rend tableaux, notes, listes de définitions et tâches cliquables', async () => {
    const js = await render(
      '| a | b |\n|---|---|\n| 1 | 2 |\n\nTexte[^1]\n\n[^1]: Note.\n\nTerme\n: Définition\n\n- [ ] à faire\n- [x] fait\n',
    );
    expect(js).toContain('_components.table');
    expect(js).toContain('footnote');
    expect(js).toContain('_components.dl');
    expect(js).toContain('"data-task-index": "0"');
    expect(js).toContain('"data-task-index": "1"');
    expect(js).not.toContain('disabled');
  });
});

describe('escapeHeadingIds', () => {
  it('échappe les accolades des titres, pas celles du code', () => {
    const source = '# Titre {#a}\n\n```md\n# Exemple {#b}\n```\n\nTexte {#c}';
    expect(escapeHeadingIds(source)).toBe(
      '# Titre \\{#a\\}\n\n```md\n# Exemple {#b}\n```\n\nTexte {#c}',
    );
  });

  it('alimente aussi l’index des titres', () => {
    expect(extractHeadings('## Mon titre {#ancre}')).toEqual([
      { level: 2, text: 'Mon titre', slug: 'ancre' },
    ]);
  });
});

describe('listes de tâches', () => {
  const source = [
    '- [ ] un',
    '- [x] deux',
    '',
    '```md',
    '- [ ] exemple',
    '```',
    '',
    '> 1. [X] trois',
    '- [ ]',
  ].join('\n');

  it('repère les cases hors code, y compris en citation', () => {
    expect(findTaskMarkers(source).map((marker) => marker.checked)).toEqual([false, true, true]);
  });

  it('coche et décoche sans toucher au reste', () => {
    expect(setTaskChecked(source, 0, true).split('\n')[0]).toBe('- [x] un');
    expect(setTaskChecked(source, 2, false).split('\n')[7]).toBe('> 1. [ ] trois');
    expect(setTaskChecked(source, 1, true)).toBe(source);
    expect(setTaskChecked(source, 9, true)).toBe(source);
  });

  it('devient un bloc checklist dans le WYSIWYG, réécrit à l’identique', () => {
    const markdown = '- [ ] un\n- [x] **deux**\n';
    const blocks = mdxToBlocks(markdown);
    expect(blocks).toEqual([
      {
        type: 'checklist',
        data: {
          items: [
            { text: 'un', checked: false },
            { text: '<b>deux</b>', checked: true },
          ],
        },
      },
    ]);
    expect(blocksToMdx(blocks)).toBe(markdown);
  });

  it('laisse les variantes en liste ordinaire', () => {
    expect(mdxToBlocks('* [X] un\n* [ ] deux')[0]!.type).toBe('list');
    expect(blocksToMdx(mdxToBlocks('* [X] un\n* [ ] deux'))).toBe('- [X] un\n- [ ] deux\n');
  });
});

describe('fichiers .md', () => {
  const escape = (source: string) => escapeMarkdownForMdx(source, ['Callout', 'WikiLink']);

  it('ne concerne que l’extension .md', () => {
    expect(isPlainMarkdown('notes/a.md')).toBe(true);
    expect(isPlainMarkdown('notes/A.MD')).toBe(true);
    expect(isPlainMarkdown('notes/a.mdx')).toBe(false);
  });

  it('compile du texte qui ressemble à du JSX (#26)', async () => {
    const source = '- `isFinished` est un **Observable<boolean>**, pas un simple boolean.';
    await expect(render(source)).rejects.toThrow();

    const js = await render(escape(source));
    expect(js).toContain('"Observable<boolean>"');
  });

  it('échappe `<` et accolades hors code, pas dans le code', () => {
    expect(escape('a < b, x<3, Map<K, V>, </fin>')).toBe('a \\< b, x\\<3, Map\\<K, V>, \\</fin>');
    expect(escape('if (x) { y }')).toBe('if (x) \\{ y \\}');
    expect(escape('`List<T>` et\n\n```ts\nconst a = {};\n```')).toBe(
      '`List<T>` et\n\n```ts\nconst a = {};\n```',
    );
  });

  it('laisse les caractères déjà échappés et les identifiants de titre', () => {
    expect(escape('\\<b> et \\{x\\}')).toBe('\\<b> et \\{x\\}');
    expect(escape(escapeHeadingIds('# Titre {#a}'))).toBe('# Titre \\{#a\\}');
  });

  it('garde le HTML de document et les composants connus', async () => {
    const source = [
      'Appuyer sur <kbd>Ctrl</kbd>,<br>puis <img src="a.png" alt="x > y">.',
      '',
      '<Callout type="warning">',
      '  Un **texte** avec Promise<void>',
      '</Callout>',
      '',
      '<WikiLink target="a" label="{b}" />',
    ].join('\n');

    const escaped = escape(source);
    expect(escaped).toContain('<kbd>Ctrl</kbd>,<br />puis <img src="a.png" alt="x > y" />.');
    expect(escaped).toContain('<Callout type="warning">');
    expect(escaped).toContain('Promise\\<void>');
    expect(escaped).toContain('<WikiLink target="a" label="{b}" />');

    const js = await render(escaped);
    expect(js).toContain('_jsx("kbd"');
    expect(js).toContain('_jsx(Callout');
    expect(js).toContain('" avec Promise<void>"');
  });

  it('transforme les commentaires HTML en commentaires MDX', async () => {
    const escaped = escape('Avant <!-- note */ cachée --> après\n\n<!--\nbloc\n-->');
    expect(escaped).toBe('Avant {/* note * / cachée */} après\n\n{/*\nbloc\n*/}');

    // Le commentaire reste dans le JavaScript produit, pas dans le rendu.
    const js = await render(escaped);
    expect(js).toContain('children: ["Avant ", " après"]');
  });

  it('convertit un style HTML en objet JSX (couleur de texte, #56)', async () => {
    const escaped = escape('Un mot <span style="color: #9ece6a">vert</span>.');
    expect(escaped).toBe('Un mot <span style={{"color":"#9ece6a"}}>vert</span>.');
    const js = await render(escaped);
    expect(js).toContain('"color": "#9ece6a"');
  });
});

describe('styleAttributeToJsx', () => {
  it('convertit les déclarations en propriétés camelCase', () => {
    expect(styleAttributeToJsx('<span style="color: red; font-size: 12px;">')).toBe(
      '<span style={{"color":"red","fontSize":"12px"}}>',
    );
  });

  it('laisse une balise sans style', () => {
    expect(styleAttributeToJsx('<span class="x">')).toBe('<span class="x">');
  });
});

describe('wiki-links de l’aperçu', () => {
  it('remplace les liens du texte, pas ceux du code', () => {
    expect(replaceWikiLinks('Voir [[a|b]] et `[[c]]`')).toBe(
      'Voir <WikiLink target="a" label="b" /> et `[[c]]`',
    );
  });

  it('laisse les liens d’un attribut, et remplace ceux du contenu', async () => {
    const source = '<Accordion title="Voir [[a|b]]">\n\n[[c]]\n\n</Accordion>';
    const replaced = replaceWikiLinks(source);
    expect(replaced).toBe(
      '<Accordion title="Voir [[a|b]]">\n\n<WikiLink target="c" label="c" />\n\n</Accordion>',
    );
    await expect(render(replaced)).resolves.toContain('Voir [[a|b]]');
  });

  it('ne prend pas un `<` du texte pour une balise', () => {
    const link = '<WikiLink target="p" label="p" />';
    expect(replaceWikiLinks('si a <b et [[p]]\n\n> citation')).toBe(`si a <b et ${link}\n\n> citation`);
    expect(replaceWikiLinks('a < b, [[p]] > c')).toBe(`a < b, ${link} > c`);
  });

  it('découpe un titre en texte et liens', () => {
    expect(splitWikiLinks('Voir [[a|b]] puis [[c]]')).toEqual([
      'Voir ',
      { target: 'a', label: 'b' },
      ' puis ',
      { target: 'c', label: 'c' },
    ]);
    expect(splitWikiLinks('Détails')).toEqual(['Détails']);
  });
});
