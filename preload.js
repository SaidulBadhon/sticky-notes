const { contextBridge, ipcRenderer } = require('electron');
const { marked } = require('marked');

marked.setOptions({ gfm: true, breaks: true });

contextBridge.exposeInMainWorld('api', {
  // Returns this window's note record: { id, text, color, bounds, alwaysOnTop }.
  getNote: () => ipcRenderer.invoke('note:get'),
  // Partial update — any of { text, color, alwaysOnTop }.
  update: (patch) => ipcRenderer.send('note:update', patch),
  create: () => ipcRenderer.send('note:create'),
  delete: () => ipcRenderer.send('note:delete'),
  // Markdown -> HTML string for the rendered preview.
  renderMarkdown: (text) => marked.parse(text || ''),
});
