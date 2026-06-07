// Builds the renderer bundle and stages the on-device speech-to-text assets.
// Run: node scripts/build.js   (invoked by `npm run build`)

const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

// 1. Bundle the renderer (TipTap editor, dictation controller, extensions).
esbuild.buildSync({
  entryPoints: [path.join(root, 'renderer/note.js')],
  bundle: true,
  outfile: path.join(root, 'renderer/note.bundle.js'),
  format: 'iife',
});

// 2. Bundle the Whisper worker — transformers.js and onnxruntime-web are
//    bundled in, so the worker has no bare module specifiers to resolve at
//    runtime (the renderer is loaded over file://, which cannot resolve them).
esbuild.buildSync({
  entryPoints: [path.join(root, 'renderer/whisper/whisper.worker.js')],
  bundle: true,
  outfile: path.join(root, 'renderer/whisper/whisper.worker.bundle.js'),
  format: 'esm',
  platform: 'browser',
});

// 3. Stage the ONNX Runtime wasm assets next to the worker bundle; the worker
//    loads them from ./vendor/ at runtime (env.backends.onnx.wasm.wasmPaths).
const vendorDir = path.join(root, 'renderer/whisper/vendor');
fs.mkdirSync(vendorDir, { recursive: true });

const assets = [
  'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
  'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
  'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs',
  'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm',
];
for (const rel of assets) {
  fs.copyFileSync(path.join(root, rel), path.join(vendorDir, path.basename(rel)));
}

console.log('build: renderer + whisper worker bundled, wasm assets staged');
