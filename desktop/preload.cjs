'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * Least-privilege Desktop Context Bridge.
 * Renderer runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
 * No raw Node APIs or unrestricted filesystem/shell primitives are exposed.
 */
contextBridge.exposeInMainWorld('sonicforgeDesktop', {
  isDesktop: true,

  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  getStemStatus: () => ipcRenderer.invoke('desktop:stem-status'),
  checkStemEnv: () => ipcRenderer.invoke('desktop:stem-check'),
  startStemServer: () => ipcRenderer.invoke('desktop:stem-start'),
  stopStemServer: () => ipcRenderer.invoke('desktop:stem-stop'),
  getStemLogs: () => ipcRenderer.invoke('desktop:stem-logs'),
  openFolder: (kind) => ipcRenderer.invoke('desktop:open-folder', kind),
  openExternalUrl: (url) => ipcRenderer.invoke('desktop:open-external', url),
  saveCloudConfig: (payload) => ipcRenderer.invoke('desktop:save-cloud-config', payload),
  selectAudioFile: () => ipcRenderer.invoke('desktop:select-audio-file'),

  onStemStatusChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('desktop:stem-status-event', handler);
    return () => ipcRenderer.removeListener('desktop:stem-status-event', handler);
  },

  onNavigate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, route) => callback(route);
    ipcRenderer.on('desktop:navigate', handler);
    return () => ipcRenderer.removeListener('desktop:navigate', handler);
  },

  onTogglePanel: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('desktop:toggle-panel', handler);
    return () => ipcRenderer.removeListener('desktop:toggle-panel', handler);
  },
});
