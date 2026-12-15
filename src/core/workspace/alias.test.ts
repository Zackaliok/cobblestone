import { describe, expect, it } from 'vitest';

import { resolveWikiLink } from '../parser/MDXParser';
import {
  MAX_WORKSPACE_ALIAS_LENGTH,
  findWorkspaceByLinkName,
  validateWorkspaceAlias,
  workspaceDisplayName,
} from './alias';
import type { Workspace } from './types';
import { uniqueWorkspaceName } from './WorkspaceManager';

const workspaces: Workspace[] = [
  { id: '1', name: 'docs', type: 'local', location: '/front/docs', status: 'ready', alias: 'Front' },
  { id: '2', name: 'docs 2', type: 'local', location: '/back/docs', status: 'ready' },
];

describe('workspaceDisplayName', () => {
  it("préfère l'alias au nom du dossier", () => {
    expect(workspaceDisplayName(workspaces[0]!)).toBe('Front');
    expect(workspaceDisplayName(workspaces[1]!)).toBe('docs 2');
  });
});

describe('validateWorkspaceAlias', () => {
  it('accepte un alias libre, espaces normalisés', () => {
    expect(validateWorkspaceAlias('  Back   end ', '2', workspaces)).toEqual({
      ok: true,
      alias: 'Back end',
    });
  });

  it("efface l'alias quand la saisie est vide ou reprend le nom du dossier", () => {
    expect(validateWorkspaceAlias('   ', '1', workspaces)).toEqual({ ok: true, alias: undefined });
    expect(validateWorkspaceAlias('docs', '1', workspaces)).toEqual({ ok: true, alias: undefined });
  });

  it("refuse l'alias ou le nom d'un autre workspace, sans tenir compte de la casse", () => {
    expect(validateWorkspaceAlias('front', '2', workspaces).ok).toBe(false);
    expect(validateWorkspaceAlias('DOCS', '2', workspaces).ok).toBe(false);
  });

  it('laisse un workspace garder son propre alias', () => {
    expect(validateWorkspaceAlias('Front', '1', workspaces)).toEqual({ ok: true, alias: 'Front' });
  });

  it('refuse les caractères de la syntaxe des liens', () => {
    for (const alias of ['a:b', 'a|b', '[a]', 'a#b']) {
      expect(validateWorkspaceAlias(alias, '2', workspaces).ok).toBe(false);
    }
  });

  it('refuse un alias trop long', () => {
    const long = 'x'.repeat(MAX_WORKSPACE_ALIAS_LENGTH + 1);
    expect(validateWorkspaceAlias(long, '2', workspaces).ok).toBe(false);
  });
});

describe('liens et alias', () => {
  it('trouve un workspace par son nom comme par son alias', () => {
    expect(findWorkspaceByLinkName(workspaces, 'docs')?.id).toBe('1');
    expect(findWorkspaceByLinkName(workspaces, 'front')?.id).toBe('1');
    expect(findWorkspaceByLinkName(workspaces, 'inconnu')).toBeUndefined();
  });

  it('résout `[[Alias:page]]` comme `[[Nom:page]]`', () => {
    const exists = (workspaceId: string, slug: string) => workspaceId === '1' && slug === 'page';
    const viaAlias = resolveWikiLink(
      { raw: '[[Front:page]]', workspaceHint: 'Front', target: 'page', offset: 0 },
      '2',
      workspaces,
      exists,
    );
    const viaName = resolveWikiLink(
      { raw: '[[docs:page]]', workspaceHint: 'docs', target: 'page', offset: 0 },
      '2',
      workspaces,
      exists,
    );
    expect(viaAlias.targetId).toBe('1::page');
    expect(viaName.targetId).toBe('1::page');
  });

  it('ne donne pas à un nouveau workspace le nom déjà pris par un alias', () => {
    expect(uniqueWorkspaceName('Front', workspaces)).toBe('Front 2');
  });
});
