// Minimal bridge between the page and the desktop shell.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bmw', {
  desktop: true,
  show: () => ipcRenderer.send('bmw:show'),
  getLogin: () => ipcRenderer.invoke('bmw:getLogin'),
  setLogin: (on) => ipcRenderer.invoke('bmw:setLogin', !!on),
  version: () => ipcRenderer.invoke('bmw:version'),
  logError: (msg) => ipcRenderer.send('bmw:log', String(msg)),
  onCheck: (cb) => ipcRenderer.on('bmw:check', () => cb())
});
