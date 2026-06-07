const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Returns this window's note record: { id, text, color, bounds, alwaysOnTop }.
  getNote: () => ipcRenderer.invoke('note:get'),
  // Partial update — any of { text, color, alwaysOnTop }.
  update: (patch) => ipcRenderer.send('note:update', patch),
  create: () => ipcRenderer.send('note:create'),
  close: () => ipcRenderer.send('note:close'),
  delete: () => ipcRenderer.send('note:delete'),
});
