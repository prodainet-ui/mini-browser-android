'use strict';
// Загружается во всех вкладках, но открывает доступ к данным только страницам самого браузера:
// начальной странице, вкладке «Стиль», менеджеру загрузок и странице профилей.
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
    onScroll: handler => ipcRenderer.on('style:scroll', (_e, id) => handler(id)),
  });
}

if (location.protocol === 'file:' && /\/ui\/downloads\.html$/.test(location.pathname)) {
  contextBridge.exposeInMainWorld('downloadsPage', {
    get: () => ipcRenderer.invoke('downloads:get'),
    act: (id, action) => ipcRenderer.invoke('downloads:act', id, action),
    clear: () => ipcRenderer.invoke('downloads:clear'),
    folder: () => ipcRenderer.invoke('downloads:folder'),
    onChange: handler => ipcRenderer.on('downloads:changed', (_e, list) => handler(list)),
  });
}

if (location.protocol === 'file:' && /\/ui\/profiles\.html$/.test(location.pathname)) {
  contextBridge.exposeInMainWorld('profilesPage', {
    get: () => ipcRenderer.invoke('profiles:get'),
    switchTo: id => ipcRenderer.invoke('profiles:switch', id),
    add: (name, color, open) => ipcRenderer.invoke('profiles:add', name, color, open),
    update: (id, name, color) => ipcRenderer.invoke('profiles:update', id, name, color),
    remove: id => ipcRenderer.invoke('profiles:delete', id),
    setPicker: on => ipcRenderer.invoke('profiles:set-picker', on),
    onChange: handler => ipcRenderer.on('profiles:changed', (_e, state) => handler(state)),
    onNew: handler => ipcRenderer.on('profiles:new', () => handler()),
  });
}
