'use strict';
// Окно «Установить как приложение»: название, значок и кнопки. Всё делает главный процесс.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('siteApp', {
  get: () => ipcRenderer.invoke('siteapp:get'),
  icon: () => ipcRenderer.invoke('siteapp:icon'),
  install: (name, desktop) => ipcRenderer.invoke('siteapp:install', name, desktop),
  cancel: () => ipcRenderer.invoke('siteapp:cancel'),
});
