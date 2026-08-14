'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dshStats', {
  load: () => ipcRenderer.invoke('stats:load'),
  dataDir: () => ipcRenderer.invoke('stats:dir'),
  harnessStatus: () => ipcRenderer.invoke('harness:status'),
  harnessStart: () => ipcRenderer.invoke('harness:start'),
  harnessStop: () => ipcRenderer.invoke('harness:stop'),
  switchView: (name) => ipcRenderer.invoke('view:switch', name)
});
