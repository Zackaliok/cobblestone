import EditorJS, { type EditorConfig, type OutputData } from '@editorjs/editorjs';
import { useEffect, useRef, useState } from 'react';

import {
  blocksToMdx,
  mdxToBlocks,
  type EditorBlock,
} from '../../core/parser/MDXEditorConverter';
import { extractWikiLinks, parseFrontmatter, serializeDocument } from '../../core/parser/MDXParser';
import { markdownFormat } from '../../core/parser/textColor';
import { resolveImagePath } from '../../core/filesystem/FileSystem';
import type { ImageToolConfig } from '../editor/ImageTool';
import { installInlineShortcuts } from '../editor/inlineShortcuts';
import { installMarkdownShortcuts } from '../editor/markdownShortcuts';
import { installPasteUndo } from '../editor/pasteUndo';
import { blockCommands, EDITOR_I18N, editorTools } from '../editor/tools';
import { installWikiLinkCaretFix, wikiLinkElement } from '../editor/WikiLinkTool';
import { homeShortcutLabel } from '../homepage';
import { EmojiAutocomplete } from './EmojiAutocomplete';
import { useDocStore } from '../store/DocStore';
import { FrontmatterPanel } from './FrontmatterPanel';
import { SlashCommandMenu } from './SlashCommandMenu';
import { SourceEditor } from './SourceEditor';
import { WikiLinkAutocomplete } from './WikiLinkAutocomplete';

const SYNC_DELAY_MS = 300;

/** Entrées du menu « / » : elles ne dépendent pas du document ouvert. */
const BLOCK_COMMANDS = blockCommands(editorTools());

/**
 * Éditeur double mode.
 *
 * En WYSIWYG, seul le *corps* du document passe par Editor.js : le frontmatter
 * est édité à part et réattaché à chaque synchronisation. Le faire transiter
 * par les blocs le transformerait en paragraphes et détruirait le YAML.
 */
export function Editor({ mode }: { mode: 'wysiwyg' | 'source' }) {
  // Un rechargement depuis le disque reconstruit tout l'éditeur, panneau
  // Propriétés compris : tous deux ne lisent le brouillon qu'au montage.
  const revision = useDocStore((state) => state.revision);

  if (mode === 'source') return <SourceEditor />;
  return <WysiwygEditor key={revision} />;
}

function WysiwygEditor() {
  const open = useDocStore((state) => state.open);
  const setDraft = useDocStore((state) => state.setDraft);

  const holderRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<EditorJS | null>(null);
  const timerRef = useRef<number | null>(null);

  const documentKey = open ? `${open.workspaceId}::${open.path}` : null;
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder || !documentKey) return;

    // Le brouillon est lu au montage seulement : ensuite, c'est Editor.js qui
    // fait autorité sur le corps du document, pas l'inverse.
    const initial = useDocStore.getState().draft;

    // Chaque montage reçoit son propre conteneur. `destroy()` étant asynchrone,
    // un nettoyage qui viderait le hôte partagé s'exécuterait *après* le
    // remontage de StrictMode et effacerait l'éditeur qui vient d'être créé.
    const container = document.createElement('div');
    holder.append(container);

    // Les chemins d'image sont relatifs à la note : l'éditeur étant reconstruit
    // à chaque changement de document, la note courante est figée ici.
    const note = useDocStore.getState().open;
    const imageConfig: ImageToolConfig = {
      resolve: (src) => {
        const path = note ? resolveImagePath(note.path, src) : null;
        return note && path ? { workspaceId: note.workspaceId, path } : null;
      },
    };

    const editor = new EditorJS({
      holder: container,
      autofocus: false,
      placeholder: 'Écrivez, ou tapez « / » pour insérer un bloc…',
      tools: editorTools(imageConfig) as EditorConfig['tools'],
      i18n: EDITOR_I18N,
      data: toEditorData(initial),
      onChange: () => scheduleSync(),
    });

    editorRef.current = editor;
    const removeShortcuts = installMarkdownShortcuts(holder, () => editorRef.current);
    const removeInlineShortcuts = installInlineShortcuts(holder);
    const removePasteUndo = installPasteUndo(holder, () => editorRef.current);
    const removeWikiLinkCaretFix = installWikiLinkCaretFix(holder);

    // Un clic sur une pastille de wiki-link ouvre la page, comme dans l'aperçu.
    // Une synchronisation en attente passe d'abord : un lien tout juste inséré
    // doit figurer dans le brouillon que l'on quitte.
    const onClick = (event: MouseEvent) => {
      const chip = wikiLinkElement(event.target);
      if (!chip || !note) return;
      event.preventDefault();
      const [link] = extractWikiLinks(`[[${chip.dataset.wiki ?? ''}]]`);
      if (!link) return;
      const pending = timerRef.current ? syncNow() : Promise.resolve();
      void pending.then(() => useDocStore.getState().followLink(link, note.workspaceId));
    };
    holder.addEventListener('click', onClick);

    return () => {
      holder.removeEventListener('click', onClick);
      removeShortcuts();
      removeInlineShortcuts();
      removePasteUndo();
      removeWikiLinkCaretFix();
      if (timerRef.current) window.clearTimeout(timerRef.current);
      void editor.isReady
        .then(() => editor.destroy())
        .catch(() => {
          // L'éditeur peut être détruit avant d'être prêt si l'on change vite
          // de document : rien d'utile à remonter ici.
        })
        .finally(() => {
          container.remove();
        });
      editorRef.current = null;
    };
    // Changer de document reconstruit l'éditeur : plus fiable qu'un `render()`
    // partiel, qui laisse parfois des blocs fantômes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentKey]);

  function scheduleSync() {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void syncNow(), SYNC_DELAY_MS);
  }

  /** Recopie le contenu d'Editor.js dans le brouillon, sans attendre. */
  function syncNow(): Promise<void> {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    const editor = editorRef.current;
    if (!editor) return Promise.resolve();

    return editor
      .save()
      .then((output: OutputData) => {
        // Le frontmatter est relu à chaud : le panneau Propriétés peut avoir
        // été modifié pendant la frappe.
        const { frontmatter } = parseFrontmatter(useDocStore.getState().draft);
        // Les couleurs de texte s'écrivent en JSX dans un `.mdx`, en HTML dans un `.md`.
        const format = markdownFormat(useDocStore.getState().open?.path);
        const body = blocksToMdx(output.blocks as unknown as EditorBlock[], format);
        setDraft(serializeDocument(frontmatter, body));
        setFailure(null);
      })
      .catch((error: unknown) => {
        setFailure(error instanceof Error ? error.message : String(error));
      });
  }

  if (!open) return <EmptyState />;

  return (
    <div className="editor">
      <FrontmatterPanel />
      {failure && <p className="editor__error">Synchronisation impossible : {failure}</p>}
      <div className="editor__surface" ref={holderRef} />
      <EmojiAutocomplete surfaceRef={holderRef} />
      <WikiLinkAutocomplete surfaceRef={holderRef} />
      <SlashCommandMenu surfaceRef={holderRef} editorRef={editorRef} commands={BLOCK_COMMANDS} />
    </div>
  );
}

function toEditorData(raw: string): OutputData {
  const { content } = parseFrontmatter(raw);
  const blocks = mdxToBlocks(content);
  return { blocks: blocks as unknown as OutputData['blocks'] };
}

export function EmptyState() {
  const hasHomepage = useDocStore((state) => state.homepage !== null);

  return (
    <div className="empty-state">
      <h2>Aucun document ouvert</h2>
      <p>Choisissez un fichier dans la barre latérale, ou créez-en un nouveau.</p>
      {!hasHomepage && (
        <p>
          Pour retrouver une note dès le lancement, survolez-la dans la barre latérale et cliquez
          sur ⌂ : elle deviendra votre page d'accueil ({homeShortcutLabel()}).
        </p>
      )}
    </div>
  );
}
