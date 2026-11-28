// BM Winners: desktop shell (window, tray, single instance, start with Windows)
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');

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
