import { describe, expect, it } from 'vitest';

import { activeSlashQuery, rankCommands, type SearchableCommand } from './slashCommands';

describe('activeSlashQuery', () => {
  it('lit la recherche tapée après le `/` en tête de bloc', () => {
    expect(activeSlashQuery('/')).toBe('');
    expect(activeSlashQuery('/check')).toBe('check');
    expect(activeSlashQuery('/titre 2')).toBe('titre 2');
    expect(activeSlashQuery('/titre 2')).toBe('titre 2');
  });

  it('ignore un `/` au milieu du texte, un chemin ou un `/` suivi d’une espace', () => {
    expect(activeSlashQuery('')).toBeNull();
    expect(activeSlashQuery('et/ou')).toBeNull();
    expect(activeSlashQuery(' /check')).toBeNull();
    expect(activeSlashQuery('/usr/bin')).toBeNull();
    expect(activeSlashQuery('/ ')).toBeNull();
    expect(activeSlashQuery('/ ')).toBeNull();
  });

  it('referme le menu quand la saisie devient une phrase', () => {
    expect(activeSlashQuery(`/${'a'.repeat(41)}`)).toBeNull();
  });
});

const COMMANDS: SearchableCommand[] = [
  { title: 'Texte', keywords: ['paragraphe', 'text'] },
  { title: 'Titre 1', keywords: ['h1', 'heading'] },
  { title: 'Titre 2', keywords: ['h2', 'heading'] },
  { title: 'Liste à puces', keywords: ['list', 'ul'] },
  { title: 'Liste numérotée', keywords: ['list', 'ol'] },
  { title: 'Liste de tâches', keywords: ['checklist', 'todo'] },
  { title: 'Tableau', keywords: ['table'] },
  { title: 'MDX brut', keywords: ['mdx', 'jsx'] },
  { title: 'Bloc de code', keywords: ['code'] },
];

const titles = (query: string) => rankCommands(COMMANDS, query).map((command) => command.title);

describe('rankCommands', () => {
  it('rend toutes les commandes, dans l’ordre, sans recherche', () => {
    expect(titles('')).toEqual(COMMANDS.map((command) => command.title));
    expect(titles('  ')).toEqual(COMMANDS.map((command) => command.title));
  });

  it('met en tête le titre ou le mot-clé exact', () => {
    expect(titles('checklist')).toEqual(['Liste de tâches']);
    expect(titles('h2')[0]).toBe('Titre 2');
    expect(titles('titre 2')[0]).toBe('Titre 2');
  });

  it('classe les débuts de titre avant les débuts de mot-clé, puis les mots du titre', () => {
    // « Tableau » commence par « ta » ; « tâches » n'est qu'un mot du titre.
    expect(titles('ta')).toEqual(['Tableau', 'Liste de tâches']);
    // Mot-clé exact, puis début de mot-clé.
    expect(titles('code')).toEqual(['Bloc de code']);
    expect(titles('list')).toEqual(['Liste à puces', 'Liste numérotée', 'Liste de tâches']);
  });

  it('garde l’ordre d’origine à pertinence égale', () => {
    expect(titles('titre')).toEqual(['Titre 1', 'Titre 2']);
    expect(titles('heading')).toEqual(['Titre 1', 'Titre 2']);
  });

  it('ignore la casse et les accents', () => {
    expect(titles('TACHE')).toEqual(['Liste de tâches']);
    expect(titles('numerotee')).toEqual(['Liste numérotée']);
  });

  it('cherche aussi au milieu des titres et des mots-clés', () => {
    expect(titles('brut')).toEqual(['MDX brut']);
    expect(titles('do')).toEqual(['Liste de tâches']);
    expect(titles('xyz')).toEqual([]);
  });
});
