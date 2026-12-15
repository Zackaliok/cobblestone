import { describe, expect, it } from 'vitest';

import { fenceLanguage, parseCodeFence, serializeCodeFence, withFenceLanguage } from './codeFence';
import { mdxToBlocks } from './MDXEditorConverter';

const roundTrip = (source: string): string | null => {
  const block = parseCodeFence(source);
  return block && serializeCodeFence(block);
};

describe('parseCodeFence', () => {
  it('sépare le langage et le code', () => {
    expect(parseCodeFence('```ts\nconst a = 1;\nconst b = 2;\n```')).toEqual({
      fence: '```',
      info: 'ts',
      code: 'const a = 1;\nconst b = 2;',
      closing: '```',
      hasBody: true,
    });
  });

  it('accepte les tildes, les fences longues et une info string complète', () => {
    const block = parseCodeFence('~~~~ python title="a.py"\nprint(1)\n~~~~')!;
    expect(block.fence).toBe('~~~~');
    expect(fenceLanguage(block.info)).toBe('python');
    expect(block.code).toBe('print(1)');
  });

  it('garde une fence plus courte dans le code', () => {
    expect(parseCodeFence('````md\n```ts\nx\n```\n````')!.code).toBe('```ts\nx\n```');
  });

  it("refuse ce qui n'est pas qu'un bloc de code refermé", () => {
    expect(parseCodeFence('Texte')).toBeNull();
    expect(parseCodeFence('```ts\nconst a = 1;')).toBeNull();
    expect(parseCodeFence('```ts\nx\n```\nTexte')).toBeNull();
    expect(parseCodeFence('``` `x`\ncode\n```')).toBeNull();
    expect(parseCodeFence('<Accordion>\n```ts\nx\n```\n</Accordion>')).toBeNull();
    expect(parseCodeFence('```ts\nx\n~~~')).toBeNull();
  });
});

describe('serializeCodeFence', () => {
  it('redonne le texte d’origine sans modification', () => {
    for (const source of [
      '```ts\nconst a = 1;\n```',
      '```ts\n\n```',
      '```ts\n```',
      '```\nbrut\n```',
      '``` python title="a.py" \nprint(1)\n```  ',
      '~~~~\na\n\nb\n~~~~~',
      '````md\n```ts\nx\n```\n````',
    ]) {
      expect(roundTrip(source)).toBe(source);
    }
  });

  it('écrit le code modifié entre les fences', () => {
    const block = parseCodeFence('```ts\n```')!;
    expect(serializeCodeFence({ ...block, code: 'let x;' })).toBe('```ts\nlet x;\n```');
  });

  it('allonge la fence quand le code contient une ligne qui la refermerait', () => {
    const block = parseCodeFence('```md\n\n```')!;
    const mdx = serializeCodeFence({ ...block, code: '```js\nx\n```' });
    expect(mdx).toBe('````md\n```js\nx\n```\n````');
    // Relu par le convertisseur, le bloc reste d'un seul tenant.
    expect(mdxToBlocks(mdx)).toEqual([{ type: 'mdx', data: { code: mdx } }]);
  });
});

describe('withFenceLanguage', () => {
  it('remplace le langage et garde le reste de l’info string', () => {
    expect(withFenceLanguage('ts', 'python')).toBe('python');
    expect(withFenceLanguage(' ts title="a"', 'rust')).toBe(' rust title="a"');
    expect(withFenceLanguage('', 'bash')).toBe('bash');
  });

  it('vide l’info string quand on retire le langage', () => {
    expect(withFenceLanguage('ts title="a"', '')).toBe('');
  });
});
