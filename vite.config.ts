import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, normalize, sep } from 'node:path';

import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Données annexes de pdf.js (polices standard, CMaps, décodeurs wasm, profils
 * ICC), servies sous `/pdfjs/` : pdf.js les télécharge à la demande, par
 * dossier, et ne sait pas les trouver dans le bundle. Elles ne sont lues que
 * pour les PDF qui en ont besoin (polices non embarquées, texte CJK, images
 * JPEG 2000 / JBIG2…).
 */
const PDFJS_ASSET_DIRECTORIES = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];

function pdfjsAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('pdfjs-dist/package.json'));
  const files = PDFJS_ASSET_DIRECTORIES.flatMap((directory) =>
    readdirSync(join(root, directory))
      // Le moteur de scripts (quickjs) n'est jamais utilisé : le lecteur est
      // en lecture seule et n'exécute pas le JavaScript des PDF.
      .filter((name) => !name.startsWith('quickjs') && statSync(join(root, directory, name)).isFile())
      .map((name) => `${directory}/${name}`),
  );

  return {
    name: 'cobblestone:pdfjs-assets',

    configureServer(server) {
      server.middlewares.use('/pdfjs/', (request, response, next) => {
        const relative = normalize(decodeURIComponent((request.url ?? '').split('?')[0]!.slice(1)));
        if (!files.includes(relative.split(sep).join('/'))) return next();
        if (relative.endsWith('.wasm')) response.setHeader('Content-Type', 'application/wasm');
        createReadStream(join(root, relative)).pipe(response);
      });
    },

    generateBundle() {
      for (const file of files) {
        this.emitFile({ type: 'asset', fileName: `pdfjs/${file}`, source: readFileSync(join(root, file)) });
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), pdfjsAssets()],

  // Ne pas effacer l'écran : les erreurs de compilation Rust doivent rester lisibles.
  clearScreen: false,

  // Tauri expose ses variables d'environnement sous le préfixe TAURI_ENV_*.
  envPrefix: ['VITE_', 'TAURI_ENV_'],

  server: {
    port: 1420,
    // Tauri attend ce port précis : échouer plutôt que basculer silencieusement.
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },

  build: {
    // La webview est toujours récente (WebView2 / WKWebView / WebKitGTK).
    target: 'es2022',
    sourcemap: true,
  },
});
