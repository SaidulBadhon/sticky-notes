// On-device speech-to-text worker. Runs Whisper through transformers.js inside
// this worker thread so model inference never blocks the note UI.
//
// transformers.js and onnxruntime-web are bundled into this file by
// scripts/build.js (-> whisper.worker.bundle.js). The ONNX Runtime wasm assets
// are staged into ./vendor/ and loaded from there at runtime.

import { pipeline, env } from '@huggingface/transformers';

const MODEL_ID = 'onnx-community/whisper-base';

// Diagnostic log relayed to the controller (which prints it to the console).
function log(message) {
  self.postMessage({ type: 'log', message });
}

function errMessage(err) {
  return err && err.message ? err.message : String(err);
}

log('worker started, location=' + self.location.href);

// Load the model from the Hugging Face Hub (cached after first run), but serve
// the ONNX Runtime wasm assets from the local vendor folder — never a CDN.
try {
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.backends.onnx.wasm.wasmPaths = new URL('./vendor/', self.location.href).href;
  env.backends.onnx.wasm.numThreads = 1;
  log('configured; wasmPaths=' + env.backends.onnx.wasm.wasmPaths);
} catch (err) {
  log('env configuration failed: ' + errMessage(err));
}

let transcriber = null;
let loadPromise = null;

async function hasWebGPU() {
  try {
    if (!self.navigator || !self.navigator.gpu) return false;
    return Boolean(await self.navigator.gpu.requestAdapter());
  } catch (err) {
    log('webgpu probe failed: ' + err);
    return false;
  }
}

function onProgress(p) {
  if (p && (p.status === 'initiate' || p.status === 'download' || p.status === 'progress')) {
    self.postMessage({ type: 'progress', message: 'Loading speech model…' });
  }
}

async function buildPipeline() {
  const webgpu = await hasWebGPU();
  log('device: ' + (webgpu ? 'webgpu' : 'wasm'));
  if (webgpu) {
    try {
      return await pipeline('automatic-speech-recognition', MODEL_ID, {
        device: 'webgpu',
        dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' },
        progress_callback: onProgress,
      });
    } catch (err) {
      log('webgpu pipeline failed, falling back to wasm: ' + errMessage(err));
    }
  }
  return pipeline('automatic-speech-recognition', MODEL_ID, {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: onProgress,
  });
}

function ensureLoaded() {
  if (!loadPromise) {
    log('loading model…');
    loadPromise = buildPipeline().then((p) => {
      transcriber = p;
      log('model ready');
    });
  }
  return loadPromise;
}

async function transcribe(buffer) {
  await ensureLoaded();
  const audio = new Float32Array(buffer);
  if (audio.length < 1600) return ''; // under 0.1s — nothing to transcribe
  log('transcribing ' + (audio.length / 16000).toFixed(1) + 's of audio…');
  // chunk_length_s lets Whisper handle recordings longer than its 30s window.
  const out = await transcriber(audio, {
    task: 'transcribe',
    chunk_length_s: 30,
    stride_length_s: 5,
  });
  return out && typeof out.text === 'string' ? out.text.trim() : '';
}

let busy = false;

self.onmessage = async (e) => {
  const msg = e.data || {};
  if (msg.type === 'load') {
    ensureLoaded().then(
      () => self.postMessage({ type: 'ready' }),
      (err) => self.postMessage({ type: 'error', message: errMessage(err) })
    );
  } else if (msg.type === 'transcribe') {
    if (busy) {
      self.postMessage({ type: 'error', message: 'already transcribing' });
      return;
    }
    busy = true;
    try {
      const text = await transcribe(msg.pcm);
      self.postMessage({ type: 'result', text });
    } catch (err) {
      self.postMessage({ type: 'error', message: errMessage(err) });
    } finally {
      busy = false;
    }
  }
};

self.addEventListener('error', (e) => {
  log('uncaught worker error: ' + (e && e.message ? e.message : e));
});
