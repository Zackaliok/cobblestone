import Delimiter from '@editorjs/delimiter';
import type { ToolboxConfig, ToolboxConfigEntry } from '@editorjs/editorjs';
import Header from '@editorjs/header';
import InlineCode from '@editorjs/inline-code';
import List from '@editorjs/list';
import Marker from '@editorjs/marker';
import Quote from '@editorjs/quote';

import type { SearchableCommand } from '../../core/editor/slashCommands';
import { CalloutTool } from './CalloutTool';
import { ChecklistTool } from './ChecklistTool';
import { ImageTool, type ImageToolConfig } from './ImageTool';
import { MdxBlockTool } from './MdxBlockTool';
import { TableTool } from './TableTool';
import { TextColorTool } from './TextColorTool';
import { WikiLinkTool } from './WikiLinkTool';

/** Réglages d'un tool, tels qu'Editor.js les attend dans `tools`. */
export interface ToolSettings {
  class: unknown;
  inlineToolbar?: boolean;
  config?: object;
  /** Remplace les entrées que le tool propose dans les menus « / » et « + ». */
  toolbox?: ToolboxConfig;
}

/** Libellés des menus de `@editorjs/table`, livrés en anglais. */
const TABLE_MESSAGES = {
  Heading: 'En-tête',
  'With headings': 'Avec en-tête',
  'Without headings': 'Sans en-tête',
  'Add column to left': 'Insérer une colonne à gauche',
  'Add column to right': 'Insérer une colonne à droite',
  'Delete column': 'Supprimer la colonne',
  'Add row above': 'Insérer une ligne au-dessus',
  'Add row below': 'Insérer une ligne en dessous',
  'Delete row': 'Supprimer la ligne',
};

/** Le paragraphe est un tool interne d'Editor.js : on ne le renomme que par l'i18n. */
const PARAGRAPH_TITLE = 'Texte';

export const EDITOR_I18N = {
  messages: {
    ui: { popover: { Filter: 'Filtrer', 'Nothing found': 'Aucun résultat' } },
    toolNames: { Text: PARAGRAPH_TITLE },
    tools: { table: TABLE_MESSAGES },
  },
};

/** Niveaux de titre proposés, du `#` au `####` du Markdown. */
const HEADING_LEVELS = [1, 2, 3, 4];

const textIcon = (label: string): string => `<span class="block-text-icon">${label}</span>`;

const ICON_ORDERED_LIST =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24">' +
  '<path stroke="currentColor" stroke-linecap="round" stroke-width="2" d="M11 7h7M11 12h7M11 17h7"/>' +
  '<path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" ' +
  'd="M5.5 5.5 7 4.8v4.4M5.6 14.2c.3-.5.8-.8 1.4-.8.7 0 1.2.4 1.2 1 0 .9-1.4 1.6-2.6 3h2.7"/></svg>';

/** Icône du paragraphe dans le menu « / » (Editor.js garde la sienne dans « + »). */
const ICON_PARAGRAPH = textIcon('T');

/**
 * Tools du WYSIWYG. Les entrées de menu sont en français, et les titres et
 * les listes en proposent une par variante : « Titre 2 » ou « Liste
 * numérotée » s'insèrent en une fois, sans repasser par les réglages du bloc.
 */
export function editorTools(imageConfig?: ImageToolConfig): Record<string, ToolSettings> {
  return {
    header: {
      class: Header,
      inlineToolbar: true,
      config: { levels: HEADING_LEVELS, defaultLevel: 2 },
      toolbox: HEADING_LEVELS.map((level) => ({
        title: `Titre ${level}`,
        icon: textIcon(`H${level}`),
        data: { level },
      })),
    },
    list: {
      class: List,
      inlineToolbar: true,
      toolbox: [
        { title: 'Liste à puces', icon: List.toolbox.icon, data: { style: 'unordered' } },
        { title: 'Liste numérotée', icon: ICON_ORDERED_LIST, data: { style: 'ordered' } },
      ],
    },
    checklist: { class: ChecklistTool, inlineToolbar: true, toolbox: { title: 'Liste de tâches' } },
    quote: { class: Quote, inlineToolbar: true, toolbox: { title: 'Citation' } },
    delimiter: { class: Delimiter, toolbox: { title: 'Séparateur' } },
    image: { class: ImageTool, config: imageConfig },
    marker: { class: Marker },
    inlineCode: { class: InlineCode },
    textColor: { class: TextColorTool },
    // Après le lien natif d'Editor.js : ses règles de nettoyage de `<a>` remplacent les siennes.
    wikiLink: { class: WikiLinkTool },
    callout: { class: CalloutTool, inlineToolbar: true },
    table: { class: TableTool, inlineToolbar: true },
    mdx: { class: MdxBlockTool },
  };
}

/** Une entrée du menu « / ». */
export interface BlockCommand extends SearchableCommand {
  /** Nom du tool dans `editorTools()`. */
  tool: string;
  /** Donnée de départ du bloc, propre à l'entrée (niveau du titre, style de liste…). */
  data?: Record<string, unknown>;
  icon: string;
  /** Syntaxe Markdown équivalente, rappelée dans le menu. */
  markdown?: string;
}

/**
 * Mots-clés et syntaxe Markdown, par titre d'entrée. Les mots-clés gardent
 * les noms anglais d'Editor.js (`heading`, `checklist`…) et les balises HTML.
 */
const COMMAND_HINTS: Record<string, { keywords: string[]; markdown?: string }> = {
  [PARAGRAPH_TITLE]: { keywords: ['paragraphe', 'text', 'paragraph', 'p'] },
  'Titre 1': { keywords: ['h1', 'heading', 'title'], markdown: '#' },
  'Titre 2': { keywords: ['h2', 'heading', 'sous-titre'], markdown: '##' },
  'Titre 3': { keywords: ['h3', 'heading'], markdown: '###' },
  'Titre 4': { keywords: ['h4', 'heading'], markdown: '####' },
  'Liste à puces': { keywords: ['ul', 'list', 'bullet', 'puce'], markdown: '-' },
  'Liste numérotée': { keywords: ['ol', 'list', 'ordered', 'numbered', 'numéro'], markdown: '1.' },
  'Liste de tâches': { keywords: ['checklist', 'todo', 'task', 'tâche', 'case à cocher'], markdown: '[ ]' },
  Citation: { keywords: ['quote', 'blockquote'], markdown: '>' },
  Séparateur: { keywords: ['delimiter', 'divider', 'hr', 'ligne', 'séparation'], markdown: '---' },
  Image: { keywords: ['img', 'photo', 'picture'] },
  'Callout info': { keywords: ['callout', 'note', 'encadré', 'admonition'] },
  'Callout avertissement': { keywords: ['callout', 'warning', 'attention', 'encadré'] },
  'Callout danger': { keywords: ['callout', 'erreur', 'error', 'encadré'] },
  'Callout succès': { keywords: ['callout', 'success', 'ok', 'encadré'] },
  Tableau: { keywords: ['table', 'grille'] },
  'MDX brut': { keywords: ['mdx', 'jsx', 'html', 'raw', 'composant'] },
  Accordéon: { keywords: ['accordion', 'details', 'replier', 'déplier'] },
  'Bloc de code': { keywords: ['code', 'pre', 'snippet', 'fence'], markdown: '```' },
  'Diagramme Mermaid': { keywords: ['mermaid', 'diagram', 'schéma', 'graphe', 'flowchart'] },
};

/**
 * Entrées du menu « / » : les mêmes que celles du menu « + » d'Editor.js, dans
 * le même ordre, paragraphe en tête.
 */
export function blockCommands(tools: Record<string, ToolSettings>): BlockCommand[] {
  const commands: BlockCommand[] = [
    { tool: 'paragraph', title: PARAGRAPH_TITLE, icon: ICON_PARAGRAPH, ...COMMAND_HINTS[PARAGRAPH_TITLE] },
  ];

  for (const [tool, settings] of Object.entries(tools)) {
    for (const entry of toolboxEntries(settings)) {
      if (!entry.title) continue;
      commands.push({
        tool,
        title: entry.title,
        icon: entry.icon ?? '',
        data: entry.data as Record<string, unknown> | undefined,
        ...COMMAND_HINTS[entry.title],
      });
    }
  }
  return commands;
}

/**
 * Entrées d'un tool, combinées comme le fait Editor.js (`BlockToolAdapter.toolbox`) :
 * les réglages complètent l'entrée du tool ; un tableau d'un côté seulement
 * remplace l'autre.
 */
function toolboxEntries(settings: ToolSettings): ToolboxConfigEntry[] {
  const own = (settings.class as { toolbox?: ToolboxConfig }).toolbox;
  const custom = settings.toolbox;
  if (!own) return [];
  if (!custom) return Array.isArray(own) ? own : [own];
  if (Array.isArray(custom)) {
    return Array.isArray(own) ? custom.map((entry, index) => ({ ...own[index], ...entry })) : custom;
  }
  return Array.isArray(own) ? [custom] : [{ ...own, ...custom }];
}
