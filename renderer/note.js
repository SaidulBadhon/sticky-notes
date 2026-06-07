import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from 'tiptap-markdown';
import { createDictation } from './whisper/dictation.js';
import * as timer from '../lib/timer.js';

const editorEl = document.getElementById('editor');
const palette = document.getElementById('palette');
const colorBtn = document.getElementById('colorBtn');
const pinBtn = document.getElementById('pinBtn');
const newBtn = document.getElementById('newBtn');
const deleteBtn = document.getElementById('deleteBtn');
const closeBtn = document.getElementById('closeBtn');
const micBtn = document.getElementById('micBtn');
const timeReadout = document.getElementById('timeReadout');
const timerToggleBtn = document.getElementById('timerToggleBtn');
const timerResetBtn = document.getElementById('timerResetBtn');

let pinned = true;
let saveTimer = null;
let editor = null;
let dictation = null;
let timerState = { accumulatedMs: 0, runningSince: null };
let tickHandle = null;

function currentMarkdown() {
  return editor.storage.markdown.getMarkdown();
}

// Debounced while typing.
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => window.api.update({ text: currentMarkdown() }), 300);
}

// Immediate — on blur and before the window closes.
function flushSave() {
  if (!editor) return;
  clearTimeout(saveTimer);
  window.api.update({ text: currentMarkdown() });
}

function applyColor(color) {
  document.body.className = 'note note--' + color;
}

function applyPin(on) {
  pinned = on;
  pinBtn.classList.toggle('active', on);
  pinBtn.title = on ? 'Unpin' : 'Pin on top';
}

// Reflect the dictation controller's state on the mic button.
function updateMicButton(state, detail) {
  micBtn.classList.remove('active', 'btn--busy');
  micBtn.disabled = false;
  if (state === 'recording') {
    micBtn.classList.add('active');
    micBtn.title = 'Stop dictation';
  } else if (state === 'transcribing') {
    micBtn.classList.add('btn--busy');
    micBtn.disabled = true;
    micBtn.title = detail || 'Transcribing…';
  } else if (state === 'error') {
    micBtn.title = 'Dictation unavailable — click to retry';
  } else {
    micBtn.title = 'Dictate';
  }
}

// Render the timer readout + running styling from the current state.
function renderTimer() {
  timeReadout.textContent = timer.format(timer.elapsed(timerState, Date.now()));
  const running = timer.isRunning(timerState);
  document.body.classList.toggle('timer-running', running);
  timerToggleBtn.classList.toggle('active', running);
  timerToggleBtn.dataset.state = running ? 'running' : 'paused';
  timerToggleBtn.title = running ? 'Pause timer' : 'Start timer';
}

function startTick() {
  stopTick();
  tickHandle = setInterval(renderTimer, 1000);
}

function stopTick() {
  if (tickHandle) {
    clearInterval(tickHandle);
    tickHandle = null;
  }
}

function persistTimer() {
  window.api.update({ timer: timerState });
}

function onToggleTimer() {
  const now = Date.now();
  if (timer.isRunning(timerState)) {
    timerState = timer.pause(timerState, now);
    stopTick();
  } else {
    timerState = timer.start(timerState, now);
    startTick();
  }
  persistTimer();
  renderTimer();
}

function onResetTimer() {
  if (timer.elapsed(timerState, Date.now()) >= 60000 &&
      !window.confirm('Reset the timer for this note?')) {
    return;
  }
  timerState = timer.reset();
  stopTick();
  persistTimer();
  renderTimer();
}

// Color palette.
colorBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  palette.hidden = !palette.hidden;
});
palette.addEventListener('click', (event) => {
  event.stopPropagation();
  const color = event.target.dataset.color;
  if (!color) return;
  applyColor(color);
  window.api.update({ color });
  palette.hidden = true;
});
document.addEventListener('click', () => {
  palette.hidden = true;
});

// Pin toggle, new note, delete note, close note.
pinBtn.addEventListener('click', () => {
  applyPin(!pinned);
  window.api.update({ alwaysOnTop: pinned });
});
newBtn.addEventListener('click', () => window.api.create());
deleteBtn.addEventListener('click', () => window.api.delete());
closeBtn.addEventListener('click', () => window.api.close());

window.addEventListener('beforeunload', () => {
  flushSave();
  if (dictation) dictation.destroy();
});

// Load this window's note and mount the always-on live markdown editor.
(async () => {
  const note = await window.api.getNote();
  if (!note) return;
  applyColor(note.color || 'yellow');
  applyPin(note.alwaysOnTop !== false);

  timerState = timer.normalizeTimer(note.timer);
  renderTimer();
  if (timer.isRunning(timerState)) startTick();
  timerToggleBtn.addEventListener('click', onToggleTimer);
  timerResetBtn.addEventListener('click', onResetTimer);

  editor = new Editor({
    element: editorEl,
    extensions: [
      StarterKit,
      Markdown.configure({ breaks: true }),
      Placeholder.configure({ placeholder: 'Write something…' }),
    ],
    content: note.text || '',
    autofocus: 'end',
    onUpdate: scheduleSave,
    onBlur: flushSave,
  });

  dictation = createDictation(editor, {
    onState: updateMicButton,
    onCommit: flushSave,
  });
  micBtn.addEventListener('click', () => dictation.toggle());
})();
