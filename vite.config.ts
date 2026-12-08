import { defaultClientConditions, defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

/**
 * The single-threaded-capable CPU build of ONNX Runtime Web. Fieldnote only uses the
 * WebAssembly backend, so it does not need the larger WebGPU (asyncify / JSEP) builds.
 */
const RUNTIME_FILES = ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs'] as const;

const CONTENT_TYPES: Record<string, string> = {
  '.wasm': 'application/wasm',
  '.mjs': 'text/javascript; charset=utf-8',
};

/** Finds the onnxruntime-web build that @huggingface/transformers depends on. */
function findRuntimeDist(): string {
  const candidates = [
    join(root, 'node_modules/@huggingface/transformers/node_modules/onnxruntime-web/dist'),
    join(root, 'node_modules/onnxruntime-web/dist'),
  ];
  const found = candidates.find((dir) => RUNTIME_FILES.every((file) => existsSync(join(dir, file))));
  if (!found) {
    throw new Error('Fieldnote: could not find the onnxruntime-web runtime files. Run `npm install` first.');
  }
  return found;
}

/**
 * Serves the ONNX Runtime files from this site at ./ort/ (dev server) and copies them into
 * the production build, so the only third-party download is the model itself.
 */
function selfHostedOnnxRuntime(): Plugin {
  const dist = findRuntimeDist();
  const pkg = JSON.parse(readFileSync(join(dist, '..', 'package.json'), 'utf8')) as { version: string };
  const wasmBytes = statSync(join(dist, RUNTIME_FILES[0])).size;

  return {
    name: 'fieldnote:self-hosted-onnx-runtime',
    config: () => ({
      define: {
        __ORT_VERSION__: JSON.stringify(pkg.version),
        __ORT_WASM_BYTES__: JSON.stringify(wasmBytes),
      },
    }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        const file = RUNTIME_FILES.find((name) => path.endsWith(`/ort/${name}`));
        if (!file) return next();
        const ext = file.slice(file.lastIndexOf('.'));
        res.setHeader('Content-Type', CONTENT_TYPES[ext]);
        res.setHeader('Cache-Control', 'no-cache');
        res.end(readFileSync(join(dist, file)));
      });
    },
    generateBundle() {
      for (const file of RUNTIME_FILES) {
        this.emitFile({ type: 'asset', fileName: `ort/${file}`, source: readFileSync(join(dist, file)) });
      }
    },
  };
}

export default defineConfig({
  // Relative asset URLs, so the build works from a domain root or from a sub-folder.
  base: './',
  plugins: [react(), selfHostedOnnxRuntime()],
  resolve: {
    // ONNX Runtime's documented switch to load its runtime from wasmPaths instead of bundling the
    // (larger, unused) WebGPU build into the worker.
    conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions],
  },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
