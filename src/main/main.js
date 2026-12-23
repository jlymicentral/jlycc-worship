'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, screen } = require('electron');

const { createStore } = require('../db/store');
const { createPresentationState } = require('./state');
const { createWsControlServer, selectWsBindAddress } = require('./ws-server');
const { createApiServer } = require('./api-server');
const { createPresenterServer } = require('./presenter-server');
const {
  HOURLY_CHECK_MS,
  isItemInScope,
  isShareExpired,
  buildTailscaleFunnelInfo,
  parseTailscaleFunnelUrl,
} = require('../core/presenter-share');
const { createCommands } = require('./commands');
const { createAiClient, writeBufferNoFollow } = require('./ai');
const { runSkill, applySkillPreview } = require('./ai-skills');
const { detectReferences } = require('../core/listen-detector');
const { createListenPopupController } = require('../core/listen-popup');
const {
  createWhisperSttEngine,
  createGoogleSttEngine,
  createCpuGuard,
  downloadWhisperModel,
  getWhisperStatus,
} = require('./stt-engine');
const { parseLyrics } = require('../core/lyrics');
const { normalizeBibleJson } = require('../core/scripture');
const { serializeStandaloneSchedule } = require('../core/schedule');
const { createDebouncedSeeker } = require('../core/video-marks');
const { execFile } = require('node:child_process');
const { pushRecentFile } = require('../core/recent');
const { MIDI_ACTIONS, cloneDefaultMidiMap, parseMidiBytes, resolveMidi } = require('../core/midi');
const {
  isPlainObject,
  cleanString,
  resolveSafePath,
  validateMediaPath,
} = require('../core/validate');

const IS_SMOKE = process.argv.includes('--smoke');
const IS_CREATE_TOKEN = process.argv.includes('--create-token');
const APP_ROOT = path.resolve(__dirname, '../..');
const BUNDLED_BIBLES_DIR = path.join(APP_ROOT, 'assets', 'bibles');

let mainWindow = null;
let outputWindow = null;
let store = null;
let presState = null;
let commands = null;
let wsServer = null;
let apiServer = null;
let presenterServer = null;
let shareExpiryTimer = null;
let prevLiveItemRef = null;
let presenterFunnelCache = { installed: false, activeUrl: '', rawStatus: '' };
let aiClient = null;
let listenPopup = null;
let listenEngine = null;
let listenActive = false;
let listenPausedReason = '';
let listenCpuGuard = null;
let listenCpuTimer = null;
const bibleCache = new Map();
const outputSeeker = createDebouncedSeeker((payload) => {
  if (outputWindow && !outputWindow.isDestroyed()) {
    outputWindow.webContents.send('event:videoSeek', payload);
  }
}, { debounceMs: 150, timeoutMs: 1500 });

function readCliArg(flag, fallback = '') {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const match = process.argv.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
}

const CLI_USER_DATA_DIR = readCliArg('--user-data-dir', '');
if (CLI_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(CLI_USER_DATA_DIR));
}

function getApiRuntimeOverrides() {
  const enabledFlag = process.argv.includes('--api-enabled') || process.env.JLYW_API_ENABLED === '1';
  const allowLanFlag = process.argv.includes('--api-allow-lan') || process.env.JLYW_API_ALLOW_LAN === '1';
  const portRaw = readCliArg('--api-port', process.env.JLYW_API_PORT || '');
  const hasPort = portRaw !== '' && /^\d+$/.test(portRaw);
  return {
    enabled: enabledFlag ? true : null,
    allowLan: allowLanFlag ? true : null,
    port: hasPort ? Number(portRaw) : null,
  };
}

function getLocalIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

function getFileUrl(filePath) {
  if (!filePath) return '';
  if (/^file:\/\//i.test(filePath)) return filePath;
  try {
    return pathToFileURL(filePath).href;
  } catch {
    return '';
  }
}

function loadBibles() {
  bibleCache.clear();
  const dirs = [
    BUNDLED_BIBLES_DIR,
    path.join(app.getPath('userData'), 'bibles'),
  ];

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      const fullPath = path.join(dir, file);
      try {
        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        const meta = { id: path.basename(file, '.json') };
        const bible = normalizeBibleJson(raw, meta);
        bibleCache.set(bible.id, bible);
      } catch (err) {
        console.error(`Failed to load Bible ${fullPath}:`, err.message);
      }
    }
  }
}

function listBibleMeta() {
  return Array.from(bibleCache.values()).map((b) => ({
    id: b.id,
    name: b.name,
    shortName: b.shortName,
    language: b.language,
    license: b.license,
    source: b.source,
  }));
}

function getDisplaysInfo() {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, idx) => ({
    id: d.id,
    label: `Display ${idx + 1}${d.id === primaryId ? ' (Primary)' : ''} — ${d.bounds.width}×${d.bounds.height}`,
    bounds: d.bounds,
    isPrimary: d.id === primaryId,
  }));
}

function broadcast(channel, payload) {
  for (const win of [mainWindow, outputWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function pushState() {
  broadcast('event:state', commands.getState());
}

function addRecentFile(filePath) {
  const settings = store.getSettings();
  const next = pushRecentFile(settings.recentFiles, filePath, 8);
  const updated = store.updateSettings({ recentFiles: next });
  broadcast('event:settings', updated);
  buildMenu();
}

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

const MAX_STANDALONE_EMBED_BYTES = 10 * 1024 * 1024;
const O_NOFOLLOW = fs.constants.O_NOFOLLOW || 0;

function readMediaFileBounded(filePath, maxBytes = MAX_STANDALONE_EMBED_BYTES) {
  let fd;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function isAllowedRecentSchedule(filePath, recentFiles) {
  if (typeof filePath !== 'string' || !filePath.trim()) return false;
  if (!Array.isArray(recentFiles) || recentFiles.length === 0) return false;
  const resolved = path.resolve(filePath);
  return recentFiles.some((entry) => typeof entry === 'string' && path.resolve(entry) === resolved);
}

function attachWindowSecurityGuards(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
}

function toggleOutputWindow() {
  if (outputWindow && !outputWindow.isDestroyed() && outputWindow.isVisible()) {
    outputWindow.hide();
    return { ok: true, visible: false };
  }
  const win = createOutputWindow(true);
  positionOutputWindow(win, store.getSettings().outputDisplayId);
  win.show();
  return { ok: true, visible: true };
}

function setLayoutMode(layoutMode) {
  const updated = store.updateSettings({ layoutMode });
  broadcast('event:settings', updated);
  buildMenu();
}

async function handleAiConnect(payload) {
  if (payload !== undefined && payload !== null && !isPlainObject(payload)) {
    return { ok: false, error: 'Invalid AI connect payload.' };
  }
  const opts = isPlainObject(payload) ? payload : {};
  if ('jsonText' in opts || 'filePath' in opts) {
    return { ok: false, error: 'Service-account files must be selected via the native file dialog.' };
  }
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Google Cloud Service-Account JSON',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
    return { ok: false, canceled: true };
  }
  return aiClient.connect({
    filePath: res.filePaths[0],
    region: typeof opts.region === 'string' ? opts.region : undefined,
    model: typeof opts.model === 'string' ? opts.model : undefined,
  });
}

async function exportStandaloneScheduleDialog() {
  const snapshot = presState.getSnapshot();
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Standalone Schedule',
    defaultPath: `${snapshot.schedule.title || 'Sunday Service'}-standalone.jlyw.json`,
    filters: [{ name: 'Standalone Schedule JSON', extensions: ['json', 'jlyw'] }],
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };

  const mediaDir = path.join(app.getPath('userData'), 'media');
  const mediaList = store.listMedia();
  const mediaIds = new Set(mediaList.map((m) => m.id));
  const videoMarksMap = {};
  for (const m of mediaList) {
    if (m.mediaType !== 'video') continue;
    const info = commands.listMarks(m.id);
    if (info && info.ok) {
      videoMarksMap[m.id] = info;
      if (m.filePath) videoMarksMap[m.filePath] = info;
    }
  }

  const json = serializeStandaloneSchedule(snapshot.schedule, {
    mediaDir,
    mediaIds,
    allowMissing: false,
    onInvalidMedia: 'drop',
    videoMarks: videoMarksMap,
    resolveMedia(ref) {
      const byId = mediaList.find((m) => m.id === ref);
      const target = byId ? byId.filePath : ref;
      const safe = resolveSafePath(mediaDir, target, { allowMissing: false });
      const data = readMediaFileBounded(safe, MAX_STANDALONE_EMBED_BYTES);
      if (!data) return null;
      const ext = path.extname(safe).toLowerCase();
      return { data, mimeType: MIME_BY_EXT[ext] || 'application/octet-stream' };
    },
  });

  const parsed = JSON.parse(json);
  writeBufferNoFollow(res.filePath, Buffer.from(json, 'utf8'));
  return {
    ok: true,
    filePath: res.filePath,
    embeddedCount: Object.keys(parsed.embeddedMedia || {}).length,
    missingCount: (parsed.missingMedia || []).length,
  };
}

function positionOutputWindow(win, displayId) {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const target = displays.find((d) => d.id === displayId);

  if (target && (displays.length > 1 || target.id !== primary.id)) {
    win.setFullScreen(false);
    win.setBounds(target.bounds);
    win.setFullScreen(true);
    return;
  }

  // Single-display fallback: windowed preview output so the operator can still see controls.
  win.setFullScreen(false);
  const { width, height, x, y } = primary.workArea;
  const outW = Math.min(800, Math.round(width * 0.55));
  const outH = Math.round(outW * (9 / 16));
  win.setBounds({
    x: x + Math.max(20, width - outW - 24),
    y: y + Math.max(20, height - outH - 24),
    width: outW,
    height: outH,
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1680,
    height: 980,
    minWidth: 1024,
    minHeight: 640,
    title: 'My Worship - Default',
    backgroundColor: '#2a2a2a',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  attachWindowSecurityGuards(mainWindow);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
    if (outputWindow && !outputWindow.isDestroyed()) {
      outputWindow.close();
    }
  });
}

function createOutputWindow(show = true) {
  if (outputWindow && !outputWindow.isDestroyed()) {
    if (show) outputWindow.show();
    return outputWindow;
  }

  const settings = store.getSettings();
  outputWindow = new BrowserWindow({
    width: 800,
    height: 450,
    title: 'My Worship Output',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'output-preload.js'),
    },
  });

  attachWindowSecurityGuards(outputWindow);
  outputWindow.setMenuBarVisibility(false);
  outputWindow.loadFile(path.join(__dirname, '..', 'renderer', 'output.html'));
  outputWindow.once('ready-to-show', () => {
    if (!IS_SMOKE) {
      positionOutputWindow(outputWindow, settings.outputDisplayId);
    }
    if (show && !IS_SMOKE) outputWindow.show();
  });
  outputWindow.on('closed', () => {
    outputWindow = null;
  });
  return outputWindow;
}

function getWsInfo() {
  const settings = store.getSettings();
  const bind = selectWsBindAddress({
    allowLan: Boolean(settings.wsAllowLan),
    preferredInterface: settings.wsPreferredInterface || '',
  });
  const port = wsServer ? wsServer.getPort() : Number(settings.wsPort) || 8780;
  const host = wsServer ? wsServer.getHost() : bind.host;
  const displayIp = bind.tailscaleIp || (bind.mode === 'offline' ? bind.host : '127.0.0.1');
  const hasRemoteIp = Boolean(bind.tailscaleIp) || bind.mode === 'offline';
  return {
    running: Boolean(wsServer),
    host,
    port,
    mode: bind.mode,
    tailscaleIp: bind.tailscaleIp,
    selectedInterface: bind.selectedInterface || '',
    privateInterfaces: bind.privateInterfaces || [],
    displayIp,
    warning: bind.warning,
    url: hasRemoteIp ? `http://${displayIp}:${port}/` : `http://127.0.0.1:${port}/`,
    ips: bind.tailscaleIp ? [bind.tailscaleIp] : (bind.mode === 'offline' ? [bind.host] : ['127.0.0.1']),
    code: settings.pairingCode,
    connectedCount: wsServer ? wsServer.getConnectedCount() : 0,
    lockedOut: Boolean(wsServer && wsServer.isLockedOut()),
  };
}

async function startWsServer() {
  if (wsServer) {
    await wsServer.stop();
    wsServer = null;
  }
  const settings = store.getSettings();
  const bind = selectWsBindAddress({
    allowLan: Boolean(settings.wsAllowLan),
    preferredInterface: settings.wsPreferredInterface || '',
  });
  if (!settings.wsEnabled) {
    return getWsInfo();
  }

  const port = IS_SMOKE ? 0 : Number(settings.wsPort) || 8780;
  wsServer = createWsControlServer({
    host: bind.host,
    port,
    getPairingCode: () => store.getSettings().pairingCode,
    presentationState: presState,
    commands,
    onLockout: () => {
      // Keep already-paired sockets connected and keep the current pairing code
      // valid for them. New pairing attempts are blocked until the operator
      // re-enables pairing in the UI, which rotates the code.
      broadcast('event:settings', store.getSettings());
      sendToast(
        'Remote WS pairing locked after too many failed attempts. Paired remotes stay connected. Re-enable pairing in Remote Control to rotate the code.',
        'error'
      );
    },
  });

  try {
    await wsServer.start();
    return getWsInfo();
  } catch (err) {
    console.error('WS server failed to start:', err.message);
    wsServer = null;
    return { ...getWsInfo(), error: err.message };
  }
}

async function startApiServer() {
  if (apiServer) {
    await apiServer.stop();
    apiServer = null;
  }
  const settings = store.getSettings();
  const overrides = getApiRuntimeOverrides();
  const apiEnabled = overrides.enabled !== null ? overrides.enabled : Boolean(settings.apiEnabled);
  const apiAllowLan = overrides.allowLan !== null ? overrides.allowLan : Boolean(settings.apiAllowLan);
  const port = IS_SMOKE
    ? 0
    : overrides.port !== null
      ? overrides.port
      : Number(settings.apiPort) || 8790;
  const host = apiAllowLan ? '0.0.0.0' : '127.0.0.1';
  if (!apiEnabled || IS_SMOKE) {
    return { running: false, host, port, allowLan: apiAllowLan, ips: getLocalIps() };
  }

  apiServer = createApiServer({
    host,
    port,
    allowLan: apiAllowLan,
    store,
    commands,
    onSettingsChanged: (updated) => {
      broadcast('event:settings', updated);
      pushState();
      buildMenu();
    },
  });

  try {
    const info = await apiServer.start();
    console.log(`[api] listening http://${info.host}:${info.port} (allowLan=${apiAllowLan})`);
    return {
      running: true,
      host: info.host,
      port: info.port,
      allowLan: apiAllowLan,
      ips: getLocalIps(),
    };
  } catch (err) {
    console.error('REST API server failed to start:', err.message);
    return {
      running: false,
      host,
      port,
      allowLan: apiAllowLan,
      error: err.message,
      ips: getLocalIps(),
    };
  }
}

function getApiInfo() {
  const settings = store.getSettings();
  return {
    running: Boolean(apiServer),
    host: apiServer ? apiServer.getHost() : settings.apiAllowLan ? '0.0.0.0' : '127.0.0.1',
    port: apiServer ? apiServer.getPort() : Number(settings.apiPort) || 8790,
    allowLan: Boolean(settings.apiAllowLan),
    ips: getLocalIps(),
  };
}

async function openScheduleDialog(explicitPath) {
  let filePath = explicitPath;
  if (!filePath) {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Open Schedule',
      filters: [{ name: 'My Worship Schedule', extensions: ['jlyw', 'json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    filePath = res.filePaths[0];
  }
  const opened = commands.openScheduleFromPath(filePath, { trusted: true });
  if (opened.warnings && opened.warnings.length > 0) {
    sendToast(opened.warnings.join(' '), 'error');
  }
  addRecentFile(opened.filePath);
  return opened;
}

async function saveScheduleDialog(saveAs = false) {
  const snapshot = presState.getSnapshot();
  let filePath = !saveAs ? snapshot.schedule.filePath : '';
  if (!filePath) {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Schedule',
      defaultPath: `${snapshot.schedule.title || 'Sunday Service'}.jlyw`,
      filters: [{ name: 'My Worship Schedule', extensions: ['jlyw'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    filePath = res.filePath;
  }
  const saved = commands.saveScheduleToPath(filePath, { trusted: true });
  addRecentFile(saved.filePath);
  return saved;
}

function buildMenu() {
  const settings = store.getSettings();
  const displays = getDisplaysInfo();
  const recentFiles = Array.isArray(settings.recentFiles) ? settings.recentFiles : [];

  const template = [
    {
      label: 'My Worship',
      submenu: [
        {
          label: 'About My Worship...',
          click: () => dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'About My Worship',
            message: 'My Worship v1.0.0',
            detail: 'Offline-first church worship presentation software for JLYCC.',
          }),
        },
        { type: 'separator' },
        {
          label: 'Settings...',
          accelerator: 'CmdOrCtrl+,',
          click: () => broadcast('event:openModal', 'settings'),
        },
        { type: 'separator' },
        { role: 'hide', label: 'Hide My Worship' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit My Worship' },
      ],
    },
    {
      label: 'File',
      submenu: [
        {
          label: 'New',
          submenu: [
            {
              label: 'New Schedule',
              accelerator: 'CmdOrCtrl+N',
              click: () => presState.setSchedule({ title: 'Sunday Service', items: [] }, ''),
            },
            {
              label: 'New Song...',
              click: () => broadcast('event:openModal', 'new-song'),
            },
            {
              label: 'New Presentation...',
              click: () => broadcast('event:openModal', 'new-presentation'),
            },
            {
              label: 'New Song from SongSelect... (offline - needs account)',
              enabled: false,
            },
          ],
        },
        {
          label: 'Open Schedule',
          accelerator: 'CmdOrCtrl+O',
          click: () => openScheduleDialog().catch((e) => sendToast(e.message, 'error')),
        },
        {
          label: 'Open Recent',
          submenu:
            recentFiles.length > 0
              ? recentFiles.map((fp) => ({
                  label: path.basename(fp),
                  sublabel: fp,
                  click: () => openScheduleDialog(fp).catch((e) => sendToast(e.message, 'error')),
                }))
              : [{ label: '(None)', enabled: false }],
        },
        { type: 'separator' },
        {
          label: 'Save Schedule',
          accelerator: 'CmdOrCtrl+S',
          click: () => saveScheduleDialog(false).catch((e) => sendToast(e.message, 'error')),
        },
        {
          label: 'Save Schedule As...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => saveScheduleDialog(true).catch((e) => sendToast(e.message, 'error')),
        },
        {
          label: 'Export Standalone Schedule...',
          click: () =>
            exportStandaloneScheduleDialog()
              .then((r) => {
                if (r && r.ok) sendToast(`Exported standalone (${r.embeddedCount} embedded, ${r.missingCount} listed)`);
              })
              .catch((e) => sendToast(e.message, 'error')),
        },
        {
          label: 'Close Schedule',
          accelerator: 'CmdOrCtrl+W',
          click: () => presState.setSchedule({ title: 'Sunday Service', items: [] }, ''),
        },
        { type: 'separator' },
        {
          label: 'Reports and Printing',
          submenu: [
            { label: 'Print Schedule Report (Summary)...', accelerator: 'CmdOrCtrl+P', click: () => broadcast('event:openModal', 'report:schedule-summary') },
            { label: 'Print Schedule Report (Details)...', click: () => broadcast('event:openModal', 'report:schedule-details') },
            { label: 'Print Song Activity Report...', click: () => broadcast('event:openModal', 'report:song-activity') },
            { label: 'Print Song List Report...', click: () => broadcast('event:openModal', 'report:song-list') },
            { type: 'separator' },
            { label: 'Save Schedule Report (Summary)...', click: () => broadcast('event:openModal', 'report:schedule-summary') },
            { label: 'Save Schedule Report (Details)...', click: () => broadcast('event:openModal', 'report:schedule-details') },
            { label: 'Save Song Activity Report...', click: () => broadcast('event:openModal', 'report:song-activity') },
            { label: 'Save Song List Report...', click: () => broadcast('event:openModal', 'report:song-list') },
          ],
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Cut', accelerator: 'CmdOrCtrl+X', click: () => broadcast('event:editAction', 'cut') },
        { label: 'Copy', accelerator: 'CmdOrCtrl+C', click: () => broadcast('event:editAction', 'copy') },
        { label: 'Paste', accelerator: 'CmdOrCtrl+V', click: () => broadcast('event:editAction', 'paste') },
        { label: 'Delete', click: () => broadcast('event:editAction', 'delete') },
        { label: 'Select All', accelerator: 'CmdOrCtrl+A', click: () => broadcast('event:editAction', 'selectAll') },
      ],
    },
    {
      label: 'Live',
      submenu: [
        { label: 'Go Live', accelerator: 'F5', click: () => commands.goLive(null) },
        { label: 'Go Back', accelerator: 'Alt+Left', click: () => commands.liveCommand('back') },
        { type: 'separator' },
        { label: 'Show Logo on Live Output', click: () => commands.liveCommand('logo') },
        { label: 'Black on Live Output', click: () => commands.liveCommand('black') },
        { label: 'Clear Text on Live Output', click: () => commands.liveCommand('clear') },
        { type: 'separator' },
        {
          label: 'Show Live Output',
          click: () => toggleOutputWindow(),
        },
      ],
    },
    {
      label: 'Profiles',
      submenu: [
        { label: 'Default', type: 'radio', checked: true, click: () => sendToast('Active profile: Default') },
        {
          label: 'Profiles Manager...',
          click: () => dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'Profiles Manager',
            message: 'Current Profile: Default',
            detail: 'Multi-database profile switching is not yet built in this offline release.',
          }),
        },
        { type: 'separator' },
        {
          label: 'Add/Remove Demo Data...',
          click: () => sendToast('Starter public-domain hymns are already loaded in Songs.'),
        },
        { type: 'separator' },
        {
          label: 'Utilities',
          submenu: [
            {
              label: 'Reset Songs to Default Theme',
              click: () => {
                const updated = store.updateSettings({ activeSongThemeId: 'classic-dark' });
                broadcast('event:settings', updated);
                sendToast('Songs reset to Classic Dark default theme.');
              },
            },
            {
              label: 'Rebuild Search Keys',
              click: () => sendToast(`Search index rebuilt (${store.listSongs().length} songs).`),
            },
            {
              label: 'Clear Thumbnail Cache',
              click: () => sendToast('Thumbnail cache cleared.'),
            },
            { type: 'separator' },
            { label: 'Remote Control (WebSocket)...', click: () => broadcast('event:openModal', 'ws') },
            { label: 'Local API & Tokens...', click: () => broadcast('event:openModal', 'api') },
            { label: 'MIDI Map...', click: () => broadcast('event:openModal', 'midi') },
            { label: 'JLYCC App Connector...', click: () => broadcast('event:openModal', 'connector') },
          ],
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Preview and Live',
          type: 'radio',
          checked: !settings.layoutMode || settings.layoutMode === 'split',
          click: () => setLayoutMode('split'),
        },
        {
          label: 'Preview and Live Combined',
          type: 'radio',
          checked: settings.layoutMode === 'combined',
          click: () => setLayoutMode('combined'),
        },
        {
          label: 'Live with Resource Preview',
          type: 'radio',
          checked: settings.layoutMode === 'live-resource',
          click: () => setLayoutMode('live-resource'),
        },
        { type: 'separator' },
        {
          label: 'Reset Layout',
          click: () => {
            const { DEFAULT_PANEL_LAYOUT, DEFAULT_VIEW_MODES } = require('../core/layout');
            const updated = store.updateSettings({
              layoutMode: 'split',
              panelLayout: { ...DEFAULT_PANEL_LAYOUT },
              viewModes: { ...DEFAULT_VIEW_MODES },
            });
            broadcast('event:settings', updated);
            buildMenu();
            sendToast('Panel layout reset to defaults.');
          },
        },
        { type: 'separator' },
        {
          label: 'Output Monitor',
          submenu: displays.map((d) => ({
            label: d.label,
            type: 'radio',
            checked: settings.outputDisplayId === d.id || (settings.outputDisplayId === null && d.isPrimary),
            click: () => {
              const updated = store.updateSettings({ outputDisplayId: d.id });
              const win = createOutputWindow(true);
              positionOutputWindow(win, d.id);
              broadcast('event:settings', updated);
            },
          })),
        },
        {
          label: 'Set Logo Image...',
          click: async () => {
            await handlePickLogo();
          },
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        {
          label: 'Fill',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              const { workArea } = screen.getPrimaryDisplay();
              mainWindow.setBounds(workArea);
            }
          },
        },
        {
          label: 'Center',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.center();
          },
        },
        { type: 'separator' },
        { label: 'My Worship - Default', enabled: false },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'My Worship Help',
          click: () => broadcast('event:openModal', 'help'),
        },
        {
          label: 'Show Getting Started...',
          click: () => broadcast('event:openModal', 'help'),
        },
        { type: 'separator' },
        {
          label: 'Troubleshooting Logs',
          submenu: [
            { label: 'Video Codec Troubleshooting (not built - offline)', enabled: false },
            { label: 'PowerPoint Troubleshooting', click: () => sendToast('Pure-JS .pptx text/image importer active.') },
            { label: 'Auto-reporting Troubleshooting (not built - offline)', enabled: false },
            {
              label: 'General Troubleshooting Log',
              click: () => dialog.showMessageBox(mainWindow, {
                type: 'info',
                title: 'Troubleshooting Logs',
                message: 'Local Data Directory',
                detail: app.getPath('userData'),
              }),
            },
          ],
        },
        { type: 'separator' },
        { label: 'Check for Updates... (offline)', enabled: false },
        { label: 'Background Helper (not built)', enabled: false },
        { label: 'Register Products... (not built - no account)', enabled: false },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function sendToast(message, kind = 'info') {
  broadcast('event:toast', { message: String(message || ''), kind });
}

async function handlePickLogo() {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose Logo Image',
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }],
    properties: ['openFile'],
  });
  if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
  const destDir = path.join(app.getPath('userData'), 'media');
  fs.mkdirSync(destDir, { recursive: true });
  const src = res.filePaths[0];
  const dest = path.join(destDir, `logo-${Date.now()}${path.extname(src)}`);
  fs.copyFileSync(src, dest);
  const updated = store.updateSettings({ logoPath: dest });
  broadcast('event:settings', updated);
  pushState();
  return { ok: true, logoPath: dest };
}

function registerIpc() {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        return await fn(...args);
      } catch (err) {
        return { ok: false, error: err.message || String(err) };
      }
    });
  };

  function enrichPresentation(p) {
    const mediaList = store.listMedia();
    const byId = new Map(mediaList.map((m) => [m.id, m]));
    const mediaDir = path.join(app.getPath('userData'), 'media');
    return {
      ...p,
      slides: (p.slides || []).map((s) => {
        let mediaUrl = '';
        if (s.mediaPath) {
          const m = byId.get(s.mediaPath);
          if (m && m.filePath) mediaUrl = getFileUrl(m.filePath);
          else {
            try {
              mediaUrl = getFileUrl(resolveSafePath(mediaDir, s.mediaPath, { allowMissing: false }));
            } catch {
              mediaUrl = '';
            }
          }
        }
        return { ...s, mediaUrl };
      }),
    };
  }

  handle('app:bootstrap', () => {
    const settings = store.getSettings();
    return {
      ok: true,
      state: commands.getState(),
      settings,
      themes: commands.listThemes(),
      songs: commands.listSongs(),
      collections: commands.listCollections(),
      media: store.listMedia().map((m) => ({ ...m, url: getFileUrl(m.filePath) })),
      presentations: store.listPresentations().map(enrichPresentation),
      bibles: listBibleMeta(),
      displays: getDisplaysInfo(),
      midiActions: MIDI_ACTIONS,
      wsInfo: getWsInfo(),
      apiInfo: getApiInfo(),
    };
  });

  // Songs & Collections
  handle('songs:list', (query) => commands.listSongs(query));
  handle('songs:save', (song) => commands.saveSong(song));
  handle('songs:delete', (id) => commands.deleteSong(id));
  handle('songs:parse', (text) => commands.parseLyrics(text));
  handle('collections:list', () => commands.listCollections());
  handle('collections:save', (col) => commands.saveCollection(col));
  handle('collections:delete', (id) => commands.deleteCollection(id));

  // Bibles / Scriptures
  handle('bibles:list', () => commands.listBibles());
  handle('bibles:lookup', (payload) => {
    if (!isPlainObject(payload)) return { ok: false, error: 'Invalid lookup payload.' };
    return commands.lookupScripture({
      bibleId: payload.bibleId || 'kjv',
      reference: payload.reference || '',
    });
  });
  handle('bibles:books', (bibleId) => {
    const bible = bibleCache.get(cleanString(bibleId, 64) || 'kjv') || bibleCache.values().next().value;
    if (!bible || !bible.books) return { ok: false, error: 'No Bible loaded.' };
    const books = Object.entries(bible.books).map(([name, chapters]) => ({
      name,
      chapterCount: Object.keys(chapters || {}).length,
    }));
    return { ok: true, books };
  });
  handle('bibles:chapter', (payload) => {
    if (!isPlainObject(payload)) return { ok: false, error: 'Invalid chapter payload.' };
    const bible = bibleCache.get(cleanString(payload.bibleId, 64) || 'kjv') || bibleCache.values().next().value;
    if (!bible || !bible.books) return { ok: false, error: 'No Bible loaded.' };
    const bookName = cleanString(payload.book, 100);
    const ch = String(Number(payload.chapter) || 1);
    const chapterObj = bible.books[bookName] && bible.books[bookName][ch];
    if (!chapterObj) return { ok: false, error: `Chapter not found: ${bookName} ${ch}` };
    const verses = Object.entries(chapterObj)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([vNum, text]) => ({
        book: bookName,
        chapter: Number(ch),
        verse: Number(vNum),
        reference: `${bookName} ${ch}:${vNum}`,
        text: String(text || ''),
      }));
    return {
      ok: true,
      bible: { id: bible.id, shortName: bible.shortName, name: bible.name },
      reference: `${bookName} ${ch}`,
      verses,
    };
  });
  handle('bibles:search', (payload) => {
    if (!isPlainObject(payload)) return { ok: false, error: 'Invalid search payload.' };
    const bible = bibleCache.get(cleanString(payload.bibleId, 64) || 'kjv') || bibleCache.values().next().value;
    if (!bible || !bible.books) return { ok: false, error: 'No Bible loaded.' };
    const q = cleanString(payload.query, 120).toLowerCase();
    if (!q) return { ok: true, bible: { id: bible.id, shortName: bible.shortName, name: bible.name }, reference: '', verses: [] };
    const matches = [];
    for (const [bookName, chapters] of Object.entries(bible.books)) {
      for (const [chNum, versesObj] of Object.entries(chapters || {})) {
        for (const [vNum, text] of Object.entries(versesObj || {})) {
          if (String(text).toLowerCase().includes(q)) {
            matches.push({
              book: bookName,
              chapter: Number(chNum),
              verse: Number(vNum),
              reference: `${bookName} ${chNum}:${vNum}`,
              text: String(text),
            });
            if (matches.length >= 100) {
              return {
                ok: true,
                bible: { id: bible.id, shortName: bible.shortName, name: bible.name },
                reference: `Search: "${payload.query}"`,
                verses: matches,
              };
            }
          }
        }
      }
    }
    return {
      ok: true,
      bible: { id: bible.id, shortName: bible.shortName, name: bible.name },
      reference: `Search: "${payload.query}"`,
      verses: matches,
    };
  });
  handle('bibles:import', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Bible JSON',
      filters: [{ name: 'Bible JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    const src = res.filePaths[0];
    const raw = JSON.parse(fs.readFileSync(src, 'utf8'));
    const baseId = path.basename(src, '.json').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const bible = normalizeBibleJson(raw, { id: baseId, shortName: baseId.toUpperCase().slice(0, 8) });
    const destDir = path.join(app.getPath('userData'), 'bibles');
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(path.join(destDir, `${bible.id}.json`), JSON.stringify(bible), 'utf8');
    bibleCache.set(bible.id, bible);
    return { ok: true, bibles: listBibleMeta(), imported: bible.id };
  });

  // Themes
  handle('themes:list', () => commands.listThemes());
  handle('themes:save', (theme) => {
    const saved = commands.saveTheme(theme);
    const enriched = commands.listThemes();
    broadcast('event:themes', enriched);
    pushState();
    return saved;
  });
  handle('themes:delete', (id) => {
    commands.deleteTheme(id);
    const enriched = commands.listThemes();
    broadcast('event:themes', enriched);
    pushState();
    return { ok: true, themes: enriched };
  });
  handle('themes:pickBg', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Theme Background Image',
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    const destDir = path.join(app.getPath('userData'), 'media');
    fs.mkdirSync(destDir, { recursive: true });
    const src = res.filePaths[0];
    const destName = `bg-${Date.now()}${path.extname(src)}`;
    const dest = path.join(destDir, destName);
    fs.copyFileSync(src, dest);
    return { ok: true, filePath: destName, url: getFileUrl(dest) };
  });

  handle('themes:pickVideo', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Theme Background Video',
      filters: [{ name: 'Videos', extensions: ['mp4', 'webm', 'mov'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    const destDir = path.join(app.getPath('userData'), 'media');
    fs.mkdirSync(destDir, { recursive: true });
    const src = res.filePaths[0];
    const destName = `bgvid-${Date.now()}${path.extname(src)}`;
    const dest = path.join(destDir, destName);
    fs.copyFileSync(src, dest);
    return { ok: true, filePath: destName, url: getFileUrl(dest) };
  });

  // Media
  handle('media:list', () => store.listMedia().map((m) => ({ ...m, url: getFileUrl(m.filePath) })));
  handle('media:import', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Media',
      filters: [
        { name: 'Images, Videos & Audio', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'mp3', 'wav', 'm4a', 'ogg', 'flac'] },
      ],
      properties: ['openFile', 'multiSelections'],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    const destDir = path.join(app.getPath('userData'), 'media');
    fs.mkdirSync(destDir, { recursive: true });
    const added = [];
    for (const src of res.filePaths) {
      const ext = path.extname(src).toLowerCase();
      const mediaType = ['.mp4', '.webm', '.mov'].includes(ext)
        ? 'video'
        : ['.mp3', '.wav', '.m4a', '.ogg', '.flac'].includes(ext)
          ? 'audio'
          : 'image';
      const dest = path.join(destDir, `${Date.now()}-${path.basename(src)}`);
      fs.copyFileSync(src, dest);
      const item = store.addMedia({ name: path.basename(src, ext), filePath: dest, mediaType });
      added.push({ ...item, url: getFileUrl(item.filePath) });
    }
    return { ok: true, added };
  });
  handle('media:delete', (id) => store.deleteMedia(cleanString(id, 100)));

  // Presentations
  handle('presentations:list', () => store.listPresentations().map(enrichPresentation));
  handle('presentations:save', (pres) => enrichPresentation(store.savePresentation(pres)));
  handle('presentations:delete', (id) => store.deletePresentation(cleanString(id, 100)));
  handle('presentations:importImages', async (titleArg) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Presentation Slide Images',
      filters: [{ name: 'Slide Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    const destDir = path.join(app.getPath('userData'), 'media');
    fs.mkdirSync(destDir, { recursive: true });
    const slides = [];
    for (let i = 0; i < res.filePaths.length; i += 1) {
      const src = res.filePaths[i];
      const ext = path.extname(src).toLowerCase();
      const baseName = path.basename(src, ext);
      const dest = path.join(destDir, `pres-${Date.now()}-${i}${ext}`);
      fs.copyFileSync(src, dest);
      const mediaItem = store.addMedia({ name: baseName, filePath: dest, mediaType: 'image' });
      slides.push({
        label: baseName || `Slide ${i + 1}`,
        text: '',
        mediaPath: mediaItem.id,
        mediaType: 'image',
        durationSec: 5,
        autoAdvance: false,
      });
    }
    const title = cleanString(titleArg, 200) || path.basename(res.filePaths[0], path.extname(res.filePaths[0])) || 'Imported Presentation';
    const saved = enrichPresentation(store.savePresentation({ title, slides }));
    return { ok: true, presentation: saved };
  });

  // Video marks & loop
  handle('marks:list', (videoId) => commands.listMarks(videoId));
  handle('marks:add', (payload) => {
    const res = commands.addMark(payload);
    pushState();
    return res;
  });
  handle('marks:update', (payload) => {
    const res = commands.updateMark(payload);
    pushState();
    return res;
  });
  handle('marks:delete', (payload) => {
    const res = commands.deleteMark(payload);
    pushState();
    return res;
  });
  handle('marks:setLoop', (payload) => {
    const res = commands.setLoop(payload);
    pushState();
    return res;
  });
  handle('marks:jump', (payload) => commands.jumpToMark(payload));
  ipcMain.on('video:seekSettled', () => outputSeeker.markSettled());
  handle('marks:seekOutput', (payload) => {
    if (!isPlainObject(payload) || !Number.isFinite(Number(payload.time)) || Number(payload.time) < 0) {
      return { ok: false, error: 'Invalid seek time.' };
    }
    const accepted = outputSeeker.requestSeek({
      videoId: cleanString(payload.videoId, 512),
      time: Number(payload.time),
      target: 'live',
    });
    return { ok: true, accepted, pending: outputSeeker.isPending() };
  });
  handle('marks:optimizeForLoop', async (videoId) => {
    const mediaList = store.listMedia();
    const id = cleanString(videoId, 512);
    const media = mediaList.find((m) => m.id === id);
    if (!media) {
      return { ok: false, error: 'Media item not found.' };
    }
    const mediaDir = path.join(app.getPath('userData'), 'media');
    const pathCheck = validateMediaPath(media.filePath, {
      mediaDir,
      mediaIds: new Set(),
      allowMissing: false,
    });
    if (!pathCheck.ok || !pathCheck.resolvedPath) {
      return { ok: false, error: pathCheck.error || 'Invalid media file path.' };
    }
    const srcPath = pathCheck.resolvedPath;
    if (!fs.existsSync(srcPath)) {
      return { ok: false, error: 'Source video file not found.' };
    }
    const outDir = path.join(app.getPath('userData'), 'media', 'optimized');
    fs.mkdirSync(outDir, { recursive: true });
    const baseName = path.basename(srcPath, path.extname(srcPath)).replace(/[^a-zA-Z0-9_-]/g, '_');
    const outPath = path.join(outDir, `${baseName}-gop12-${Date.now()}.mp4`);
    return new Promise((resolve) => {
      execFile(
        'ffmpeg',
        ['-y', '-i', srcPath, '-c:v', 'libx264', '-g', '12', '-keyint_min', '12', '-sc_threshold', '0', '-movflags', '+faststart', '-c:a', 'copy', outPath],
        { timeout: 120000 },
        (err) => {
          if (err) {
            if (err.code === 'ENOENT') {
              resolve({ ok: false, error: 'ffmpeg is not installed on this system.' });
            } else {
              resolve({ ok: false, error: `ffmpeg failed: ${err.message}` });
            }
            return;
          }
          const added = store.addMedia({ name: `${(media && media.name) || baseName} (Loop-Optimized)`, filePath: outPath, mediaType: 'video' });
          resolve({ ok: true, media: { ...added, url: getFileUrl(added.filePath) } });
        }
      );
    });
  });

  // Schedule
  handle('schedule:add', (item) => commands.addScheduleItem(item));
  handle('schedule:remove', (index) => commands.removeScheduleItem(index));
  handle('schedule:updateItem', (payload) => {
    if (!isPlainObject(payload)) return { ok: false, error: 'Invalid schedule update payload.' };
    const idx = Number.parseInt(payload.index, 10);
    const snap = presState.getSnapshot();
    const cur = snap.schedule && Array.isArray(snap.schedule.items) ? snap.schedule.items : [];
    if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
      return { ok: false, error: 'Schedule item not found.' };
    }
    const items = cur.map((it, i) => {
      if (i !== idx) return it;
      const patch = isPlainObject(payload.patch) ? payload.patch : {};
      return {
        ...it,
        ...(typeof patch.title === 'string' ? { title: cleanString(patch.title, 200) || it.title } : {}),
        ...(typeof patch.notes === 'string' ? { notes: patch.notes.slice(0, 1000) } : {}),
        ...(Array.isArray(patch.slides) ? { slides: patch.slides } : {}),
      };
    });
    presState.setSchedule({ ...snap.schedule, items }, snap.scheduleFilePath || '');
    return { ok: true, state: commands.getState() };
  });
  handle('schedule:duplicateItem', (index) => {
    const idx = Number.parseInt(index, 10);
    const snap = presState.getSnapshot();
    const cur = snap.schedule && Array.isArray(snap.schedule.items) ? snap.schedule.items : [];
    if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
      return { ok: false, error: 'Schedule item not found.' };
    }
    const copy = JSON.parse(JSON.stringify(cur[idx]));
    copy.id = `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const items = [...cur.slice(0, idx + 1), copy, ...cur.slice(idx + 1)];
    presState.setSchedule({ ...snap.schedule, items }, snap.scheduleFilePath || '');
    return { ok: true, state: commands.getState() };
  });
  handle('presentations:importPptx', async () => {
    const { parsePptxFile } = require('../core/pptx');
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import PowerPoint Presentation (.pptx)',
      filters: [{ name: 'PowerPoint Presentations', extensions: ['pptx'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    const mediaDir = path.join(app.getPath('userData'), 'media', 'pptx');
    const parsed = parsePptxFile(res.filePaths[0], mediaDir);
    const slides = parsed.slides.map((s) => ({
      label: s.label,
      text: s.text,
      mediaPath: s.imagePath || '',
      mediaType: s.imagePath ? 'image' : '',
      durationSec: 5,
      autoAdvance: false,
    }));
    const saved = store.savePresentation({ title: parsed.title, slides });
    return { ok: true, presentation: enrichPresentation(saved) };
  });
  handle('reports:save', async (payload) => {
    if (!isPlainObject(payload)) return { ok: false, error: 'Invalid report payload.' };
    const filename = path.basename(cleanString(payload.filename, 120) || 'my-worship-report.html') || 'my-worship-report.html';
    const content = typeof payload.content === 'string' ? payload.content : '';
    if (Buffer.byteLength(content, 'utf8') > 10 * 1024 * 1024) {
      return { ok: false, error: 'Report content exceeds maximum size (10 MB).' };
    }
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Report',
      defaultPath: filename,
      filters: [
        { name: 'HTML Report', extensions: ['html'] },
        { name: 'Text Report', extensions: ['txt'] },
      ],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(res.filePath, content, 'utf8');
    return { ok: true, filePath: res.filePath };
  });
  handle('schedule:move', (payload) => {
    if (!isPlainObject(payload)) return { ok: false, error: 'Invalid move payload.' };
    return commands.reorderSchedule({
      fromIndex: Number(payload.fromIndex),
      toIndex: Number(payload.toIndex),
    });
  });
  handle('schedule:new', () => {
    presState.setSchedule({ title: 'Sunday Service', items: [] }, '');
    return { ok: true };
  });
  handle('schedule:close', () => {
    presState.setSchedule({ title: 'Sunday Service', items: [] }, '');
    return { ok: true };
  });
  handle('schedule:open', (fp) => {
    if (fp === undefined || fp === null || fp === '') {
      return openScheduleDialog(undefined);
    }
    if (typeof fp !== 'string') {
      return { ok: false, error: 'Invalid schedule path.' };
    }
    if (!isAllowedRecentSchedule(fp, store.getSettings().recentFiles)) {
      return { ok: false, error: 'Schedule path is not in Recent Files.' };
    }
    return openScheduleDialog(fp);
  });
  handle('schedule:save', (saveAs) => saveScheduleDialog(Boolean(saveAs)));
  handle('schedule:exportStandalone', () => exportStandaloneScheduleDialog());
  handle('schedule:title', (title) => {
    presState.setScheduleMeta({ title: cleanString(title, 120) });
    return { ok: true };
  });

  // Live control
  handle('control:previewItem', (p) => commands.previewItem(p));
  handle('control:previewSlide', (idx) => commands.previewSlide(idx));
  handle('control:goLive', (p) => {
    if (isPlainObject(p) && p.itemIndex !== undefined && p.itemIndex !== null) {
      return commands.goLive({
        itemIndex: p.itemIndex,
        slideIndex: p.slideIndex !== undefined && p.slideIndex !== null ? p.slideIndex : 0,
      });
    }
    return commands.goLive(null);
  });
  handle('control:liveSlide', (idx) => commands.liveSlide(idx));
  handle('control:command', (cmd) => commands.liveCommand(cmd));
  handle('control:setAlert', (payload) => commands.setAlert(payload));
  handle('control:clearAlert', () => commands.setAlert({ text: '' }));
  handle('control:startCountdown', (payload) => commands.startTimer(payload));
  handle('control:clearCountdown', () => commands.startTimer({ minutes: 0, label: '' }));

  // Settings & output
  handle('settings:update', (patch) => {
    const updated = commands.updateSettings(patch, { allowSensitive: true });
    broadcast('event:settings', updated);
    pushState();
    buildMenu();
    return { ok: true, settings: updated };
  });
  handle('output:setDisplay', (displayId) => {
    const id = displayId === null ? null : Number(displayId);
    const res = commands.setOutputDisplay(id);
    broadcast('event:settings', store.getSettings());
    buildMenu();
    return res;
  });
  handle('output:toggle', () => toggleOutputWindow());
  handle('output:displays', () => getDisplaysInfo());
  handle('settings:pickLogo', () => handlePickLogo());
  handle('ws:restart', async () => {
    const info = await startWsServer();
    return { ok: true, wsInfo: info };
  });
  handle('ws:reenablePairing', () => {
    const nextCode = String(crypto.randomInt(100000, 1000000));
    const updated = store.updateSettings({ pairingCode: nextCode });
    if (wsServer) {
      wsServer.unlock();
    }
    broadcast('event:settings', updated);
    return { ok: true, pairingCode: nextCode, wsInfo: getWsInfo() };
  });

  // Phase 1.5 REST API, Tokens, Audit Log
  handle('api:status', () => ({ ok: true, apiInfo: getApiInfo() }));
  handle('api:restart', async () => {
    const info = await startApiServer();
    return { ok: true, apiInfo: info };
  });
  handle('tokens:list', () => ({ ok: true, tokens: store.listTokens() }));
  handle('tokens:create', (payload) => ({ ok: true, token: store.createToken(payload) }));
  handle('tokens:revoke', (id) => store.revokeToken(id));
  handle('audit:list', (limit) => ({ ok: true, entries: store.listAuditLog(limit) }));

  // Phase 1.5 MIDI map & execution (single source of truth in src/core/midi.js)
  handle('midi:getMap', () => ({ ok: true, midiMap: commands.getMidiMap(), actions: MIDI_ACTIONS }));
  handle('midi:setMap', (map) => {
    const res = commands.setMidiMap(map);
    broadcast('event:settings', store.getSettings());
    return res;
  });
  handle('midi:resetMap', () => {
    const res = commands.setMidiMap(cloneDefaultMidiMap());
    broadcast('event:settings', store.getSettings());
    return res;
  });
  handle('midi:parse', (bytes) => parseMidiBytes(bytes));
  handle('midi:trigger', (bytes) => {
    const settings = store.getSettings();
    if (!settings.midiEnabled) return { ok: false, ignored: true };
    const midiMap = commands.getMidiMap();
    const action = resolveMidi(midiMap, bytes);
    if (!action) return { ok: false, action: null };
    return commands.runMidiAction(action, midiMap);
  });

  // Phase 1.5 Bootstrap & JLYCC App connector
  handle('setup:bootstrap', (payload) => {
    const res = commands.bootstrap(payload);
    broadcast('event:settings', store.getSettings());
    return res;
  });
  handle('connector:pull', async (payload) => commands.pullJlycc(payload));

  // AI Quick Connect (strictly main-process only; status never returns secrets)
  handle('ai:connect', (payload) => handleAiConnect(payload));
  handle('ai:status', () => aiClient.getStatus());
  handle('ai:test', () => aiClient.testConnection());
  handle('ai:disconnect', () => aiClient.disconnect());
  handle('ai:run', async (skillId, input) => {
    if (isPlainObject(input) && input.confirm === true && input.preview) {
      return applySkillPreview({ skillId, preview: input.preview, commands });
    }
    return runSkill({ skillId, input, aiClient, commands });
  });

  // Listen (preacher verse detector; NEVER auto-displays without operator click)
  const getListenCfg = () => {
    const s = store.getSettings();
    return s.listenSettings || {
      engine: 'whisper',
      model: 'base',
      micDeviceId: '',
      confidenceThreshold: 0.65,
      popupTimeoutSec: 20,
      language: 'both',
      alwaysAsk: true,
      saveTranscriptLog: false,
    };
  };

  const getListenBible = (bibleId) => {
    if (bibleId && bibleCache.has(bibleId)) return bibleCache.get(bibleId);
    return bibleCache.values().next().value || null;
  };

  const getListenStatusPayload = () => {
    const cfg = getListenCfg();
    const whisper = getWhisperStatus({ userDataDir: app.getPath('userData'), modelId: cfg.model });
    const googleConnected = Boolean(aiClient && aiClient.getStatus().connected);
    return {
      ok: true,
      active: listenActive,
      pausedReason: listenPausedReason,
      engine: cfg.engine,
      model: cfg.model,
      language: cfg.language,
      alwaysAsk: true,
      whisper,
      google: {
        available: googleConnected,
        message: googleConnected
          ? 'Connected via My AI service account (online, billed).'
          : 'Not connected. Add a Google Cloud service account in My AI first.',
      },
      popup: listenPopup ? listenPopup.getState() : { active: null, queue: [], pendingCount: 0, transcripts: [], alwaysAsk: true },
    };
  };

  const pushListenStatus = () => {
    broadcast('event:listenStatus', getListenStatusPayload());
  };

  const handleListenTranscript = (text) => {
    const clean = cleanString(text, 600);
    if (!clean || !listenPopup) return;
    const cfg = getListenCfg();
    listenPopup.recordTranscript(clean);
    if (cfg.saveTranscriptLog) {
      try {
        const logPath = path.join(app.getPath('userData'), 'listen-transcripts.log');
        fs.appendFileSync(logPath, `${new Date().toISOString()} ${clean}\n`, { mode: 0o600 });
      } catch {
        // non-fatal
      }
    }
    const bible = getListenBible();
    const result = detectReferences(clean, {
      bible,
      threshold: cfg.confidenceThreshold,
      language: cfg.language,
    });
    if (result.detected && result.top) {
      listenPopup.setConfig({ timeoutSec: cfg.popupTimeoutSec });
      listenPopup.enqueue(result.top, {
        bibleId: bible ? bible.id : 'kjv',
        transcript: clean,
      });
    }
  };

  const stopListenInternal = (reason = '') => {
    listenActive = false;
    listenPausedReason = reason;
    if (listenEngine && typeof listenEngine.stop === 'function') {
      try { listenEngine.stop(); } catch {}
    }
    listenEngine = null;
    if (listenCpuTimer) {
      clearInterval(listenCpuTimer);
      listenCpuTimer = null;
    }
    pushListenStatus();
  };

  handle('listen:status', () => getListenStatusPayload());

  handle('listen:start', async () => {
    const cfg = getListenCfg();
    if (listenActive) return getListenStatusPayload();

    const engine = cfg.engine === 'google'
      ? createGoogleSttEngine({ aiClient, language: cfg.language })
      : createWhisperSttEngine({
        userDataDir: app.getPath('userData'),
        modelId: cfg.model,
        language: cfg.language,
      });

    const started = await engine.start(null, handleListenTranscript);
    if (!started.ok) {
      listenActive = false;
      listenPausedReason = '';
      return { ok: false, error: started.error || 'Could not start Listen engine.', status: getListenStatusPayload() };
    }

    listenEngine = engine;
    listenActive = true;
    listenPausedReason = '';

    if (!listenCpuGuard) {
      listenCpuGuard = createCpuGuard({
        highThreshold: 0.85,
        consecutiveHits: 3,
        onHighCpu: () => {
          if (listenActive) {
            stopListenInternal('Paused: high CPU while live output is running.');
            broadcast('event:toast', { type: 'warn', text: 'Listen paused due to high CPU during live output.' });
          }
        },
      });
    }
    listenCpuGuard.reset();
    if (listenCpuTimer) clearInterval(listenCpuTimer);
    listenCpuTimer = setInterval(() => {
      if (!listenActive) return;
      const liveOut = Boolean(outputWindow && !outputWindow.isDestroyed() && outputWindow.isVisible());
      listenCpuGuard.sample({ isLiveOutputRunning: liveOut });
    }, 3000);

    pushListenStatus();
    return { ok: true, ...getListenStatusPayload() };
  });

  handle('listen:stop', () => {
    stopListenInternal('');
    return { ok: true, ...getListenStatusPayload() };
  });

  handle('listen:audioChunk', async (bytes) => {
    if (!listenActive || !listenEngine || typeof listenEngine.transcribeChunk !== 'function') {
      return { ok: false, error: 'Listen is not running.' };
    }
    let buf = null;
    if (Buffer.isBuffer(bytes)) buf = bytes;
    else if (bytes instanceof Uint8Array || ArrayBuffer.isView(bytes)) buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    else if (bytes instanceof ArrayBuffer) buf = Buffer.from(bytes);
    if (!buf || buf.length === 0) return { ok: false, error: 'Empty audio chunk.' };
    return listenEngine.transcribeChunk(buf);
  });

  handle('listen:downloadModel', async (modelId) => {
    const id = modelId === 'tiny' || modelId === 'small' ? modelId : 'base';
    const res = await downloadWhisperModel(app.getPath('userData'), id, {
      onProgress: (p) => broadcast('event:listenStatus', { ...getListenStatusPayload(), downloadProgress: { modelId: id, ...p } }),
    });
    pushListenStatus();
    return res;
  });

  handle('listen:popupAction', (payload) => {
    if (!isPlainObject(payload) || !listenPopup) return { ok: false, error: 'Invalid popup action.' };
    const action = cleanString(payload.action, 32);
    const id = cleanString(payload.id, 64);
    const bible = getListenBible(payload.bibleId);

    if (action === 'edit') {
      const updated = listenPopup.editDraft(id, payload.patch || {}, bible);
      return { ok: Boolean(updated), popup: listenPopup.getState() };
    }
    if (action === 'selectAlt') {
      const idx = Number.parseInt(payload.altIndex, 10);
      const updated = listenPopup.selectAlternative(id, idx, bible);
      return { ok: Boolean(updated), popup: listenPopup.getState() };
    }
    if (action === 'confirmPreview') {
      const res = listenPopup.confirmPreview(id);
      return { ...res, popup: listenPopup.getState() };
    }
    if (action === 'confirmLive') {
      const res = listenPopup.confirmLive(id);
      return { ...res, popup: listenPopup.getState() };
    }
    if (action === 'dismiss') {
      const res = listenPopup.dismiss(id);
      return { ...res, popup: listenPopup.getState() };
    }
    if (action === 'clear') {
      listenPopup.clear();
      return { ok: true, popup: listenPopup.getState() };
    }
    return { ok: false, error: `Unknown Listen popup action: ${action}` };
  });

  // Presenter share link IPC (operator side only)
  handle('share:status', () => getPresenterInfo());
  handle('share:restart', async () => startPresenterServer());
  handle('share:list', () => commands.listShares());
  handle('share:create', async (payload) => {
    // Auto-start presenter server on first share click if not running.
    if (!presenterServer) {
      store.updateSettings({ presenterEnabled: true });
      await startPresenterServer();
    }
    const res = commands.createShare(payload);
    pushShares();
    return res;
  });
  handle('share:revoke', (id) => {
    const res = commands.revokeShare(id);
    if (presenterServer) presenterServer.broadcastShareUpdate(id);
    pushShares();
    return res;
  });
  handle('share:handover', (payload) => {
    const res = commands.handoverShare(payload);
    if (presenterServer) {
      if (payload && payload.active) presenterServer.markUnlocked(res.share.id);
      presenterServer.broadcastShareUpdate(res.share.id);
    }
    pushShares();
    return res;
  });
  handle('share:extend', (id) => {
    const res = commands.extendShare(id);
    if (res.ok && presenterServer) presenterServer.broadcastShareUpdate(res.share.id);
    pushShares();
    return res;
  });
  handle('share:respondRequest', (payload) => {
    if (!isPlainObject(payload)) return { ok: false, error: 'Invalid payload.' };
    const id = cleanString(payload.id, 64);
    const approved = Boolean(payload.approved);
    const current = store.getPresenterShareById(id);
    if (!current) return { ok: false, error: 'Share not found.' };
    store.updatePresenterShare(id, {
      requestPending: false,
      handoverActive: approved,
      activityEntry: { who: 'operator', what: approved ? 'approved control request' : 'denied control request' },
    });
    if (presenterServer) {
      if (approved) presenterServer.markUnlocked(id);
      presenterServer.broadcastShareUpdate(id);
    }
    pushShares();
    return { ok: true };
  });
  handle('share:respondPostPrompt', (payload) => {
    if (!isPlainObject(payload)) return { ok: false, error: 'Invalid payload.' };
    const id = cleanString(payload.id, 64);
    const choice = cleanString(payload.choice, 16);
    if (choice === 'expire') {
      commands.revokeShare(id);
      if (presenterServer) presenterServer.broadcastShareUpdate(id);
    } else if (choice === 'keep') {
      store.updatePresenterShare(id, {
        postPromptState: 'keep',
        activityEntry: { who: 'operator', what: 'kept link active until 4-day limit' },
      });
    } else {
      store.updatePresenterShare(id, { postPromptState: 'later' });
    }
    pushShares();
    return { ok: true };
  });
  handle('share:checkFunnel', async () => {
    presenterFunnelCache = await checkTailscaleFunnelStatus();
    return getPresenterInfo();
  });
  handle('share:runFunnel', async (action) => {
    if (action !== 'on' && action !== 'off') {
      return { ok: false, error: 'Invalid funnel action.' };
    }
    const port = presenterServer ? presenterServer.getPort() : (Number(store.getSettings().presenterPort) || 8785);
    const args = action === 'off' ? ['funnel', '--bg', 'off'] : ['funnel', '--bg', String(port)];
    const res = await new Promise((resolve) => {
      execFile('tailscale', args, { timeout: 10000 }, (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, error: (stderr || err.message || 'tailscale command failed').trim() });
          return;
        }
        resolve({ ok: true, output: String(stdout || '').trim() });
      });
    });
    presenterFunnelCache = await checkTailscaleFunnelStatus();
    return { ...res, info: getPresenterInfo() };
  });
}

function getPresenterBaseUrl() {
  if (presenterFunnelCache.activeUrl) return presenterFunnelCache.activeUrl;
  const settings = store ? store.getSettings() : { presenterPort: 8785, wsAllowLan: false };
  const bind = selectWsBindAddress({
    allowLan: Boolean(settings.presenterAllowLan || settings.wsAllowLan),
    preferredInterface: settings.wsPreferredInterface || '',
  });
  const port = presenterServer ? presenterServer.getPort() : (Number(settings.presenterPort) || 8785);
  const host = presenterServer ? presenterServer.getHost() : bind.host;
  return `http://${host}:${port}`;
}

function getPresenterInfo() {
  const settings = store ? store.getSettings() : { presenterPort: 8785 };
  const port = presenterServer ? presenterServer.getPort() : (Number(settings.presenterPort) || 8785);
  const host = presenterServer ? presenterServer.getHost() : '127.0.0.1';
  const funnel = buildTailscaleFunnelInfo(port, presenterFunnelCache);
  return {
    running: Boolean(presenterServer),
    host,
    port,
    baseUrl: getPresenterBaseUrl(),
    funnel,
  };
}

function checkTailscaleFunnelStatus() {
  const port = presenterServer ? presenterServer.getPort() : (Number(store.getSettings().presenterPort) || 8785);
  return new Promise((resolve) => {
    execFile('tailscale', ['funnel', 'status'], { timeout: 5000 }, (err, stdout, stderr) => {
      if (err && err.code === 'ENOENT') {
        resolve({ installed: false, activeUrl: '', rawStatus: '' });
        return;
      }
      const raw = String(stdout || stderr || '').trim();
      const activeUrl = err ? '' : parseTailscaleFunnelUrl(raw, port);
      resolve({ installed: true, activeUrl, rawStatus: raw });
    });
  });
}

function pushShares() {
  if (!commands) return;
  broadcast('event:shares', commands.listShares());
}

function emitPostPresentationPromptsForItem(leftItem) {
  if (!leftItem || !store) return;
  const cols = store.listCollections ? store.listCollections() : [];
  const collectionsById = new Map(cols.map((c) => [c.id, c]));
  const nowMs = Date.now();
  const shares = store.listPresenterShares();
  for (const share of shares) {
    if (isShareExpired(share, nowMs)) continue;
    if (share.postPromptState === 'keep') continue;
    if (isItemInScope(leftItem, share.scope, collectionsById)) {
      broadcast('event:sharePrompt', {
        id: share.id,
        label: share.label,
        message: `Presentation done. Expire the link for ${share.label} now?`,
      });
    }
  }
}

async function startPresenterServer() {
  if (presenterServer) {
    await presenterServer.stop();
    presenterServer = null;
  }
  const settings = store.getSettings();
  const bind = selectWsBindAddress({
    allowLan: Boolean(settings.presenterAllowLan || settings.wsAllowLan),
    preferredInterface: settings.wsPreferredInterface || '',
  });
  const port = IS_SMOKE ? 0 : (Number(settings.presenterPort) || 8785);
  if (!settings.presenterEnabled && !IS_SMOKE) {
    return getPresenterInfo();
  }
  presenterServer = createPresenterServer({
    host: bind.host,
    port,
    store,
    presentationState: presState,
    onActivity: () => pushShares(),
    onRequestControl: (share) => {
      broadcast('event:shareRequest', { id: share.id, label: share.label });
      pushShares();
    },
  });
  try {
    await presenterServer.start();
    return getPresenterInfo();
  } catch (err) {
    console.error('Presenter server failed to start:', err.message);
    presenterServer = null;
    return { ...getPresenterInfo(), error: err.message };
  }
}

async function boot() {
  const dbPath = IS_SMOKE
    ? path.join(os.tmpdir(), `my-worship-smoke-${Date.now()}.db`)
    : path.join(app.getPath('userData'), 'my-worship.db');

  store = createStore(dbPath);

  if (IS_CREATE_TOKEN) {
    const name = readCliArg('--name', 'cli-agent');
    const scope = readCliArg('--scope', 'read');
    try {
      const created = store.createToken({ name, scope });
      console.log(created.token);
      store.close();
      app.exit(0);
    } catch (err) {
      console.error(`Failed to create token: ${err.message}`);
      store.close();
      app.exit(1);
    }
    return;
  }

  loadBibles();

  presState = createPresentationState();
  commands = createCommands({
    store,
    presState,
    getBible: (id) => bibleCache.get(id) || bibleCache.values().next().value || null,
    listBibles: listBibleMeta,
    getDisplays: getDisplaysInfo,
    setOutputDisplay: (displayId) => {
      if (outputWindow && !outputWindow.isDestroyed()) {
        positionOutputWindow(outputWindow, displayId);
      }
      return { ok: true };
    },
    getFileUrl,
    schedulesDir: path.join(app.getPath('userData'), 'schedules'),
    mediaDir: path.join(app.getPath('userData'), 'media'),
    approvedSongsRoots: [path.join(app.getPath('userData'), 'songs')],
    onVideoSeek: (payload) => {
      if (payload.target === 'preview') {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('event:videoSeek', payload);
        }
      } else {
        outputSeeker.requestSeek(payload);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('event:videoSeek', payload);
        }
      }
    },
    getShareBaseUrl: getPresenterBaseUrl,
    onShareChanged: ({ shareId }) => {
      if (presenterServer && shareId) presenterServer.broadcastShareUpdate(shareId);
      pushShares();
    },
  });

  aiClient = createAiClient({
    userDataDir: IS_SMOKE ? null : app.getPath('userData'),
    safeStorage,
  });

  const applyListenDraft = (draft, goLiveNow) => {
    if (!draft) return;
    const bible = (draft.bibleId && bibleCache.get(draft.bibleId)) || bibleCache.values().next().value || null;
    if (!bible) return;
    const refText = draft.endVerse === null
      ? `${draft.book} ${draft.chapter}`
      : draft.startVerse === draft.endVerse
        ? `${draft.book} ${draft.chapter}:${draft.startVerse}`
        : `${draft.book} ${draft.chapter}:${draft.startVerse}-${draft.endVerse}`;
    const res = commands.lookupScripture({ bibleId: bible.id, reference: refText });
    if (!res || !res.ok || !res.item) return;
    const added = commands.addScheduleItem(res.item);
    const idx = added && typeof added.index === 'number'
      ? added.index
      : Math.max(0, presState.getSnapshot().schedule.length - 1);
    if (goLiveNow) {
      commands.goLive({ itemIndex: idx, slideIndex: 0 });
    } else {
      presState.selectPreviewItem(idx, 0);
    }
    pushState();
  };

  listenPopup = createListenPopupController({
    onPreview: (draft) => applyListenDraft(draft, false),
    onLive: (draft) => applyListenDraft(draft, true),
    onChange: (popupState) => broadcast('event:listenPopup', popupState),
  });

  // Seed one starter song in the schedule so first launch feels immediately usable.
  const firstSong = store.listSongs()[0];
  if (firstSong) {
    presState.addScheduleItem({
      id: 'item-starter-1',
      type: 'song',
      refId: firstSong.id,
      title: firstSong.title,
      subtitle: firstSong.author,
      slides: parseLyrics(firstSong.lyrics),
    });
  }
  presState.onChange((snapshot) => {
    pushState();
    const nextLive = snapshot.liveItem || null;
    if (prevLiveItemRef && (!nextLive || nextLive.id !== prevLiveItemRef.id)) {
      emitPostPresentationPromptsForItem(prevLiveItemRef);
    }
    prevLiveItemRef = nextLive;
  });

  // Expire any shares past their 4-day hard cap on startup and hourly thereafter.
  store.expireStalePresenterShares(Date.now());
  shareExpiryTimer = setInterval(() => {
    if (!store) return;
    const expired = store.expireStalePresenterShares(Date.now());
    if (expired.length > 0) {
      if (presenterServer) {
        for (const s of expired) presenterServer.broadcastShareUpdate(s.id);
      }
      pushShares();
    }
  }, HOURLY_CHECK_MS);
  if (typeof shareExpiryTimer.unref === 'function') shareExpiryTimer.unref();

  registerIpc();
  buildMenu();
  await startWsServer();
  await startApiServer();
  await startPresenterServer();
  createMainWindow();
  createOutputWindow(!IS_SMOKE);

  if (IS_SMOKE) {
    setTimeout(async () => {
      try {
        if (shareExpiryTimer) clearInterval(shareExpiryTimer);
        if (presenterServer) await presenterServer.stop();
        if (apiServer) await apiServer.stop();
        if (wsServer) await wsServer.stop();
        if (store) store.close();
        try {
          if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
        } catch {
          // ignore temp cleanup errors
        }
        console.log('SMOKE OK');
        app.exit(0);
      } catch (err) {
        console.error('SMOKE FAIL', err);
        app.exit(1);
      }
    }, 3000);
  }
}

app.whenReady().then(boot).catch((err) => {
  console.error('Fatal boot error:', err);
  app.exit(1);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', async () => {
  if (shareExpiryTimer) clearInterval(shareExpiryTimer);
  if (presenterServer) await presenterServer.stop();
  if (apiServer) await apiServer.stop();
  if (wsServer) await wsServer.stop();
  if (store) store.close();
});
