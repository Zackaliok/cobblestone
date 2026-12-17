import { lazy, Suspense, useEffect } from 'react';

import { isPdfFile } from '../core/filesystem/FileSystem';
import { BottomPanel } from './components/BottomPanel';
import { ConflictBanner } from './components/ConflictBanner';
import { CrashNotice } from './components/CrashNotice';
import { Editor } from './components/Editor';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HistoryPanel } from './components/HistoryPanel';
import { ImageViewer } from './components/ImageViewer';
import { PdfViewer } from './components/PdfViewer';
import { RecoveryNotice } from './components/RecoveryNotice';
import { SearchBar } from './components/SearchBar';
import { Sidebar } from './components/Sidebar';
import { UpdateNotice } from './components/UpdateNotice';
import { WorkspaceTabs } from './components/WorkspaceTabs';
import { homeShortcutLabel, isHomeShortcut } from './homepage';
import { useActiveWorkspace, useIsDirty } from './hooks/useWorkspace';
import { isLinuxDesktop } from './platform';
import { useDocStore, type EditorView } from './store/DocStore';
import { restoreZoom, useZoomStore } from './store/ZoomStore';
import { restoreContentWidth } from './contentWidth';
import { restoreInlineCodeTheme } from './inlineCodeTheme';
import { isTextField, runUndoHandlers, undoShortcut } from './undo';
import { zoomShortcut } from './zoom';

// Ces deux vues portent les grosses dépendances — le compilateur MDX pour
// l'aperçu, d3-force pour le graphe. Les charger à la demande évite de payer
// leur coût au démarrage, alors qu'on ouvre l'application sur l'éditeur.
const Preview = lazy(() =>
  import('./components/Preview').then((module) => ({ default: module.Preview })),
);
const GraphView = lazy(() =>
  import('./components/GraphView').then((module) => ({ default: module.GraphView })),
);

export function App() {
  const ready = useDocStore((state) => state.ready);
  const initialize = useDocStore((state) => state.initialize);
  const save = useDocStore((state) => state.save);
  const checkExternalChanges = useDocStore((state) => state.checkExternalChanges);
  const view = useDocStore((state) => state.view);
  const status = useDocStore((state) => state.status);
  const setStatus = useDocStore((state) => state.setStatus);
  const open = useDocStore((state) => state.open);
  const viewedFile = useDocStore((state) => state.viewedFile);
  const dirty = useIsDirty();
  const workspace = useActiveWorkspace();
  const openHomepage = useDocStore((state) => state.openHomepage);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  // Ctrl+S / Cmd+S : le réflexe de tout le monde, y compris dans un éditeur
  // qui pourrait sauvegarder tout seul. En phase de capture : les blocs MDX
  // (tableaux, JSX…) et les champs d'image arrêtent la propagation des touches,
  // le raccourci doit passer quand même.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [save]);

  // Ctrl+Maj+H / Cmd+Maj+H : retour à la page d'accueil (#73). En phase de
  // capture, pour la même raison que Ctrl+S.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isHomeShortcut(event) || event.isComposing) return;
      event.preventDefault();
      void openHomepage();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [openHomepage]);

  // Comme dans un IDE : en revenant sur la fenêtre, on vérifie que le fichier
  // ouvert n'a pas été modifié entre-temps par un autre outil.
  useEffect(() => {
    const onFocus = () => void checkExternalChanges();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') onFocus();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [checkExternalChanges]);

  // Zoom façon navigateur. En phase de capture : les blocs MDX de l'éditeur
  // arrêtent la propagation des touches, le raccourci doit passer quand même.
  useEffect(() => {
    restoreZoom();
    restoreInlineCodeTheme();
    restoreContentWidth();

    const onKeyDown = (event: KeyboardEvent) => {
      const action = zoomShortcut(event);
      if (!action) return;
      event.preventDefault();
      const zoom = useZoomStore.getState();
      if (action === 'in') zoom.zoomIn();
      else if (action === 'out') zoom.zoomOut();
      else zoom.reset();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Annuler / rétablir : l'application traite d'abord ce que l'historique
  // natif ignore (collage dans le WYSIWYG) ; sinon, sous Linux, elle relaie le
  // raccourci à l'historique natif, auquel WebKitGTK n'associe aucun raccourci
  // (voir `undo.ts`). En phase de capture, pour la même raison que le zoom.
  useEffect(() => {
    const relayToNative = isLinuxDesktop();

    const onKeyDown = (event: KeyboardEvent) => {
      // Cmd+Z sous macOS : seule l'annulation propre à l'application est concernée.
      const action = undoShortcut({
        ctrlKey: event.ctrlKey || event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        key: event.key,
      });
      if (!action || event.isComposing || !isTextField(event.target)) return;
      if (runUndoHandlers(action)) {
        event.preventDefault();
        return;
      }
      if (!relayToNative || !event.ctrlKey) return;
      event.preventDefault();
      document.execCommand(action);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Le message de statut s'efface tout seul, sauf s'il s'agit d'une erreur.
  useEffect(() => {
    if (!status || status.tone === 'error') return;
    const timer = window.setTimeout(() => setStatus(null), 4000);
    return () => window.clearTimeout(timer);
  }, [status, setStatus]);

  if (!ready) {
    return (
      <div className="boot">
        <p>Chargement des workspaces…</p>
      </div>
    );
  }

  const historyAvailable = Boolean(workspace?.gitRoot);

  return (
    <div className="app">
      <header className="app__header">
        <HomeButton />
        <WorkspaceTabs />
      </header>

      <div className="app__body">
        <div className="app__sidebar">
          <SearchBar />
          <Sidebar />
        </div>

        <main className="app__main">
          <div className="app__toolbar">
            <nav className="view-tabs" aria-label="Mode d'affichage">
              <ViewTab id="wysiwyg" label="WYSIWYG" />
              <ViewTab id="source" label="Source" />
              <ViewTab id="preview" label="Aperçu" />
              <ViewTab id="graph" label="Graph" />
              {historyAvailable && <ViewTab id="history" label="Historique" />}
            </nav>

            <div className="app__toolbar-right">
              {open && (
                <span className="app__path" title={open.path}>
                  {open.path}
                  {dirty && <span className="app__dirty" title="Modifications non enregistrées" />}
                </span>
              )}
              <button
                type="button"
                className="button button--primary"
                onClick={() => void save()}
                disabled={!dirty}
              >
                Enregistrer
              </button>
            </div>
          </div>

          <ConflictBanner />

          <div className="app__view">
            <ErrorBoundary
              scope="view"
              resetKey={`${view}:${open?.workspaceId}:${open?.path}:${viewedFile?.path}`}
            >
              {viewedFile ? (
                // Clé par fichier : en changer repart de l'ajustement à la fenêtre.
                isPdfFile(viewedFile.path) ? (
                  <PdfViewer key={`${viewedFile.workspaceId}::${viewedFile.path}`} />
                ) : (
                  <ImageViewer key={`${viewedFile.workspaceId}::${viewedFile.path}`} />
                )
              ) : (
                <Suspense fallback={<div className="boot">Chargement de la vue…</div>}>
                  {view === 'wysiwyg' && <Editor mode="wysiwyg" />}
                  {view === 'source' && <Editor mode="source" />}
                  {view === 'preview' && <Preview />}
                  {view === 'graph' && <GraphView />}
                  {view === 'history' && <HistoryPanel />}
                </Suspense>
              )}
            </ErrorBoundary>
          </div>
        </main>
      </div>

      <BottomPanel />

      <UpdateNotice />
      <RecoveryNotice />
      <CrashNotice />

      {status && (
        <div className={`toast toast--${status.tone}`} role="status">
          {status.text}
          <button type="button" onClick={() => setStatus(null)} aria-label="Fermer">
            ×
          </button>
        </div>
      )}
    </div>
  );
}

/** Accès rapide à la page d'accueil, en haut à gauche (#73). */
function HomeButton() {
  const openHomepage = useDocStore((state) => state.openHomepage);
  const homepage = useDocStore((state) => state.homepage);
  // Surligné quand la page d'accueil est affichée : sa note, ou l'écran vide
  // lorsqu'aucune n'est liée.
  const active = useDocStore((state) =>
    state.viewedFile
      ? false
      : state.homepage
        ? state.open?.workspaceId === state.homepage.workspaceId &&
          state.open.path === state.homepage.path
        : state.open === null,
  );
  const label = `Page d'accueil (${homeShortcutLabel()})`;

  return (
    <button
      type="button"
      className={active ? 'home-button is-active' : 'home-button'}
      onClick={() => void openHomepage()}
      title={homepage ? `${label} : ${homepage.path}` : label}
      aria-label="Page d'accueil"
      aria-current={active ? 'page' : undefined}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2 7.5 8 2.5l6 5" />
        <path d="M3.5 6.5v7h3.5v-4h2v4h3.5v-7" />
      </svg>
    </button>
  );
}

function ViewTab({ id, label }: { id: EditorView; label: string }) {
  // Pendant l'affichage d'une image ou d'un PDF, aucun onglet n'est actif : en
  // cliquer un ferme le fichier et revient au document.
  const active = useDocStore((state) => state.view === id && !state.viewedFile);
  const setView = useDocStore((state) => state.setView);

  return (
    <button
      type="button"
      className={active ? 'is-active' : ''}
      onClick={() => setView(id)}
      aria-current={active}
    >
      {label}
    </button>
  );
}
