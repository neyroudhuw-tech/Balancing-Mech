// BM Winners: desktop shell (window, tray, single instance, start with Windows)
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell, Notification, safeStorage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const europe = require('./europe');
const ai = require('./ai');

const DEV = !app.isPackaged;
const APP_ID = DEV ? 'com.huwneyroud.bmwinners.dev' : 'com.huwneyroud.bmwinners';

// Running from source (npm start) keeps its own settings, cache and single-instance lock,
// so it can run alongside the installed app and never touches its start-with-Windows entry.
if (DEV) {
  app.setName('BM Winners (dev)');
  app.setPath('userData', path.join(app.getPath('appData'), 'BM Winners (dev)'));
}
app.setAppUserModelId(APP_ID);

// Error log: <userData>\error.log, rolled over to error.log.1 at 1 MB. Never throws.
const LOG_MAX = 1024 * 1024;
const logFile = () => path.join(app.getPath('userData'), 'error.log');
function logError(source, err) {
  try {
    const f = logFile();
    try { if (fs.statSync(f).size > LOG_MAX) fs.renameSync(f, f + '.1'); } catch (_) {}
    const msg = String((err && (err.stack || err.message)) || err).slice(0, 4000).replace(/\s+$/, '');
    fs.appendFileSync(f, `${new Date().toISOString()} [${source}] ${msg}\n`);
  } catch (_) {}
}
process.on('uncaughtException', (e) => logError('main', e));
process.on('unhandledRejection', (e) => logError('main', e));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  let tray = null;
  let quitting = false;
  const startHidden = process.argv.includes('--hidden');
  const flagFile = () => path.join(app.getPath('userData'), 'tray-hint-shown');
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(__dirname, 'build', 'icon.ico');

  const showWin = () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };

  const loginOn = () => app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
  const setLogin = (on) => {
    if (DEV) return false; // only the installed app registers to start with Windows
    app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
    refreshTray();
    return loginOn();
  };

  function createWindow() {
    win = new BrowserWindow({
      width: 1320,
      height: 900,
      minWidth: 720,
      minHeight: 560,
      show: false,
      title: 'BM Winners',
      icon: iconPath,
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false
      }
    });
    win.removeMenu();
    win.loadFile(path.join(__dirname, 'app', 'index.html'));
    win.once('ready-to-show', () => { if (!startHidden) win.show(); });

    // Closing the window hides it to the tray so the morning alert keeps running.
    win.on('close', (e) => {
      if (quitting) return;
      e.preventDefault();
      win.hide();
      if (!fs.existsSync(flagFile()) && Notification.isSupported()) {
        try { fs.writeFileSync(flagFile(), '1'); } catch (e) { logError('main', e); }
        new Notification({
          title: 'BM Winners is still running',
          body: 'It stays in the system tray so the morning alert can run. Right-click the tray icon to quit.',
          icon: iconPath
        }).show();
      }
    });

    // Links open in the default browser; the app window never navigates away.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (e, url) => {
      if (url.startsWith('file://')) return;
      e.preventDefault();
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
    });

    // If the page crashes, log it and reload, so a hidden window doesn't silently stop the morning alert.
    win.webContents.on('render-process-gone', (_e, details) => {
      logError('page', `renderer gone: ${details.reason} (exit code ${details.exitCode})`);
      if (details.reason !== 'clean-exit' && !quitting) setTimeout(() => { if (win && !win.isDestroyed()) win.reload(); }, 2000);
    });
  }

  function openLog() {
    const f = logFile();
    if (!fs.existsSync(f)) {
      if (Notification.isSupported()) new Notification({ title: 'BM Winners', body: 'No errors logged so far.', icon: iconPath }).show();
      return;
    }
    shell.openPath(f).then((err) => { if (err) shell.showItemInFolder(f); });
  }

  function trayMenu() {
    return Menu.buildFromTemplate([
      { label: 'Open BM Winners', click: showWin },
      { label: 'Check yesterday now', click: () => win && win.webContents.send('bmw:check') },
      { type: 'separator' },
      { label: 'Start with Windows', type: 'checkbox', checked: loginOn(), click: (item) => setLogin(item.checked) },
      { label: 'Open error log', click: openLog },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit(); } }
    ]);
  }
  function refreshTray() { if (tray) tray.setContextMenu(trayMenu()); }

  function createTray() {
    const img = nativeImage.createFromPath(path.join(__dirname, 'build', 'tray.png'));
    tray = new Tray(img);
    tray.setToolTip('BM Winners');
    tray.setContextMenu(trayMenu());
    tray.on('click', showWin);
  }

  ipcMain.on('bmw:show', showWin);
  ipcMain.handle('bmw:getLogin', () => loginOn());
  ipcMain.handle('bmw:setLogin', (_e, on) => setLogin(on));
  ipcMain.handle('bmw:version', () => app.getVersion());
  ipcMain.on('bmw:log', (_e, msg) => logError('page', String(msg)));

  // Admin page. Local changes live in <userData>\overrides.json. From source (npm start) they can also be written
  // into data/ and synced into app/index.html by scripts/admin-write.mjs; the installed app has no data/ folder.
  const overridesFile = () => path.join(app.getPath('userData'), 'overrides.json');
  const repoOk = () => DEV && fs.existsSync(path.join(__dirname, 'data', 'owners.csv')) && fs.existsSync(path.join(__dirname, 'scripts', 'admin-write.mjs'));
  const writer = () => import(require('url').pathToFileURL(path.join(__dirname, 'scripts', 'admin-write.mjs')).href);
  ipcMain.handle('bmw:adminLoad', () => {
    try { return JSON.parse(fs.readFileSync(overridesFile(), 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') logError('admin', e); return null; }
  });
  ipcMain.handle('bmw:adminSave', (_e, o) => {
    const f = overridesFile();
    if (!o) { try { fs.unlinkSync(f); } catch (e) { if (e.code !== 'ENOENT') throw e; } return true; }
    fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 1));
    fs.renameSync(f + '.tmp', f);
    return true;
  });
  ipcMain.handle('bmw:repoStatus', () => ({ source: repoOk(), root: repoOk() ? __dirname : null, settings: app.getPath('userData') }));
  ipcMain.handle('bmw:repoRead', async () => (repoOk() ? (await writer()).readRepo() : null));
  ipcMain.handle('bmw:repoWrite', async (_e, changes) => {
    if (!repoOk()) throw new Error('Writing to the repo only works when the app runs from source (npm start).');
    try { return (await writer()).writeRepo(changes); }
    catch (e) { logError('admin: writing to the repo', e); throw e; }
  });
  ipcMain.handle('bmw:readLog', () => {
    const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return ''; } };
    return (read(logFile() + '.1') + read(logFile())).slice(-64 * 1024);
  });
  ipcMain.handle('bmw:clearLog', () => {
    for (const f of [logFile(), logFile() + '.1']) { try { fs.unlinkSync(f); } catch (e) { if (e.code !== 'ENOENT') logError('admin', e); } }
    return true;
  });
  ipcMain.on('bmw:openLog', openLog);
  ipcMain.on('bmw:openSettings', () => shell.openPath(app.getPath('userData')));

  // Europe page: ENTSO-E Transparency Platform queries, made here because they need the user's token and
  // ENTSO-E sends no CORS headers. The token stays in <userData>\entsoe.json, encrypted where Windows allows.
  const euTok = europe.tokenStore(fs, path.join(app.getPath('userData'), 'entsoe.json'), safeStorage);
  const euLimit = europe.limiter();
  ipcMain.handle('bmw:euStatus', () => { try { return { set: !!euTok.get(), encrypted: euTok.encrypted() }; } catch (e) { logError('europe: token', e); return { set: false, encrypted: false }; } });
  ipcMain.handle('bmw:euSetKey', (_e, tok) => { euTok.set(tok); return { set: !!euTok.get(), encrypted: euTok.encrypted() }; });
  ipcMain.handle('bmw:euQuery', async (_e, params) => {
    try { return await europe.query(params, euTok.get(), { limit: euLimit }); }
    catch (e) { return { error: e.message, code: e.code || '' }; }
  });
  // open European sources that send no CORS headers (Energinet, Nord Pool's outage messages): no token involved
  const openLimit = europe.limiter(120, 4);
  ipcMain.handle('bmw:euOpen', async (_e, src, p, q) => {
    try { return await europe.openJson(src, p, q, { limit: openLimit }); }
    catch (e) { return { error: e.message }; }
  });
  // sources that need the user's own free key (Fingrid, TenneT, Netztransparenz); keys stay in <userData>\keys.json
  const euKeys = europe.keyStore(fs, path.join(app.getPath('userData'), 'keys.json'), safeStorage);
  // Fingrid allows one request every two seconds per key, so keyed calls run one at a time, 25 a minute
  const keyed = europe.keyedFetcher(euKeys, { limit: europe.limiter(25, 1) });
  ipcMain.handle('bmw:euKeys', () => { try { return euKeys.status(); } catch (e) { logError('europe: keys', e); return {}; } });
  ipcMain.handle('bmw:euSetKeys', (_e, src, vals) => { euKeys.set(String(src), vals || null); return euKeys.status(); });
  ipcMain.handle('bmw:euKeyed', async (_e, src, p, q) => {
    try { return await keyed(String(src), String(p), q || {}); }
    catch (e) { return { error: e.message, code: e.code || '' }; }
  });

  // Dashboard builder's AI help: the user's own Claude API key stays in <userData>i.json (encrypted where Windows allows);
  // the page sends only the request body, which ai.js checks before adding the key
  const aiKeys = europe.keyStore(fs, path.join(app.getPath('userData'), 'ai.json'), safeStorage, ai.SOURCES);
  const askClaude = ai.claudeFetcher(aiKeys, { limit: europe.limiter(20, 2) });
  const aiState = () => { const s = aiKeys.status(); return { set: !!s.claude, encrypted: s.encrypted }; };
  ipcMain.handle('bmw:aiStatus', () => { try { return aiState(); } catch (e) { logError('ai: key', e); return { set: false, encrypted: false }; } });
  ipcMain.handle('bmw:aiSetKey', (_e, k) => { aiKeys.set('claude', k ? { key: String(k) } : null); return aiState(); });
  ipcMain.handle('bmw:aiAsk', async (_e, body) => {
    try { return await askClaude(body); }
    catch (e) { return { error: e.message, code: e.code || '' }; }
  });

  // Reports as PDF: the page sends a report's HTML (inline styles, no scripts); it is laid out in a hidden
  // window with JavaScript off, printed to A4 and saved where the user chooses.
  ipcMain.handle('bmw:pdf', async (_e, html, name) => {
    const tmp = path.join(app.getPath('temp'), `constraintiq-report-${process.pid}-${Date.now()}.html`);
    let w = null;
    try {
      const file = String(name || 'constraintiq-report.pdf').replace(/[\\/:*?"<>|]+/g, '-').replace(/\.html?$/i, '').replace(/(\.pdf)?$/i, '.pdf');
      fs.writeFileSync(tmp, String(html || ''), 'utf8');
      w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
      await w.loadFile(tmp);
      const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
      const r = await dialog.showSaveDialog(win && !win.isDestroyed() ? win : undefined, { defaultPath: path.join(app.getPath('downloads'), file), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (r.canceled || !r.filePath) return { canceled: true };
      fs.writeFileSync(r.filePath, pdf);
      return { path: r.filePath };
    } catch (e) { logError('pdf', e); return { error: e.message }; }
    finally { if (w && !w.isDestroyed()) w.destroy(); try { fs.unlinkSync(tmp); } catch (_) {} }
  });

  app.on('second-instance', showWin);
  app.on('before-quit', () => { quitting = true; });
  // Keep running in the tray when the window is hidden.
  app.on('window-all-closed', () => {});

  // Windows only shows toast notifications for apps whose Start menu shortcut carries the app's ID.
  function stampStartMenuShortcut() {
    if (process.platform !== 'win32' || !app.isPackaged) return;
    const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'BM Winners.lnk');
    const icon = path.join(process.resourcesPath, 'icon.ico');
    try {
      shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'update' : 'create', {
        target: process.execPath, appUserModelId: APP_ID, icon, iconIndex: 0, description: 'BM Winners'
      });
    } catch (e) { logError('main', e); }
  }

  app.whenReady().then(() => {
    if (!DEV) stampStartMenuShortcut();
    createWindow();
    createTray();
  });
}
