'use strict';
// Загружается во всех вкладках, но открывает доступ к данным только страницам самого браузера:
// начальной странице и вкладке «Стиль».
const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'file:' && /\/ui\/start\.html$/.test(location.pathname)) {
  contextBridge.exposeInMainWorld('startPage', {
    topSites: () => ipcRenderer.invoke('start:top-sites'),
    rates: () => ipcRenderer.invoke('start:rates'),
    perf: () => ipcRenderer.invoke('start:perf'),
    splitTabs: () => ipcRenderer.invoke('start:split-tabs'),
    splitPick: id => ipcRenderer.send('start:split-pick', id),
    splitCancel: () => ipcRenderer.send('start:split-cancel'),
    onSplitTabs: handler => ipcRenderer.on('start:split-tabs-changed', () => handler()),
  });
}

if (location.protocol === 'file:' && /\/ui\/style\.html$/.test(location.pathname)) {
  contextBridge.exposeInMainWorld('stylePage', {
    get: () => ipcRenderer.invoke('style:get'),
    set: (key, value) => ipcRenderer.invoke('style:set', key, value),
    onChange: handler => ipcRenderer.on('style:changed', (_e, state) => handler(state)),
  });
}
