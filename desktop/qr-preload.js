'use strict';
// Окно «QR-код страницы»: получить картинку и выполнить действие (копировать, сохранить, закрыть).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qr', {
  get: () => ipcRenderer.invoke('qr:get'),
  action: name => ipcRenderer.invoke('qr:action', name),
});
