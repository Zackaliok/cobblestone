import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { loadPdfJs, loadWorkspacePdf, type PdfDocument } from '../pdf';
import { useDocStore } from '../store/DocStore';
import { formatBytes } from './ImageViewer';

interface PageSize {
  width: number;
  height: number;
}

type PdfState =
  | { status: 'loading' }
  | { status: 'ready'; document: PdfDocument; bytes: number; sizes: PageSize[] }
  | { status: 'error'; message: string };

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.25;
/** Marge autour des pages, en pixels CSS : doit suivre `.pdf-viewer__pages`. */
const STAGE_PADDING = 24;

/**
 * Lecteur de PDF en lecture seule : pages les unes sous les autres, défilement
 * continu, navigation page par page au clavier (← →, Page ↑ / Page ↓, Début /
 * Fin). Les pages ne sont dessinées que lorsqu'elles approchent de l'écran, et
 * effacées quand elles s'en éloignent : un PDF de plusieurs centaines de pages
 * ne garde ainsi en mémoire que quelques canvas.
 */
export function PdfViewer() {
  const viewedFile = useDocStore((state) => state.viewedFile);
  const closeViewedFile = useDocStore((state) => state.closeViewedFile);

  const [pdf, setPdf] = useState<PdfState>({ status: 'loading' });
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [stageWidth, setStageWidth] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');

  const stageRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);

  const workspaceId = viewedFile?.workspaceId ?? null;
  const path = viewedFile?.path ?? null;

  useEffect(() => {
    if (!workspaceId || !path) return;

    let cancelled = false;
    let destroy: (() => Promise<void>) | null = null;

    (async () => {
      const loaded = await loadWorkspacePdf(workspaceId, path);
      if (cancelled) {
        void loaded.destroy();
        return;
      }
      destroy = loaded.destroy;
      const { document, bytes } = loaded;
      // Dimensions de toutes les pages dès l'ouverture : la hauteur totale du
      // défilement est juste avant même que les pages soient dessinées.
      const sizes = await Promise.all(
        Array.from({ length: document.numPages }, async (_, index) => {
          const viewport = (await document.getPage(index + 1)).getViewport({ scale: 1 });
          return { width: viewport.width, height: viewport.height };
        }),
      );
      if (!cancelled) setPdf({ status: 'ready', document, bytes, sizes });
    })().catch((error: unknown) => {
      if (!cancelled) setPdf({ status: 'error', message: describePdfError(error) });
    });

    return () => {
      cancelled = true;
      void destroy?.();
    };
  }, [workspaceId, path]);

  // Largeur disponible, pour l'ajustement à la fenêtre.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(() => setStageWidth(stage.clientWidth));
    observer.observe(stage);
    setStageWidth(stage.clientWidth);
    return () => observer.disconnect();
  }, []);

  // Le focus sur la zone de défilement : ↑ ↓ et la molette marchent d'emblée.
  useEffect(() => {
    stageRef.current?.focus({ preventScroll: true });
  }, []);

  const sizes = pdf.status === 'ready' ? pdf.sizes : [];
  const pageCount = sizes.length;
  const widest = Math.max(1, ...sizes.map((size) => size.width));
  const fitScale = Math.max(MIN_ZOOM, (stageWidth - STAGE_PADDING * 2) / widest);
  const scale = zoom === 'fit' ? Math.min(fitScale, MAX_ZOOM) : zoom;

  const goToPage = useCallback(
    (page: number) => {
      if (pageCount === 0) return;
      const target = Math.min(Math.max(1, page), pageCount);
      const stage = stageRef.current;
      const element = pageRefs.current[target - 1];
      if (stage && element) stage.scrollTop = element.offsetTop - STAGE_PADDING / 2;
      setCurrentPage(target);
    },
    [pageCount],
  );

  // Page courante : la dernière dont le haut a dépassé le tiers de l'écran.
  const onScroll = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || pageCount === 0) return;
    const threshold = stage.scrollTop + stage.clientHeight / 3;
    let page = 1;
    for (let index = 0; index < pageCount; index++) {
      const element = pageRefs.current[index];
      if (element && element.offsetTop <= threshold) page = index + 1;
      else break;
    }
    setCurrentPage(page);
  }, [pageCount]);

  useEffect(() => setPageInput(String(currentPage)), [currentPage]);

  // Changer de zoom garde la page courante à l'écran.
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  useLayoutEffect(() => {
    goToPage(currentPageRef.current);
  }, [scale, goToPage]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;

      const current = currentPageRef.current;
      const target =
        event.key === 'ArrowRight' || event.key === 'PageDown'
          ? current + 1
          : event.key === 'ArrowLeft' || event.key === 'PageUp'
            ? current - 1
            : event.key === 'Home'
              ? 1
              : event.key === 'End'
                ? Number.POSITIVE_INFINITY
                : null;
      if (target === null) return;

      event.preventDefault();
      goToPage(target);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToPage]);

  const zoomBy = (factor: number) =>
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(scale * factor * 100) / 100)));

  if (!viewedFile) return null;

  return (
    <div className="pdf-viewer">
      <div
        ref={stageRef}
        className="pdf-viewer__stage"
        tabIndex={0}
        onScroll={onScroll}
        aria-label={`PDF ${viewedFile.path}`}
      >
        {pdf.status === 'loading' && <p className="pdf-viewer__message">Chargement du PDF…</p>}
        {pdf.status === 'error' && (
          <p className="pdf-viewer__message pdf-viewer__message--error">
            Impossible d'afficher le PDF : {pdf.message}
          </p>
        )}
        {pdf.status === 'ready' && (
          <div className="pdf-viewer__pages">
            {pdf.sizes.map((size, index) => (
              <PdfPageView
                key={index}
                document={pdf.document}
                pageNumber={index + 1}
                size={size}
                scale={scale}
                root={stageRef}
                elementRef={(element) => {
                  pageRefs.current[index] = element;
                }}
              />
            ))}
          </div>
        )}
      </div>

      <footer className="image-viewer__status">
        <span className="image-viewer__path" title={viewedFile.path}>
          {viewedFile.path}
        </span>
        {pageCount > 0 && (
          <form
            className="pdf-viewer__page-nav"
            onSubmit={(event) => {
              event.preventDefault();
              const page = Number.parseInt(pageInput, 10);
              if (Number.isFinite(page)) goToPage(page);
              else setPageInput(String(currentPage));
            }}
          >
            <button
              type="button"
              className="image-viewer__toggle"
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              aria-label="Page précédente"
            >
              ‹
            </button>
            <label>
              Page{' '}
              <input
                className="pdf-viewer__page-input"
                value={pageInput}
                inputMode="numeric"
                onChange={(event) => setPageInput(event.target.value)}
                onBlur={() => setPageInput(String(currentPage))}
                aria-label="Numéro de page"
              />{' '}
              / {pageCount}
            </label>
            <button
              type="button"
              className="image-viewer__toggle"
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage >= pageCount}
              aria-label="Page suivante"
            >
              ›
            </button>
          </form>
        )}
        {pdf.status === 'ready' && (
          <span className="pdf-viewer__zoom">
            <button
              type="button"
              className="image-viewer__toggle"
              onClick={() => zoomBy(1 / ZOOM_STEP)}
              disabled={scale <= MIN_ZOOM}
              aria-label="Dézoomer"
            >
              −
            </button>
            <span>{Math.round(scale * 100)} %</span>
            <button
              type="button"
              className="image-viewer__toggle"
              onClick={() => zoomBy(ZOOM_STEP)}
              disabled={scale >= MAX_ZOOM}
              aria-label="Zoomer"
            >
              +
            </button>
            <button
              type="button"
              className="image-viewer__toggle"
              onClick={() => setZoom('fit')}
              disabled={zoom === 'fit'}
            >
              Ajuster
            </button>
          </span>
        )}
        {pdf.status === 'ready' && <span>{formatBytes(pdf.bytes)}</span>}
        <button type="button" className="image-viewer__toggle" onClick={closeViewedFile}>
          Fermer
        </button>
      </footer>
    </div>
  );
}

/**
 * Une page : un emplacement à la bonne taille, dessiné (canvas + calque de
 * texte sélectionnable) seulement à l'approche de l'écran.
 */
function PdfPageView({
  document,
  pageNumber,
  size,
  scale,
  root,
  elementRef,
}: {
  document: PdfDocument;
  pageNumber: number;
  size: PageSize;
  scale: number;
  root: React.RefObject<HTMLDivElement>;
  elementRef: (element: HTMLDivElement | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => setVisible(entries.some((entry) => entry.isIntersecting)),
      // Une hauteur d'écran d'avance, au-dessus comme en dessous.
      { root: root.current, rootMargin: '100% 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const text = textRef.current;
    if (!canvas || !text) return;

    const clear = () => {
      // Libère la mémoire du canvas : une largeur nulle vide son tampon.
      canvas.width = 0;
      canvas.height = 0;
      text.replaceChildren();
    };
    if (!visible) {
      clear();
      return;
    }

    let cancelled = false;
    let cancelRender: (() => void) | null = null;

    (async () => {
      const [pdfjs, page] = await Promise.all([loadPdfJs(), document.getPage(pageNumber)]);
      if (cancelled) return;

      const viewport = page.getViewport({ scale });
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);

      const render = page.render({
        canvas,
        viewport,
        transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
      });
      const textLayer = new pdfjs.TextLayer({
        textContentSource: page.streamTextContent(),
        container: text,
        viewport,
      });
      cancelRender = () => {
        render.cancel();
        textLayer.cancel();
      };

      text.replaceChildren();
      await Promise.all([render.promise, textLayer.render()]);
      if (!cancelled) setError(null);
    })().catch((reason: unknown) => {
      if (cancelled || isCancellation(reason)) return;
      setError(describePdfError(reason));
    });

    return () => {
      cancelled = true;
      cancelRender?.();
      clear();
    };
  }, [document, pageNumber, scale, visible]);

  const width = Math.floor(size.width * scale);
  const height = Math.floor(size.height * scale);

  return (
    <div
      ref={(element) => {
        containerRef.current = element;
        elementRef(element);
      }}
      className="pdf-viewer__page"
      data-page-number={pageNumber}
      style={{ width, height, '--total-scale-factor': scale } as CSSProperties}
    >
      <canvas ref={canvasRef} style={{ width, height }} aria-label={`Page ${pageNumber}`} />
      <div ref={textRef} className="textLayer" />
      {error && <p className="pdf-viewer__page-error">Page {pageNumber} illisible : {error}</p>}
    </div>
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

function isCancellation(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'RenderingCancelledException' || error.name === 'AbortException')
  );
}

function describePdfError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'PasswordException') return 'le document est protégé par un mot de passe';
    if (error.name === 'InvalidPDFException') return "le fichier n'est pas un PDF valide";
    return error.message;
  }
  return String(error);
}
