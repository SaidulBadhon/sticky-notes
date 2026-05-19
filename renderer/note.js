const editor = document.getElementById('editor');
const preview = document.getElementById('preview');
const palette = document.getElementById('palette');
const colorBtn = document.getElementById('colorBtn');
const pinBtn = document.getElementById('pinBtn');
const newBtn = document.getElementById('newBtn');
const deleteBtn = document.getElementById('deleteBtn');

let pinned = true;
let saveTimer = null;

function flushText() {
  clearTimeout(saveTimer);
  window.api.update({ text: editor.value });
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => window.api.update({ text: editor.value }), 300);
}

function showPreview() {
  preview.innerHTML = window.api.renderMarkdown(editor.value);
  editor.hidden = true;
  preview.hidden = false;
}

function showEditor() {
  preview.hidden = true;
  editor.hidden = false;
  editor.focus();
  const end = editor.value.length;
  editor.setSelectionRange(end, end);
}

function applyColor(color) {
  document.body.className = 'note note--' + color;
}

function applyPin(on) {
  pinned = on;
  pinBtn.classList.toggle('active', on);
  pinBtn.title = on ? 'Unpin' : 'Pin on top';
}

// Editing: debounce while typing, render on blur.
editor.addEventListener('input', scheduleSave);
editor.addEventListener('blur', () => {
  flushText();
  if (editor.value.trim()) showPreview();
});

// Click rendered note to edit it again (without following markdown links).
preview.addEventListener('click', (event) => {
  if (event.target.closest('a')) event.preventDefault();
  showEditor();
});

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

// Load this window's note record and render it.
(async () => {
  const note = await window.api.getNote();
  if (!note) return;
  editor.value = note.text || '';
  applyColor(note.color || 'yellow');
  applyPin(note.alwaysOnTop !== false);
  if (editor.value.trim()) {
    showPreview();
  } else {
    showEditor();
  }
})();
