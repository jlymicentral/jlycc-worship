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
  onState: (cb) => subscribe('event:state', cb),
  onVideoSeek: (cb) => subscribe('event:videoSeek', cb),
  notifySeekSettled: () => ipcRenderer.send('video:seekSettled'),
});
