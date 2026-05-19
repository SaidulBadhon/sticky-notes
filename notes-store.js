const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const SAVE_DELAY = 400;

let cachedPath = null;
let saveTimer = null;

function filePath() {
  if (!cachedPath) {
    cachedPath = path.join(app.getPath('userData'), 'notes.json');
  }
  return cachedPath;
}

function writeToDisk(notes) {
  try {
    fs.writeFileSync(filePath(), JSON.stringify(notes, null, 2), 'utf-8');
  } catch (err) {
    console.error('[notes-store] failed to write notes.json:', err);
  }
}

// Returns the persisted notes array, or [] if the file is missing/unreadable.
function load() {
  try {
    const data = JSON.parse(fs.readFileSync(filePath(), 'utf-8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// Debounced write — called frequently during edits, moves and resizes.
function save(notes) {
  clearTimeout(saveTimer);
  const snapshot = JSON.parse(JSON.stringify(notes));
  saveTimer = setTimeout(() => writeToDisk(snapshot), SAVE_DELAY);
}

// Immediate write — used on quit so a pending debounced save is not lost.
function saveNow(notes) {
  clearTimeout(saveTimer);
  saveTimer = null;
  writeToDisk(notes);
}

module.exports = { load, save, saveNow };
