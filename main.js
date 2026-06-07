const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  nativeImage,
  session,
  systemPreferences,
} = require('electron');
const path = require('path');
const crypto = require('crypto');
const store = require('./notes-store');
const timerLib = require('./lib/timer');

const isMac = process.platform === 'darwin';

const NOTE_COLORS = ['yellow', 'pink', 'blue', 'green'];
const COLOR_HEX = {
  yellow: '#fff59d',
  pink: '#f8bbd0',
  blue: '#b3e5fc',
  green: '#c5e8b7',
};
const DEFAULT_SIZE = { width: 260, height: 260 };
const MIN_SIZE = { width: 160, height: 140 };
const CASCADE_OFFSET = 28;

// In-memory note records (persisted to notes.json) and their windows.
let notes = [];
const windows = new Map(); // id -> BrowserWindow
let tray = null;
let isQuitting = false;

function persist() {
  store.save(notes);
}

function getNote(id) {
  return notes.find((n) => n.id === id) || null;
}

function noteIdForWindow(win) {
  for (const [id, w] of windows) {
    if (w === win) return id;
  }
  return null;
}

// Fill in any missing/invalid fields on a loaded note record.
function normalizeNote(raw) {
  const bounds = raw && typeof raw.bounds === 'object' ? raw.bounds : {};
  return {
    id: typeof raw.id === 'string' ? raw.id : crypto.randomUUID(),
    text: typeof raw.text === 'string' ? raw.text : '',
    color: NOTE_COLORS.includes(raw.color) ? raw.color : 'yellow',
    bounds: {
      x: Number.isFinite(bounds.x) ? bounds.x : undefined,
      y: Number.isFinite(bounds.y) ? bounds.y : undefined,
      width: Number.isFinite(bounds.width) ? bounds.width : DEFAULT_SIZE.width,
      height: Number.isFinite(bounds.height) ? bounds.height : DEFAULT_SIZE.height,
    },
    alwaysOnTop: typeof raw.alwaysOnTop === 'boolean' ? raw.alwaysOnTop : true,
    timer: timerLib.normalizeTimer(raw && raw.timer),
  };
}

function makeNote(bounds) {
  return {
    id: crypto.randomUUID(),
    text: '',
    color: 'yellow',
    bounds: { ...DEFAULT_SIZE, ...bounds },
    alwaysOnTop: true,
    timer: timerLib.makeTimer(),
  };
}

// Pin/unpin a window. On macOS, the 'screen-saver' level keeps it above
// full-screen apps; combined with visible-on-all-workspaces (set at creation).
function applyAlwaysOnTop(win, on) {
  if (win.isDestroyed()) return;
  if (on) {
    win.setAlwaysOnTop(true, isMac ? 'screen-saver' : 'floating');
  } else {
    win.setAlwaysOnTop(false);
  }
}

function createNoteWindow(note) {
  const opts = {
    width: note.bounds.width,
    height: note.bounds.height,
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    frame: false,
    transparent: false,
    resizable: true,
    skipTaskbar: true,
    fullscreenable: false,
    backgroundColor: COLOR_HEX[note.color] || COLOR_HEX.yellow,
    alwaysOnTop: note.alwaysOnTop,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  };
  if (Number.isFinite(note.bounds.x) && Number.isFinite(note.bounds.y)) {
    opts.x = note.bounds.x;
    opts.y = note.bounds.y;
  }

  const win = new BrowserWindow(opts);
  windows.set(note.id, win);

  // The note is a fixed single-page window: never navigate or spawn windows.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  // TEMP diagnostics: relay renderer + worker console output to the terminal.
  win.webContents.on('console-message', (e, level, message) => {
    const lvl = e && e.level !== undefined ? e.level : level;
    const msg = e && e.message !== undefined ? e.message : message;
    console.log('[renderer]', lvl, '|', msg);
  });

  // Show the note on every Space and over full-screen apps (macOS only).
  if (isMac) {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  applyAlwaysOnTop(win, note.alwaysOnTop);

  const saveBounds = () => {
    if (win.isDestroyed()) return;
    const b = win.getBounds();
    note.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
    persist();
  };
  win.on('move', saveBounds);
  win.on('resize', saveBounds);
  // Closing (✕ / Cmd+W) only hides the note; it is destroyed for real on
  // delete (win.destroy) or app quit (isQuitting).
  win.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    win.hide();
  });
  win.on('closed', () => windows.delete(note.id));

  win.loadFile(path.join(__dirname, 'renderer', 'note.html'));
  saveBounds(); // record the actual placement (matters for auto-positioned notes)
  return win;
}

// Create a brand-new note, cascaded from the most recently opened window.
function spawnNote() {
  let bounds;
  const open = [...windows.values()].filter((w) => !w.isDestroyed());
  if (open.length) {
    const b = open[open.length - 1].getBounds();
    bounds = { x: b.x + CASCADE_OFFSET, y: b.y + CASCADE_OFFSET };
  }
  const note = makeNote(bounds);
  notes.push(note);
  persist();
  const win = createNoteWindow(note);
  win.focus();
  return note;
}

function deleteNote(id) {
  const win = windows.get(id);
  notes = notes.filter((n) => n.id !== id);
  windows.delete(id);
  store.saveNow(notes);
  if (win && !win.isDestroyed()) win.destroy();
}

function showAll() {
  for (const win of windows.values()) {
    if (!win.isDestroyed()) win.show();
  }
}

function hideAll() {
  for (const win of windows.values()) {
    if (!win.isDestroyed()) win.hide();
  }
}

function buildTray() {
  const icon = nativeImage.createFromPath(
    path.join(__dirname, 'assets', 'trayTemplate.png')
  );
  if (isMac) icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip('Sticky Notes');
  const menu = Menu.buildFromTemplate([
    { label: 'New Note', click: () => spawnNote() },
    { type: 'separator' },
    { label: 'Show All', click: showAll },
    { label: 'Hide All', click: hideAll },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => tray.popUpContextMenu()); // helps on Windows/Linux
}

function registerIpc() {
  // Renderer asks for its own note record once the DOM is ready.
  ipcMain.handle('note:get', (event) => {
    const id = noteIdForWindow(BrowserWindow.fromWebContents(event.sender));
    return getNote(id);
  });

  // Partial update: text, color and/or alwaysOnTop.
  ipcMain.on('note:update', (event, patch) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const note = getNote(noteIdForWindow(win));
    if (!note || !patch) return;
    if (typeof patch.text === 'string') note.text = patch.text;
    if (NOTE_COLORS.includes(patch.color)) {
      note.color = patch.color;
      if (!win.isDestroyed()) win.setBackgroundColor(COLOR_HEX[patch.color]);
    }
    if (typeof patch.alwaysOnTop === 'boolean') {
      note.alwaysOnTop = patch.alwaysOnTop;
      applyAlwaysOnTop(win, patch.alwaysOnTop);
    }
    if (patch.timer && typeof patch.timer === 'object') {
      note.timer = timerLib.normalizeTimer(patch.timer);
    }
    persist();
  });

  ipcMain.on('note:create', () => spawnNote());

  // Hide the window — the note record is kept and reopens via tray "Show All".
  ipcMain.on('note:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.hide();
  });

  // Deleting is permanent, so confirm before removing the note record.
  ipcMain.on('note:delete', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const id = noteIdForWindow(win);
    if (!id) return;
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Cancel', 'Delete'],
      defaultId: 0,
      cancelId: 0,
      message: 'Delete this note?',
      detail: 'This note will be permanently removed.',
    });
    if (response === 1) deleteNote(id);
  });
}

// Allow note windows to capture the microphone for speech-to-text dictation.
function grantMicrophoneAccess() {
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    console.log('[main] permission request:', permission);
    callback(permission === 'media');
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission) => permission === 'media');
  if (isMac) {
    const status = systemPreferences.getMediaAccessStatus('microphone');
    console.log('[main] microphone access status:', status);
    if (status !== 'granted') {
      systemPreferences
        .askForMediaAccess('microphone')
        .then((ok) => console.log('[main] askForMediaAccess ->', ok))
        .catch((e) => console.log('[main] askForMediaAccess error:', e));
    }
  }
}

app.whenReady().then(() => {
  if (isMac && app.dock) app.dock.hide();
  grantMicrophoneAccess();
  registerIpc();
  buildTray();

  notes = store.load().map(normalizeNote);
  if (notes.length === 0) {
    spawnNote(); // first run — give the user one note to start with
  } else {
    for (const note of notes) createNoteWindow(note);
  }
});

// Tray app: stay alive even when every note window is closed.
app.on('window-all-closed', () => {});

app.on('before-quit', () => {
  isQuitting = true;
  const now = Date.now();
  // Fold any in-progress run into its total so timers come back paused, never
  // advanced by the time the app was closed.
  for (const n of notes) n.timer = timerLib.pause(timerLib.normalizeTimer(n.timer), now);
  store.saveNow(notes);
});
