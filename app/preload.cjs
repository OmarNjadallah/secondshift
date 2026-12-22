const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('secondshift', {
  view: () => ipcRenderer.invoke('view'),
  act: (name, value) => ipcRenderer.invoke('act', name, value),
  onChange: (listener) => ipcRenderer.on('change', () => listener()),
});
