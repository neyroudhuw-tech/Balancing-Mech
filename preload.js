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
  // a report (HTML) printed to an A4 PDF by the main process and saved where the user chooses
  pdf: (html, name) => ipcRenderer.invoke('bmw:pdf', String(html || ''), String(name || '')),
  // Europe page: ENTSO-E queries go through the main process, which holds the token
  europe: {
    status: () => ipcRenderer.invoke('bmw:euStatus'),
    setKey: (tok) => ipcRenderer.invoke('bmw:euSetKey', String(tok || '')),
    query: (params) => ipcRenderer.invoke('bmw:euQuery', params),
    // open sources with no CORS headers, fetched by the main process from an allow-list
    fetchJson: (src, path, q) => ipcRenderer.invoke('bmw:euOpen', String(src), String(path), q || {}),
    // sources that need the user's own key: status, save (null removes) and fetch ({json} or {text})
    keys: () => ipcRenderer.invoke('bmw:euKeys'),
    setKeys: (src, vals) => ipcRenderer.invoke('bmw:euSetKeys', String(src), vals || null),
    fetchKeyed: (src, path, q) => ipcRenderer.invoke('bmw:euKeyed', String(src), String(path), q || {})
  },
  // Dashboard builder's AI help: the key stays in the main process; ask sends a Messages API request body
  ai: {
    status: () => ipcRenderer.invoke('bmw:aiStatus'),
    setKey: (k) => ipcRenderer.invoke('bmw:aiSetKey', k ? String(k) : null),
    ask: (body) => ipcRenderer.invoke('bmw:aiAsk', body)
  },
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
