import { describe, expect, it } from 'vitest';

import {
  checkboxBeforeSpace,
  inlineCodeBeforeCaret,
  shortcutBeforeSpace,
  shortcutOnEnter,
} from './markdownShortcuts';

describe('shortcutBeforeSpace', () => {
  it('fait des titres avec `#` à `####`', () => {
    expect(shortcutBeforeSpace('#')).toEqual({ type: 'header', level: 1 });
    expect(shortcutBeforeSpace('##')).toEqual({ type: 'header', level: 2 });
    expect(shortcutBeforeSpace('####')).toEqual({ type: 'header', level: 4 });
  });

  it('laisse en texte les niveaux que le bloc Titre ne propose pas', () => {
    expect(shortcutBeforeSpace('#####')).toBeNull();
    expect(shortcutBeforeSpace('#######')).toBeNull();
  });

  it('fait des listes avec `-`, `*`, `+` et `1.`', () => {
    expect(shortcutBeforeSpace('-')).toEqual({ type: 'list', style: 'unordered' });
    expect(shortcutBeforeSpace('*')).toEqual({ type: 'list', style: 'unordered' });
    expect(shortcutBeforeSpace('+')).toEqual({ type: 'list', style: 'unordered' });
    expect(shortcutBeforeSpace('1.')).toEqual({ type: 'list', style: 'ordered' });
    expect(shortcutBeforeSpace('1)')).toEqual({ type: 'list', style: 'ordered' });
  });

  it('fait des citations et des listes de tâches', () => {
    expect(shortcutBeforeSpace('>')).toEqual({ type: 'quote' });
    expect(shortcutBeforeSpace('[]')).toEqual({ type: 'checklist', checked: false });
    expect(shortcutBeforeSpace('[ ]')).toEqual({ type: 'checklist', checked: false });
    expect(shortcutBeforeSpace('[x]')).toEqual({ type: 'checklist', checked: true });
    expect(shortcutBeforeSpace('[X]')).toEqual({ type: 'checklist', checked: true });
  });

  it('ignore ce qui n’est pas un marqueur seul', () => {
    expect(shortcutBeforeSpace('')).toBeNull();
    expect(shortcutBeforeSpace('Bonjour')).toBeNull();
    expect(shortcutBeforeSpace('#titre')).toBeNull();
    expect(shortcutBeforeSpace('--')).toBeNull();
    expect(shortcutBeforeSpace('**')).toBeNull();
    expect(shortcutBeforeSpace('2.')).toBeNull();
    expect(shortcutBeforeSpace('1.5')).toBeNull();
    expect(shortcutBeforeSpace(' #')).toBeNull();
  });
});

describe('checkboxBeforeSpace', () => {
  it('ne reconnaît que les cases à cocher', () => {
    expect(checkboxBeforeSpace('[ ]')).toEqual({ type: 'checklist', checked: false });
    expect(checkboxBeforeSpace('[x]')).toEqual({ type: 'checklist', checked: true });
    expect(checkboxBeforeSpace('-')).toBeNull();
    expect(checkboxBeforeSpace('##')).toBeNull();
  });
});

describe('shortcutOnEnter', () => {
  it('fait un séparateur avec `---`, `***` ou `___`', () => {
    expect(shortcutOnEnter('---')).toEqual({ type: 'delimiter' });
    expect(shortcutOnEnter('*****')).toEqual({ type: 'delimiter' });
    expect(shortcutOnEnter('___ ')).toEqual({ type: 'delimiter' });
  });

  it('ouvre un bloc de code avec son langage', () => {
    expect(shortcutOnEnter('```')).toEqual({ type: 'code', fence: '```', language: '' });
    expect(shortcutOnEnter('```ts')).toEqual({ type: 'code', fence: '```', language: 'ts' });
    expect(shortcutOnEnter('``` mermaid')).toEqual({ type: 'code', fence: '```', language: 'mermaid' });
    expect(shortcutOnEnter('~~~python')).toEqual({ type: 'code', fence: '~~~', language: 'python' });
  });

  it('ignore les lignes de texte ordinaires', () => {
    expect(shortcutOnEnter('')).toBeNull();
    expect(shortcutOnEnter('--')).toBeNull();
    expect(shortcutOnEnter('-- fin')).toBeNull();
    expect(shortcutOnEnter('``')).toBeNull();
    expect(shortcutOnEnter('```ts const a = 1')).toBeNull();
    expect(shortcutOnEnter('```a`b')).toBeNull();
    expect(shortcutOnEnter('## Titre')).toBeNull();
  });
});

describe('inlineCodeBeforeCaret', () => {
  it('reconnaît un span refermé par le dernier accent grave', () => {
    expect(inlineCodeBeforeCaret('`code`')).toEqual({ start: 0, code: 'code' });
    expect(inlineCodeBeforeCaret('Renommer `testid`')).toEqual({ start: 9, code: 'testid' });
    expect(inlineCodeBeforeCaret('a `b c`')).toEqual({ start: 2, code: 'b c' });
  });

  it('ne prend que le dernier span', () => {
    expect(inlineCodeBeforeCaret('`a` puis `b`')).toEqual({ start: 9, code: 'b' });
  });

  it('ignore un span vide, blanc ou non refermé', () => {
    expect(inlineCodeBeforeCaret('``')).toBeNull();
    expect(inlineCodeBeforeCaret('` `')).toBeNull();
    expect(inlineCodeBeforeCaret('`code')).toBeNull();
    expect(inlineCodeBeforeCaret('`code` ')).toBeNull();
  });

  it('ignore les doubles accents graves et les fences', () => {
    expect(inlineCodeBeforeCaret('```')).toBeNull();
    expect(inlineCodeBeforeCaret('``a`')).toBeNull();
    expect(inlineCodeBeforeCaret('```ts`')).toBeNull();
  });
});
