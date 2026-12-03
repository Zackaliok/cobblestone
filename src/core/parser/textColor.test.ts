import { describe, expect, it } from 'vitest';

import { blocksToMdx, htmlToMarkdown, markdownToHtml, mdxToBlocks } from './MDXEditorConverter';
import { TEXT_COLORS, markdownFormat, normalizeColor, spanColor } from './textColor';

const GREEN = '<span style="color: #9ece6a">vert</span>';

describe('couleurs du texte', () => {
  it('propose six couleurs', () => {
    expect(TEXT_COLORS.map((color) => color.id)).toEqual(['vert', 'bleu', 'jaune', 'rouge', 'orange', 'blanc']);
  });

  it('déduit le format du chemin', () => {
    expect(markdownFormat('notes/a.md')).toBe('md');
    expect(markdownFormat('notes/a.MD')).toBe('md');
    expect(markdownFormat('notes/a.mdx')).toBe('mdx');
    expect(markdownFormat(null)).toBe('mdx');
  });

  it('normalise les couleurs et refuse le reste', () => {
    expect(normalizeColor('#9ECE6A')).toBe('#9ece6a');
    expect(normalizeColor('rgb(158, 206, 106)')).toBe('#9ece6a');
    expect(normalizeColor('red')).toBe('red');
    expect(normalizeColor('red; background: url(x)')).toBeNull();
    expect(normalizeColor('expression(alert(1))')).toBeNull();
  });

  it('lit la couleur d’un span du WYSIWYG', () => {
    expect(spanColor(' style="color: rgb(158, 206, 106);"')).toBe('#9ece6a');
    expect(spanColor(' style="font-weight: bold"')).toBeNull();
    expect(spanColor(' class="x"')).toBeNull();
  });
});

describe('couleurs : markdown -> WYSIWYG', () => {
  it('lit la forme JSX et la forme HTML', () => {
    expect(markdownToHtml("<span style={{color: '#9ece6a'}}>vert</span>")).toBe(GREEN);
    expect(markdownToHtml('<span style={{ color: "#9ece6a" }}>vert</span>')).toBe(GREEN);
    expect(markdownToHtml('<span style="color: #9ece6a">vert</span>')).toBe(GREEN);
    expect(markdownToHtml('<span style="color:#9ece6a;">vert</span>')).toBe(GREEN);
  });

  it('formate le contenu coloré', () => {
    expect(markdownToHtml("Un <span style={{color: '#f7768e'}}>**mot**</span> rouge")).toBe(
      'Un <span style="color: #f7768e"><b>mot</b></span> rouge',
    );
  });

  it('laisse en texte un span sans couleur sûre, et le code', () => {
    expect(markdownToHtml('<span style="color: url(x)">a</span>')).toBe(
      '&lt;span style="color: url(x)"&gt;a&lt;/span&gt;',
    );
    expect(markdownToHtml("`<span style={{color: '#fff'}}>a</span>`")).toContain('<code class="inline-code">&lt;span');
  });
});

describe('couleurs : WYSIWYG -> markdown', () => {
  it('écrit du JSX en .mdx et du HTML en .md', () => {
    expect(htmlToMarkdown(GREEN, 'mdx')).toBe("<span style={{color: '#9ece6a'}}>vert</span>");
    expect(htmlToMarkdown(GREEN, 'md')).toBe('<span style="color: #9ece6a">vert</span>');
  });

  it('garde le formatage à l’intérieur et les imbrications', () => {
    expect(htmlToMarkdown('<span style="color: #9ece6a"><b>gras</b> et <span style="color: #f7768e">rouge</span></span>', 'md')).toBe(
      '<span style="color: #9ece6a">**gras** et <span style="color: #f7768e">rouge</span></span>',
    );
  });

  it('déplie les spans sans couleur et retire les spans vides', () => {
    expect(htmlToMarkdown('<span class="x">texte</span>')).toBe('texte');
    expect(htmlToMarkdown('a<span style="color: #9ece6a"></span>b')).toBe('ab');
  });

  it('fait l’aller-retour dans les deux formats', () => {
    for (const source of [
      "Un mot <span style={{color: '#7aa2f7'}}>bleu</span> et *italique*\n",
      '- [ ] tâche <span style="color: #ff9e64">orange</span>\n',
    ]) {
      const format = source.includes('{{') ? 'mdx' : 'md';
      expect(blocksToMdx(mdxToBlocks(source), format)).toBe(source);
    }
  });

  it('garde en paragraphe une ligne qui commence par un texte coloré', () => {
    const source = "<span style={{color: '#9ece6a'}}>Vert</span> au début\n\n<Callout type=\"info\">\n  x\n</Callout>\n";
    const blocks = mdxToBlocks(source);
    expect(blocks.map((block) => block.type)).toEqual(['paragraph', 'callout']);
    expect(blocksToMdx(blocks, 'mdx')).toBe(source);
  });

  it('colore aussi les titres et les cellules de tableau', () => {
    const source = "## <span style={{color: '#9ece6a'}}>Titre</span>\n\n| a | <span style={{color: '#f7768e'}}>b</span> |\n| --- | --- |\n| 1 | 2 |\n";
    expect(blocksToMdx(mdxToBlocks(source), 'mdx')).toBe(source);
  });
});
