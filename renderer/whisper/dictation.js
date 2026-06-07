const SAMPLE_RATE = 16000;
const MIN_SAMPLES = 0.3 * SAMPLE_RATE; // recordings shorter than this are discarded
const MAX_SAMPLES = 120 * SAMPLE_RATE; // safety cap (~2 min) on a single recording

// Linear-resample a frame to 16 kHz. Only used if the AudioContext cannot
// honor a 16 kHz sample rate (Chromium normally does).
function resampleTo16k(frame, inRate) {
  if (inRate === SAMPLE_RATE) return frame;
  const ratio = inRate / SAMPLE_RATE;
  const outLen = Math.max(1, Math.floor(frame.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = i * ratio;
    const lo = Math.floor(idx);
    const hi = Math.min(lo + 1, frame.length - 1);
    out[i] = frame[lo] + (frame[hi] - frame[lo]) * (idx - lo);
  }
  return out;
}

// Creates the dictation controller for one note's editor. Record-then-transcribe:
// click to record, click to stop, the whole clip is transcribed and inserted.
// onState(state, detail) — state is 'idle' | 'recording' | 'transcribing' | 'error'.
// onCommit() runs after transcribed text is inserted into the note.
export function createDictation(editor, { onState, onCommit } = {}) {
  const log = (...a) => console.log('[dictation]', ...a);

  let worker = null;
  let phase = 'idle'; // 'idle' | 'starting' | 'recording' | 'transcribing'
  let stream = null;
  let audioCtx = null;
  let sourceNode = null;
  let workletNode = null;
  let inRate = SAMPLE_RATE;

  let chunks = []; // recorded PCM frames for the current take
  let total = 0;

  function setState(state, detail) {
    log('state ->', state, detail || '');
    if (onState) onState(state, detail);
  }

  function ensureWorker() {
    if (worker) return;
    log('creating worker…');
    try {
      worker = new Worker('./whisper/whisper.worker.bundle.js', { type: 'module' });
    } catch (err) {
      console.error('[dictation] new Worker() threw:', err);
      throw err;
    }
    worker.onmessage = (e) => {
      const msg = e.data || {};
      if (msg.type === 'log') {
        console.log('[whisper]', msg.message);
        return;
      }
      if (msg.type === 'progress') {
        if (phase === 'transcribing') setState('transcribing', msg.message);
        return;
      }
      if (msg.type === 'result') {
        const clean = (msg.text || '').trim();
        log('transcription result: ' + clean.length + ' chars');
        if (clean && !editor.isDestroyed) {
          editor.commands.insertContent(clean + ' ');
          if (onCommit) onCommit();
        }
        phase = 'idle';
        setState('idle');
      } else if (msg.type === 'error') {
        console.error('[dictation] worker error:', msg.message);
        phase = 'idle';
        setState('error');
      }
      // 'ready' — model pre-warm finished; nothing more to do.
    };
    worker.onerror = (e) => {
      console.error('[dictation] worker.onerror:', (e && e.message) || e);
      stopAudio();
      phase = 'idle';
      setState('error');
    };
  }

  function stopAudio() {
    if (workletNode) {
      workletNode.port.onmessage = null;
      try {
        workletNode.disconnect();
      } catch {}
      workletNode = null;
    }
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {}
      sourceNode = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
  }

  function handleFrame(raw) {
    if (phase !== 'recording') return;
    chunks.push(resampleTo16k(raw, inRate));
    total += chunks[chunks.length - 1].length;
    if (total >= MAX_SAMPLES) {
      log('reached max recording length — stopping');
      stop();
    }
  }

  async function start() {
    if (phase !== 'idle') return;
    phase = 'starting';
    log('start(): requesting microphone…');

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      console.error('[dictation] microphone unavailable:', err);
      phase = 'idle';
      setState('error');
      return;
    }

    try {
      ensureWorker();
      audioCtx = new AudioContext({ sampleRate: SAMPLE_RATE });
      inRate = audioCtx.sampleRate;
      await audioCtx.audioWorklet.addModule('./whisper/pcm-worklet.js');
      sourceNode = audioCtx.createMediaStreamSource(stream);
      workletNode = new AudioWorkletNode(audioCtx, 'pcm-worklet');
      workletNode.port.onmessage = (e) => handleFrame(e.data);
      sourceNode.connect(workletNode);
      // Connect to the destination so the worklet keeps pulling input; it
      // produces no output, so nothing is played back.
      workletNode.connect(audioCtx.destination);
      await audioCtx.resume();
    } catch (err) {
      console.error('[dictation] audio setup failed:', err);
      stopAudio();
      phase = 'idle';
      setState('error');
      return;
    }

    chunks = [];
    total = 0;
    phase = 'recording';
    worker.postMessage({ type: 'load' }); // pre-warm the model while recording
    setState('recording');
    log('recording, sampleRate=' + inRate);
  }

  function stop() {
    if (phase !== 'recording') return;
    log('stop(): ' + (total / SAMPLE_RATE).toFixed(1) + 's recorded');
    stopAudio();

    if (total < MIN_SAMPLES) {
      log('recording too short — discarding');
      chunks = [];
      total = 0;
      phase = 'idle';
      setState('idle');
      return;
    }

    const pcm = new Float32Array(total);
    let offset = 0;
    for (const c of chunks) {
      pcm.set(c, offset);
      offset += c.length;
    }
    chunks = [];
    total = 0;
    phase = 'transcribing';
    setState('transcribing');
    worker.postMessage({ type: 'transcribe', pcm: pcm.buffer }, [pcm.buffer]);
  }

  return {
    toggle() {
      log('toggle(), phase=' + phase);
      if (phase === 'recording') stop();
      else if (phase === 'idle') start();
      // 'starting' / 'transcribing' — ignore the click
    },
    isActive() {
      return phase === 'recording';
    },
    destroy() {
      stopAudio();
      phase = 'idle';
      if (worker) {
        worker.terminate();
        worker = null;
      }
    },
  };
}
