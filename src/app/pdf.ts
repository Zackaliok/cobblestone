import { workspaceManager } from './store/DocStore';

// Build « legacy » : elle embarque les polyfills dont les WebKitGTK un peu
// anciennes des distributions Linux ont besoin. Chargée à la demande, à
// l'ouverture du premier PDF, pour ne pas alourdir le démarrage.
type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
export type PdfDocument = import('pdfjs-dist/legacy/build/pdf.mjs').PDFDocumentProxy;
export type PdfPage = import('pdfjs-dist/legacy/build/pdf.mjs').PDFPageProxy;

let pdfjs: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]).then(([module, worker]) => {
    module.GlobalWorkerOptions.workerSrc = worker.default;
    return module;
  });
  // Un échec (chunk introuvable…) n'est pas mémorisé : on retentera.
  pdfjs.catch(() => {
    pdfjs = null;
  });
  return pdfjs;
}

/** Dossier des données annexes de pdf.js, servies par le plugin Vite `pdfjsAssets`. */
function assetUrl(directory: string): string {
  return new URL(`pdfjs/${directory}/`, document.baseURI).href;
}

/**
 * Ouvre un PDF du workspace. Comme pour les images, on lit les octets via le
 * filesystem du workspace plutôt que par une URL : la lecture reste soumise au
 * même scope que les documents.
 */
export async function loadWorkspacePdf(
  workspaceId: string,
  path: string,
): Promise<{ document: PdfDocument; bytes: number; destroy: () => Promise<void> }> {
  const [module, data] = await Promise.all([
    loadPdfJs(),
    workspaceManager.readBinary(workspaceId, path),
  ]);
  const bytes = data.byteLength;

  const task = module.getDocument({
    // pdf.js transfère le tampon à son worker : on lui donne une copie.
    data: new Uint8Array(data),
    cMapUrl: assetUrl('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: assetUrl('standard_fonts'),
    wasmUrl: assetUrl('wasm'),
    iccUrl: assetUrl('iccs'),
    // Lecture seule : pas de formulaires XFA.
    enableXfa: false,
  });

  try {
    return { document: await task.promise, bytes, destroy: () => task.destroy() };
  } catch (error) {
    void task.destroy();
    throw error;
  }
}
