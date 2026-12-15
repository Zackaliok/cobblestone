import { describe, expect, it } from 'vitest';

import {
  closedWikiLinkBeforeCaret,
  completeWikiLink,
  filterWikiLinkTargets,
  wikiLinkQuery,
} from './wikiLinks';

describe('wikiLinkQuery', () => {
  it('rend la saisie depuis le dernier `[[` ouvert', () => {
    expect(wikiLinkQuery('Voir [[')).toBe('');
    expect(wikiLinkQuery('Voir [[pa')).toBe('pa');
    expect(wikiLinkQuery('[[a]] [[b')).toBe('b');
  });

  it('ignore un lien fermé ou une autre ligne', () => {
    expect(wikiLinkQuery('[[a]] suite')).toBeNull();
    expect(wikiLinkQuery('[[a\nb')).toBeNull();
    expect(wikiLinkQuery('rien')).toBeNull();
  });
});

describe('closedWikiLinkBeforeCaret', () => {
  it('repère un lien que l’on vient de fermer', () => {
    expect(closedWikiLinkBeforeCaret('Voir [[page|Ma page]]')).toEqual({ start: 5, raw: 'page|Ma page' });
  });

  it('ignore un lien vide ou non fermé', () => {
    expect(closedWikiLinkBeforeCaret('[[ ]]')).toBeNull();
    expect(closedWikiLinkBeforeCaret('[[page]')).toBeNull();
    expect(closedWikiLinkBeforeCaret('[[page]] après')).toBeNull();
  });
});

describe('completeWikiLink', () => {
  it('garde un libellé déjà tapé', () => {
    expect(completeWikiLink('pa', 'dossier/page')).toBe('dossier/page');
    expect(completeWikiLink('pa|Ma page', 'dossier/page')).toBe('dossier/page|Ma page');
  });
});

describe('filterWikiLinkTargets', () => {
  const targets = ['index', 'idees/graphe', 'reunions/kickoff', 'Projet:architecture', 'graphe-old'];

  it('met en tête les pages dont le nom commence par la saisie', () => {
    expect(filterWikiLinkTargets(targets, 'gra')).toEqual(['idees/graphe', 'graphe-old']);
    expect(filterWikiLinkTargets(targets, 'arch')).toEqual(['Projet:architecture']);
  });

  it('filtre sur la cible seulement', () => {
    expect(filterWikiLinkTargets(targets, 'kick|Notes')).toEqual(['reunions/kickoff']);
  });

  it('propose tout sans saisie, dans la limite', () => {
    expect(filterWikiLinkTargets(targets, '', 3)).toEqual(['index', 'idees/graphe', 'reunions/kickoff']);
  });
});
