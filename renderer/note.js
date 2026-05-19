import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from 'tiptap-markdown';

const editorEl = document.getElementById('editor');
const palette = document.getElementById('palette');
const colorBtn = document.getElementById('colorBtn');
const pinBtn = document.getElementById('pinBtn');
const newBtn = document.getElementById('newBtn');
const deleteBtn = document.getElementById('deleteBtn');

let pinned = true;
let saveTimer = null;
let editor = null;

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

// Pin toggle, new note, delete note.
pinBtn.addEventListener('click', () => {
  applyPin(!pinned);
  window.api.update({ alwaysOnTop: pinned });
});
newBtn.addEventListener('click', () => window.api.create());
deleteBtn.addEventListener('click', () => window.api.delete());

window.addEventListener('beforeunload', flushSave);

// Load this window's note and mount the always-on live markdown editor.
(async () => {
  const note = await window.api.getNote();
  if (!note) return;
  applyColor(note.color || 'yellow');
  applyPin(note.alwaysOnTop !== false);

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
})();
