// Minimal bridge between the page and the desktop shell.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bmw', {
  desktop: true,
  show: () => ipcRenderer.send('bmw:show'),
  getLogin: () => ipcRenderer.invoke('bmw:getLogin'),
  setLogin: (on) => ipcRenderer.invoke('bmw:setLogin', !!on),
  version: () => ipcRenderer.invoke('bmw:version'),
  logError: (msg) => ipcRenderer.send('bmw:log', String(msg)),
  onCheck: (cb) => ipcRenderer.on('bmw:check', () => cb()),
  // Admin page: local changes, the repo (source copy only) and the error log
  admin: {
    load: () => ipcRenderer.invoke('bmw:adminLoad'),
    save: (o) => ipcRenderer.invoke('bmw:adminSave', o),
    repoStatus: () => ipcRenderer.invoke('bmw:repoStatus'),
    repoRead: () => ipcRenderer.invoke('bmw:repoRead'),
    repoWrite: (o) => ipcRenderer.invoke('bmw:repoWrite', o),
    readLog: () => ipcRenderer.invoke('bmw:readLog'),
    clearLog: () => ipcRenderer.invoke('bmw:clearLog'),
    openLog: () => ipcRenderer.send('bmw:openLog'),
    openSettings: () => ipcRenderer.send('bmw:openSettings')
  }
});
