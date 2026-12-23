'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('jly', {
  getBootstrap: () => ipcRenderer.invoke('app:bootstrap'),

  // Songs & Collections
  listSongs: (query) => ipcRenderer.invoke('songs:list', query),
  saveSong: (song) => ipcRenderer.invoke('songs:save', song),
  deleteSong: (id) => ipcRenderer.invoke('songs:delete', id),
  parseLyrics: (text) => ipcRenderer.invoke('songs:parse', text),
  listCollections: () => ipcRenderer.invoke('collections:list'),
  saveCollection: (col) => ipcRenderer.invoke('collections:save', col),
  deleteCollection: (id) => ipcRenderer.invoke('collections:delete', id),

  // Scriptures
  listBibles: () => ipcRenderer.invoke('bibles:list'),
  lookupScripture: (payload) => ipcRenderer.invoke('bibles:lookup', payload),
  listBibleBooks: (bibleId) => ipcRenderer.invoke('bibles:books', bibleId),
  getBibleChapter: (payload) => ipcRenderer.invoke('bibles:chapter', payload),
  searchScriptureText: (payload) => ipcRenderer.invoke('bibles:search', payload),
  importBible: () => ipcRenderer.invoke('bibles:import'),

  // Themes
  listThemes: () => ipcRenderer.invoke('themes:list'),
  saveTheme: (theme) => ipcRenderer.invoke('themes:save', theme),
  deleteTheme: (id) => ipcRenderer.invoke('themes:delete', id),
  pickBackgroundImage: () => ipcRenderer.invoke('themes:pickBg'),
  pickBackgroundVideo: () => ipcRenderer.invoke('themes:pickVideo'),

  // Media
  listMedia: () => ipcRenderer.invoke('media:list'),
  importMedia: () => ipcRenderer.invoke('media:import'),
  deleteMedia: (id) => ipcRenderer.invoke('media:delete', id),

  // Video marks & loop
  listMarks: (videoId) => ipcRenderer.invoke('marks:list', videoId),
  addMark: (payload) => ipcRenderer.invoke('marks:add', payload),
  updateMark: (payload) => ipcRenderer.invoke('marks:update', payload),
  deleteMark: (payload) => ipcRenderer.invoke('marks:delete', payload),
  setLoop: (payload) => ipcRenderer.invoke('marks:setLoop', payload),
  jumpToMark: (payload) => ipcRenderer.invoke('marks:jump', payload),
  seekOutputVideo: (payload) => ipcRenderer.invoke('marks:seekOutput', payload),
  optimizeVideoForLoop: (videoId) => ipcRenderer.invoke('marks:optimizeForLoop', videoId),

  // Presentations
  listPresentations: () => ipcRenderer.invoke('presentations:list'),
  savePresentation: (pres) => ipcRenderer.invoke('presentations:save', pres),
  deletePresentation: (id) => ipcRenderer.invoke('presentations:delete', id),
  importPresentationImages: (title) => ipcRenderer.invoke('presentations:importImages', title),
  importPptx: () => ipcRenderer.invoke('presentations:importPptx'),
  saveReport: (payload) => ipcRenderer.invoke('reports:save', payload),

  // Schedule
  addScheduleItem: (item) => ipcRenderer.invoke('schedule:add', item),
  removeScheduleItem: (index) => ipcRenderer.invoke('schedule:remove', index),
  updateScheduleItem: (index, patch) => ipcRenderer.invoke('schedule:updateItem', { index, patch }),
  duplicateScheduleItem: (index) => ipcRenderer.invoke('schedule:duplicateItem', index),
  moveScheduleItem: (fromIndex, toIndex) => ipcRenderer.invoke('schedule:move', { fromIndex, toIndex }),
  newSchedule: () => ipcRenderer.invoke('schedule:new'),
  closeSchedule: () => ipcRenderer.invoke('schedule:close'),
  openSchedule: (filePath) => ipcRenderer.invoke('schedule:open', filePath),
  saveSchedule: (saveAs) => ipcRenderer.invoke('schedule:save', Boolean(saveAs)),
  exportStandaloneSchedule: () => ipcRenderer.invoke('schedule:exportStandalone'),
  setScheduleTitle: (title) => ipcRenderer.invoke('schedule:title', title),

  // Live control
  selectPreviewItem: (itemIndex, slideIndex = 0) =>
    ipcRenderer.invoke('control:previewItem', { itemIndex, slideIndex }),
  selectPreviewSlide: (slideIndex) => ipcRenderer.invoke('control:previewSlide', slideIndex),
  goLive: (itemIndex, slideIndex) => ipcRenderer.invoke('control:goLive', { itemIndex, slideIndex }),
  setLiveSlide: (slideIndex) => ipcRenderer.invoke('control:liveSlide', slideIndex),
  command: (cmd) => ipcRenderer.invoke('control:command', cmd),
  setAlert: (text) => ipcRenderer.invoke('control:setAlert', { text }),
  clearAlert: () => ipcRenderer.invoke('control:clearAlert'),
  startCountdown: (payload) => ipcRenderer.invoke('control:startCountdown', payload),
  clearCountdown: () => ipcRenderer.invoke('control:clearCountdown'),

  // Settings & output
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  setOutputDisplay: (displayId) => ipcRenderer.invoke('output:setDisplay', displayId),
  toggleOutputWindow: () => ipcRenderer.invoke('output:toggle'),
  pickLogo: () => ipcRenderer.invoke('settings:pickLogo'),
  getDisplays: () => ipcRenderer.invoke('output:displays'),
  restartWs: () => ipcRenderer.invoke('ws:restart'),
  reenableWsPairing: () => ipcRenderer.invoke('ws:reenablePairing'),

  // Phase 1.5 REST API, tokens, audit
  getApiStatus: () => ipcRenderer.invoke('api:status'),
  restartApi: () => ipcRenderer.invoke('api:restart'),
  listTokens: () => ipcRenderer.invoke('tokens:list'),
  createToken: (payload) => ipcRenderer.invoke('tokens:create', payload),
  revokeToken: (id) => ipcRenderer.invoke('tokens:revoke', id),
  listAuditLog: (limit) => ipcRenderer.invoke('audit:list', limit),

  // Phase 1.5 MIDI map
  getMidiMap: () => ipcRenderer.invoke('midi:getMap'),
  setMidiMap: (map) => ipcRenderer.invoke('midi:setMap', map),
  resetMidiMap: () => ipcRenderer.invoke('midi:resetMap'),
  parseMidi: (bytes) => ipcRenderer.invoke('midi:parse', bytes),
  triggerMidi: (bytes) => ipcRenderer.invoke('midi:trigger', bytes),

  // Phase 1.5 Setup & Connector
  bootstrap: (payload) => ipcRenderer.invoke('setup:bootstrap', payload),
  pullJlycc: (payload) => ipcRenderer.invoke('connector:pull', payload),

  // AI Quick Connect (only these 5 IPC methods exposed)
  aiConnect: (payload) => ipcRenderer.invoke('ai:connect', payload),
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  aiTest: () => ipcRenderer.invoke('ai:test'),
  aiDisconnect: () => ipcRenderer.invoke('ai:disconnect'),
  aiRun: (skillId, input) => ipcRenderer.invoke('ai:run', skillId, input),

  // Listen (preacher verse detector, always confirm in popup)
  listenStatus: () => ipcRenderer.invoke('listen:status'),
  listenStart: () => ipcRenderer.invoke('listen:start'),
  listenStop: () => ipcRenderer.invoke('listen:stop'),
  listenAudioChunk: (bytes) => ipcRenderer.invoke('listen:audioChunk', bytes),
  listenDownloadModel: (modelId) => ipcRenderer.invoke('listen:downloadModel', modelId),
  listenPopupAction: (payload) => ipcRenderer.invoke('listen:popupAction', payload),

  // Presenter share links
  shareStatus: () => ipcRenderer.invoke('share:status'),
  shareRestart: () => ipcRenderer.invoke('share:restart'),
  shareList: () => ipcRenderer.invoke('share:list'),
  shareCreate: (payload) => ipcRenderer.invoke('share:create', payload),
  shareRevoke: (id) => ipcRenderer.invoke('share:revoke', id),
  shareHandover: (payload) => ipcRenderer.invoke('share:handover', payload),
  shareExtend: (id) => ipcRenderer.invoke('share:extend', id),
  shareRespondRequest: (payload) => ipcRenderer.invoke('share:respondRequest', payload),
  shareRespondPostPrompt: (payload) => ipcRenderer.invoke('share:respondPostPrompt', payload),
  shareCheckFunnel: () => ipcRenderer.invoke('share:checkFunnel'),
  shareRunFunnel: (action) => ipcRenderer.invoke('share:runFunnel', action),

  // Events
  onState: (cb) => subscribe('event:state', cb),
  onSettings: (cb) => subscribe('event:settings', cb),
  onThemes: (cb) => subscribe('event:themes', cb),
  onOpenModal: (cb) => subscribe('event:openModal', cb),
  onEditAction: (cb) => subscribe('event:editAction', cb),
  onToast: (cb) => subscribe('event:toast', cb),
  onVideoSeek: (cb) => subscribe('event:videoSeek', cb),
  onListenPopup: (cb) => subscribe('event:listenPopup', cb),
  onListenStatus: (cb) => subscribe('event:listenStatus', cb),
  onShares: (cb) => subscribe('event:shares', cb),
  onSharePrompt: (cb) => subscribe('event:sharePrompt', cb),
  onShareRequest: (cb) => subscribe('event:shareRequest', cb),
});
