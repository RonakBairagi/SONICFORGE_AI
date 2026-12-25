'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  shell,
  session,
} = require('electron');
const { LocalStemServerManager } = require('./stem-manager.cjs');
const { DesktopWebRuntime } = require('./server-runner.cjs');

const isDev = !app.isPackaged && process.env.SONICFORGE_DESKTOP_DEV === '1';

let mainWindow = null;
let splashWindow = null;
let tray = null;
let stemManager = null;
let webRuntime = null;
let activeAppBaseUrl = null;
let isQuitting = false;

function getAssetPath(filename) {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'assets', filename);
  }
  return path.join(__dirname, '..', 'assets', filename);
}

function getStemServerDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'local-stem-server');
  }
  return path.join(__dirname, '..', 'local-stem-server');
}

function getStandaloneDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'standalone');
  }
  return path.join(__dirname, '..', 'desktop-dist', 'standalone');
}

function getConfigPath() {
  return path.join(app.getPath('userData'), 'desktop-config.json');
}

function readDesktopConfig() {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function writeDesktopConfig(patch) {
  const prev = readDesktopConfig();
  const next = { ...prev, ...patch };
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isOAuthPopupUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'accounts.google.com' ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.web.app') ||
      host === 'appleid.apple.com' ||
      (activeAppBaseUrl && rawUrl.startsWith(activeAppBaseUrl))
    );
  } catch {
    return false;
  }
}

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 420,
    height: 300,
    frame: false,
    resizable: false,
    center: true,
    transparent: false,
    backgroundColor: '#0c0814',
    icon: getAssetPath(process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
  splashWindow.on('closed', () => {
    splashWindow = null;
  });
}

function buildErrorRecoveryHtml(message) {
  const escaped = String(message || 'Startup error')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `data:text/html;charset=utf-8,${encodeURIComponent(`
    <!doctype html>
    <html>
      <head>
        <title>SonicForge AI — Recovery</title>
        <style>
          body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
                 background:#0c0814; color:#f8f5ff; font-family:system-ui,sans-serif; padding:24px; }
          .box { max-width:520px; background:#171026; border:1px solid rgba(251,191,36,0.3);
                 border-radius:20px; padding:28px; }
          h1 { margin:0 0 8px; font-size:20px; }
          p { font-size:13px; color:#d8b4fe; line-height:1.5; }
          code { display:block; background:#090610; padding:12px; border-radius:10px;
                 font-size:12px; color:#fca5a5; margin:14px 0; white-space:pre-wrap; }
          button { background:linear-gradient(90deg,#7c3aed,#d97706); color:#fff; border:none;
                   padding:10px 18px; border-radius:10px; font-weight:700; cursor:pointer; }
        </style>
      </head>
      <body>
        <div class="box">
          <h1>SonicForge AI Desktop Recovery</h1>
          <p>The local SonicForge runtime encountered an unexpected startup error:</p>
          <code>${escaped}</code>
          <button onclick="location.reload()">Retry Startup</button>
        </div>
      </body>
    </html>
  `)}`;
}

function createApplicationMenu() {
  const navigateTo = (route) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('desktop:navigate', route);
  };

  const template = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Desktop Engine & Backend Settings',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => mainWindow?.webContents.send('desktop:toggle-panel'),
        },
        {
          label: 'Open Stem Jobs Folder',
          click: () => stemManager && shell.openPath(stemManager.storageDir),
        },
        { type: 'separator' },
        process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'Workspaces',
      submenu: [
        { label: 'Dashboard', accelerator: 'CmdOrCtrl+1', click: () => navigateTo('/dashboard') },
        { label: 'AI Music Studio', accelerator: 'CmdOrCtrl+2', click: () => navigateTo('/studio') },
        { label: 'Neural Stem Lab', accelerator: 'CmdOrCtrl+3', click: () => navigateTo('/stems') },
        { label: 'Sonic Mastering Suite', accelerator: 'CmdOrCtrl+4', click: () => navigateTo('/mastering') },
        { label: 'Wellbeing Companion', accelerator: 'CmdOrCtrl+5', click: () => navigateTo('/companion') },
        { label: 'Music Learning Hub', accelerator: 'CmdOrCtrl+6', click: () => navigateTo('/chords') },
        { label: 'SonicPod Companion', accelerator: 'CmdOrCtrl+7', click: () => navigateTo('/sonicpod') },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Back',
          accelerator: 'Alt+Left',
          click: () => {
            if (mainWindow?.webContents.canGoBack()) mainWindow.webContents.goBack();
          },
        },
        {
          label: 'Forward',
          accelerator: 'Alt+Right',
          click: () => {
            if (mainWindow?.webContents.canGoForward()) mainWindow.webContents.goForward();
          },
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev ? [{ role: 'toggleDevTools' }] : []),
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'System Diagnostics',
          click: () => navigateTo('/diagnostics'),
        },
        {
          label: 'Help & Support',
          click: () => navigateTo('/support'),
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createMainWindow(startUrl) {
  const cfg = readDesktopConfig();
  const bounds = cfg.windowBounds || { width: 1360, height: 860 };

  mainWindow = new BrowserWindow({
    title: 'SonicForge AI',
    width: bounds.width || 1360,
    height: bounds.height || 860,
    x: typeof bounds.x === 'number' ? bounds.x : undefined,
    y: typeof bounds.y === 'number' ? bounds.y : undefined,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#0c0814',
    icon: getAssetPath(process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  if (cfg.windowMaximized) {
    mainWindow.maximize();
  }

  // Persist window geometry cleanly without interfering with navigation
  const saveBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    writeDesktopConfig({
      windowMaximized: mainWindow.isMaximized(),
      windowBounds: mainWindow.getNormalBounds(),
    });
  };
  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);
  mainWindow.on('close', saveBounds);

  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
    }
    mainWindow.show();
  });

  // Handle popups cleanly: Firebase Google Auth stays inside popup sharing session; external URLs go to OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isOAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          parent: mainWindow,
          modal: false,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (isAllowedExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Prevent arbitrary in-window navigation away from local SonicForge origin (except OAuth handoffs)
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (activeAppBaseUrl && targetUrl.startsWith(activeAppBaseUrl)) return;
    if (isOAuthPopupUrl(targetUrl)) return;
    event.preventDefault();
    if (isAllowedExternalUrl(targetUrl)) {
      shell.openExternal(targetUrl);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDesc) => {
    // Ignore benign aborts (-3) from quick route transitions
    if (errorCode === -3) return;
    mainWindow?.loadURL(
      buildErrorRecoveryHtml(`Navigation failed (${errorCode}): ${errorDesc}`)
    );
  });

  mainWindow.loadURL(startUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createSystemTray() {
  try {
    const iconPath = getAssetPath(process.platform === 'win32' ? 'icon.ico' : 'tray-icon.png');
    if (!fs.existsSync(iconPath)) return;
    tray = new Tray(iconPath);
    tray.setToolTip('SonicForge AI');
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show SonicForge AI',
        click: () => {
          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
          }
        },
      },
      {
        label: 'Desktop Engine Status',
        click: () => mainWindow?.webContents.send('desktop:toggle-panel'),
      },
      { type: 'separator' },
      { label: 'Quit SonicForge AI', click: () => app.quit() },
    ]);
    tray.setContextMenu(contextMenu);
    tray.on('double-click', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
    });
  } catch {
    // Non-fatal if OS desktop tray unavailable
  }
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:get-info', () => {
    const cfg = readDesktopConfig();
    return {
      isDesktop: true,
      appName: app.getName(),
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      isPackaged: app.isPackaged,
      cloudBackendUrl: cfg.cloudBackendUrl || process.env.SONICFORGE_CLOUD_API_URL || '',
      stemStorageDir: stemManager?.storageDir || '',
    };
  });

  ipcMain.handle('desktop:stem-status', () => {
    return stemManager ? stemManager.getState() : { status: 'stopped' };
  });

  ipcMain.handle('desktop:stem-check', async () => {
    return stemManager ? stemManager.checkEnvironment() : { status: 'stopped' };
  });

  ipcMain.handle('desktop:stem-start', async () => {
    return stemManager ? stemManager.start() : { status: 'error', error: 'Stem manager unavailable' };
  });

  ipcMain.handle('desktop:stem-stop', async () => {
    return stemManager ? stemManager.stop() : { status: 'stopped' };
  });

  ipcMain.handle('desktop:stem-logs', () => {
    return stemManager ? stemManager.getLogs() : [];
  });

  ipcMain.handle('desktop:open-folder', async (_event, kind) => {
    if (!stemManager) return false;
    if (kind === 'storage') {
      fs.mkdirSync(stemManager.storageDir, { recursive: true });
      await shell.openPath(stemManager.storageDir);
      return true;
    }
    if (kind === 'stem-server') {
      await shell.openPath(stemManager.stemDir);
      return true;
    }
    return false;
  });

  ipcMain.handle('desktop:open-external', async (_event, rawUrl) => {
    if (typeof rawUrl === 'string' && isAllowedExternalUrl(rawUrl)) {
      await shell.openExternal(rawUrl);
      return true;
    }
    return false;
  });

  ipcMain.handle('desktop:save-cloud-config', (_event, payload) => {
    const raw = typeof payload?.cloudBackendUrl === 'string' ? payload.cloudBackendUrl.trim() : '';
    if (!raw) {
      writeDesktopConfig({ cloudBackendUrl: '' });
      return { ok: true, cloudBackendUrl: '' };
    }
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, error: 'URL must start with https:// or http://' };
      }
      const normalized = raw.replace(/\/+$/, '');
      writeDesktopConfig({ cloudBackendUrl: normalized });
      return { ok: true, cloudBackendUrl: normalized };
    } catch {
      return { ok: false, error: 'Enter a valid URL (e.g. https://your-app.vercel.app).' };
    }
  });

  ipcMain.handle('desktop:select-audio-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Select Audio File for SonicForge AI',
      properties: ['openFile'],
      filters: [
        { name: 'Audio Files', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'aac'] },
      ],
    });
    if (result.canceled || !result.filePaths?.[0]) {
      return { cancelled: true };
    }
    const filePath = result.filePaths[0];
    const stat = fs.statSync(filePath);
    if (stat.size > 120 * 1024 * 1024) {
      return {
        cancelled: false,
        error: 'Selected audio file exceeds 120 MB limit.',
      };
    }
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap = {
      '.wav': 'audio/wav',
      '.mp3': 'audio/mpeg',
      '.flac': 'audio/flac',
      '.ogg': 'audio/ogg',
      '.m4a': 'audio/mp4',
      '.aac': 'audio/aac',
    };
    const buf = fs.readFileSync(filePath);
    return {
      cancelled: false,
      fileName: path.basename(filePath),
      fileSize: stat.size,
      mimeType: mimeMap[ext] || 'audio/wav',
      bytes: new Uint8Array(buf),
    };
  });
}

// Single instance guarantee
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    app.setName('SonicForge AI');
    createApplicationMenu();

    // Grant localhost camera/microphone permissions cleanly when requested by SonicForge tools
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      const origin = webContents.getURL();
      const isLocal = Boolean(activeAppBaseUrl && origin.startsWith(activeAppBaseUrl));
      if (isLocal && (permission === 'media' || permission === 'clipboard-sanitized-write')) {
        callback(true);
        return;
      }
      callback(false);
    });

    stemManager = new LocalStemServerManager({
      stemDir: getStemServerDir(),
      userDataDir: app.getPath('userData'),
      preferredPort: Number(process.env.LOCAL_STEM_PORT || 8765),
    });

    stemManager.on('status', (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('desktop:stem-status-event', state);
      }
    });

    registerIpcHandlers();
    createSplashWindow();
    createSystemTray();

    try {
      // Check Python / Demucs availability without blocking app startup
      void stemManager.checkEnvironment();

      if (isDev) {
        const devUrl = process.env.SONICFORGE_DESKTOP_DEV_URL || 'http://localhost:3000';
        activeAppBaseUrl = devUrl;
        createMainWindow(devUrl);
      } else {
        webRuntime = new DesktopWebRuntime({
          standaloneDir: getStandaloneDir(),
          getCloudBackendUrl: () => readDesktopConfig().cloudBackendUrl || process.env.SONICFORGE_CLOUD_API_URL || '',
          getStemPort: () => stemManager?.getState().port || 8765,
          hasLocalSecrets: false,
        });
        const localUrl = await webRuntime.start();
        activeAppBaseUrl = localUrl;
        createMainWindow(localUrl);
      }
    } catch (bootErr) {
      if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
      createMainWindow(buildErrorRecoveryHtml(bootErr instanceof Error ? bootErr.message : String(bootErr)));
    }
  });
}

app.on('activate', () => {
  if (!mainWindow && activeAppBaseUrl) {
    createMainWindow(activeAppBaseUrl);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async (event) => {
  if (isQuitting) return;
  event.preventDefault();
  isQuitting = true;
  try {
    if (stemManager) await stemManager.stop();
    if (webRuntime) await webRuntime.stop();
  } finally {
    app.quit();
  }
});
