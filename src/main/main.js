'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, dialog, ipcMain, screen } = require('electron');

const { createStore } = require('../db/store');
const { createPresentationState } = require('./state');
const { createWsControlServer } = require('./ws-server');
const { createApiServer } = require('./api-server');
const { createCommands } = require('./commands');
const { parseLyrics } = require('../core/lyrics');
const { normalizeBibleJson } = require('../core/scripture');
const { serializeSchedule, parseSchedule } = require('../core/schedule');
const { MIDI_ACTIONS, cloneDefaultMidiMap, parseMidiBytes, resolveMidi } = require('../core/midi');
const {
  isPlainObject,
  cleanString,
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
const bibleCache = new Map();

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

function getActiveTheme() {
  const settings = store.getSettings();
  const themes = store.listThemes();
  const found = themes.find((t) => t.id === settings.activeThemeId) || themes[0];
  return found ? { ...found, bgImageUrl: getFileUrl(found.bgImage) } : null;
}

function buildEnrichedState() {
  return commands.getState();
}

function broadcast(channel, payload) {
  for (const win of [mainWindow, outputWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function pushState() {
  broadcast('event:state', buildEnrichedState());
}

function addRecentFile(filePath) {
  const settings = store.getSettings();
  const current = Array.isArray(settings.recentFiles) ? settings.recentFiles : [];
  const next = [filePath, ...current.filter((p) => p !== filePath)].slice(0, 8);
  const updated = store.updateSettings({ recentFiles: next });
  broadcast('event:settings', updated);
  buildMenu();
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
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    title: 'JLY Worship',
    backgroundColor: '#0f172a',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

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
    title: 'JLY Worship Output',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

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

async function startWsServer() {
  if (wsServer) {
    await wsServer.stop();
    wsServer = null;
  }
  const settings = store.getSettings();
  if (!settings.wsEnabled) return { running: false, port: settings.wsPort, ips: getLocalIps() };

  const port = IS_SMOKE ? 0 : Number(settings.wsPort) || 8780;
  wsServer = createWsControlServer({
    host: '0.0.0.0',
    port,
    getPairingCode: () => store.getSettings().pairingCode,
    presentationState: presState,
    commands,
  });

  try {
    const info = await wsServer.start();
    return { running: true, port: info.port, ips: getLocalIps(), code: settings.pairingCode };
  } catch (err) {
    console.error('WS server failed to start:', err.message);
    return { running: false, port, error: err.message, ips: getLocalIps(), code: settings.pairingCode };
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
      filters: [{ name: 'JLY Worship Schedule', extensions: ['jlyw', 'json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    filePath = res.filePaths[0];
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const schedule = parseSchedule(raw);
  presState.setSchedule(schedule, filePath);
  addRecentFile(filePath);
  return { ok: true, filePath, schedule };
}

async function saveScheduleDialog(saveAs = false) {
  const snapshot = presState.getSnapshot();
  let filePath = !saveAs ? snapshot.schedule.filePath : '';
  if (!filePath) {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Schedule',
      defaultPath: `${snapshot.schedule.title || 'Sunday Service'}.jlyw`,
      filters: [{ name: 'JLY Worship Schedule', extensions: ['jlyw'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    filePath = res.filePath.endsWith('.jlyw') ? res.filePath : `${res.filePath}.jlyw`;
  }
  const content = serializeSchedule(snapshot.schedule);
  fs.writeFileSync(filePath, content, 'utf8');
  presState.setScheduleMeta({ filePath });
  addRecentFile(filePath);
  return { ok: true, filePath };
}

function buildMenu() {
  const settings = store.getSettings();
  const displays = getDisplaysInfo();
  const recentFiles = Array.isArray(settings.recentFiles) ? settings.recentFiles : [];

  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'New Schedule',
          accelerator: 'CmdOrCtrl+N',
          click: () => presState.setSchedule({ title: 'Sunday Service', items: [] }, ''),
        },
        {
          label: 'Open Schedule...',
          accelerator: 'CmdOrCtrl+O',
          click: () => openScheduleDialog().catch((e) => sendToast(e.message, 'error')),
        },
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
          label: 'Recent Schedules',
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
        { role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: settings.themeMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
          click: () => {
            const next = store.getSettings().themeMode === 'dark' ? 'light' : 'dark';
            const updated = store.updateSettings({ themeMode: next });
            broadcast('event:settings', updated);
            buildMenu();
          },
        },
        {
          label: 'Toggle Output Window',
          click: () => {
            if (outputWindow && !outputWindow.isDestroyed() && outputWindow.isVisible()) {
              outputWindow.hide();
            } else {
              const win = createOutputWindow(true);
              positionOutputWindow(win, store.getSettings().outputDisplayId);
              win.show();
            }
          },
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Options',
      submenu: [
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
        {
          label: 'Remote Control (WebSocket)...',
          click: () => broadcast('event:openModal', 'ws'),
        },
        {
          label: 'Local API & Tokens...',
          click: () => broadcast('event:openModal', 'api'),
        },
        {
          label: 'MIDI Map...',
          click: () => broadcast('event:openModal', 'midi'),
        },
        {
          label: 'JLYCC App Connector...',
          click: () => broadcast('event:openModal', 'connector'),
        },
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

  handle('app:bootstrap', () => {
    const settings = store.getSettings();
    return {
      ok: true,
      state: buildEnrichedState(),
      settings,
      themes: store.listThemes().map((t) => ({ ...t, bgImageUrl: getFileUrl(t.bgImage) })),
      songs: store.listSongs(),
      media: store.listMedia().map((m) => ({ ...m, url: getFileUrl(m.filePath) })),
      presentations: store.listPresentations(),
      bibles: listBibleMeta(),
      displays: getDisplaysInfo(),
      midiActions: MIDI_ACTIONS,
      wsInfo: {
        running: Boolean(wsServer),
        port: wsServer ? wsServer.getPort() : settings.wsPort,
        ips: getLocalIps(),
        code: settings.pairingCode,
      },
      apiInfo: getApiInfo(),
    };
  });

  // Songs
  handle('songs:list', (query) => commands.listSongs(query));
  handle('songs:save', (song) => commands.saveSong(song));
  handle('songs:delete', (id) => commands.deleteSong(id));
  handle('songs:parse', (text) => commands.parseLyrics(text));
  handle('songs:import', (payload) => commands.importSongs(payload));

  // Bibles / Scriptures
  handle('bibles:list', () => commands.listBibles());
  handle('bibles:lookup', (payload) => {
    if (!isPlainObject(payload)) return { ok: false, error: 'Invalid lookup payload.' };
    return commands.lookupScripture({
      bibleId: payload.bibleId || 'kjv',
      reference: payload.reference || '',
    });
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
  handle('themes:list', () => store.listThemes().map((t) => ({ ...t, bgImageUrl: getFileUrl(t.bgImage) })));
  handle('themes:save', (theme) => {
    const saved = store.saveTheme(theme);
    const enriched = store.listThemes().map((t) => ({ ...t, bgImageUrl: getFileUrl(t.bgImage) }));
    broadcast('event:themes', enriched);
    pushState();
    return { ...saved, bgImageUrl: getFileUrl(saved.bgImage) };
  });
  handle('themes:delete', (id) => {
    store.deleteTheme(cleanString(id, 100));
    const enriched = store.listThemes().map((t) => ({ ...t, bgImageUrl: getFileUrl(t.bgImage) }));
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
    const dest = path.join(destDir, `bg-${Date.now()}${path.extname(src)}`);
    fs.copyFileSync(src, dest);
    return { ok: true, filePath: dest, url: getFileUrl(dest) };
  });

  // Media
  handle('media:list', () => store.listMedia().map((m) => ({ ...m, url: getFileUrl(m.filePath) })));
  handle('media:import', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Media',
      filters: [
        { name: 'Images & Videos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov'] },
      ],
      properties: ['openFile', 'multiSelections'],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    const destDir = path.join(app.getPath('userData'), 'media');
    fs.mkdirSync(destDir, { recursive: true });
    const added = [];
    for (const src of res.filePaths) {
      const ext = path.extname(src).toLowerCase();
      const mediaType = ['.mp4', '.webm', '.mov'].includes(ext) ? 'video' : 'image';
      const dest = path.join(destDir, `${Date.now()}-${path.basename(src)}`);
      fs.copyFileSync(src, dest);
      const item = store.addMedia({ name: path.basename(src, ext), filePath: dest, mediaType });
      added.push({ ...item, url: getFileUrl(item.filePath) });
    }
    return { ok: true, added };
  });
  handle('media:delete', (id) => store.deleteMedia(cleanString(id, 100)));

  // Presentations
  handle('presentations:list', () => store.listPresentations());
  handle('presentations:save', (pres) => store.savePresentation(pres));
  handle('presentations:delete', (id) => store.deletePresentation(cleanString(id, 100)));

  // Schedule
  handle('schedule:add', (item) => commands.addScheduleItem(item));
  handle('schedule:remove', (index) => commands.removeScheduleItem(index));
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
  handle('schedule:open', (fp) => openScheduleDialog(typeof fp === 'string' && fp ? fp : undefined));
  handle('schedule:save', (saveAs) => saveScheduleDialog(Boolean(saveAs)));
  handle('schedule:title', (title) => {
    presState.setScheduleMeta({ title: cleanString(title, 120) });
    return { ok: true };
  });

  // Live control
  handle('control:previewItem', (p) => {
    if (!isPlainObject(p)) return { ok: false, error: 'Invalid preview payload.' };
    presState.selectPreviewItem(Number(p.itemIndex), Number(p.slideIndex) || 0);
    return { ok: true };
  });
  handle('control:previewSlide', (idx) => {
    presState.selectPreviewSlide(Number(idx));
    return { ok: true };
  });
  handle('control:goLive', (p) => {
    const idx = isPlainObject(p) && Number.isInteger(p.itemIndex) ? p.itemIndex : undefined;
    const sIdx = isPlainObject(p) && Number.isInteger(p.slideIndex) ? p.slideIndex : undefined;
    presState.goLive(idx, sIdx);
    return { ok: true };
  });
  handle('control:liveSlide', (idx) => {
    presState.setLiveSlide(Number(idx));
    return { ok: true };
  });
  handle('control:command', (cmd) => commands.liveCommand(cmd));
  handle('control:setAlert', (payload) => commands.setAlert(payload));
  handle('control:clearAlert', () => commands.setAlert({ text: '' }));
  handle('control:startCountdown', (payload) => commands.startTimer(payload));
  handle('control:clearCountdown', () => commands.startTimer({ minutes: 0, label: '' }));

  // Settings & output
  handle('settings:update', (patch) => {
    const updated = commands.updateSettings(patch);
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
  handle('output:toggle', () => {
    if (outputWindow && !outputWindow.isDestroyed() && outputWindow.isVisible()) {
      outputWindow.hide();
      return { ok: true, visible: false };
    }
    const win = createOutputWindow(true);
    positionOutputWindow(win, store.getSettings().outputDisplayId);
    win.show();
    return { ok: true, visible: true };
  });
  handle('output:displays', () => getDisplaysInfo());
  handle('settings:pickLogo', () => handlePickLogo());
  handle('ws:restart', async () => {
    const info = await startWsServer();
    return { ok: true, wsInfo: info };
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

    const alertMatch = action.match(/^alert\((\d+)\)$/);
    if (alertMatch) {
      const text = (midiMap.alertPresets && midiMap.alertPresets[alertMatch[1]]) || '';
      return { ...commands.setAlert({ text }), action };
    }
    const timerMatch = action.match(/^timer\((\d+)\)$/);
    if (timerMatch) {
      const preset = (midiMap.timerPresets && midiMap.timerPresets[timerMatch[1]]) || { minutes: 5, label: '' };
      return { ...commands.startTimer(preset), action };
    }
    return { ...commands.liveCommand(action), action };
  });

  // Phase 1.5 Bootstrap & JLYCC App connector
  handle('setup:bootstrap', (payload) => {
    const res = commands.bootstrap(payload);
    broadcast('event:settings', store.getSettings());
    return res;
  });
  handle('connector:pull', async (payload) => commands.pullJlycc(payload));
}

async function boot() {
  const dbPath = IS_SMOKE
    ? path.join(os.tmpdir(), `jly-worship-smoke-${Date.now()}.db`)
    : path.join(app.getPath('userData'), 'jly-worship.db');

  store = createStore(dbPath);

  if (IS_CREATE_TOKEN) {
    const name = readCliArg('--name', 'cli-agent');
    const scope = readCliArg('--scope', 'write');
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
  presState.onChange(() => pushState());

  registerIpc();
  buildMenu();
  await startWsServer();
  await startApiServer();
  createMainWindow();
  createOutputWindow(!IS_SMOKE);

  if (IS_SMOKE) {
    setTimeout(async () => {
      try {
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
  if (apiServer) await apiServer.stop();
  if (wsServer) await wsServer.stop();
  if (store) store.close();
});
