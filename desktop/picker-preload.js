'use strict';
// Окно выбора профиля при запуске: список профилей, выбор и галочка «Показывать при запуске».
const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'file:' && /\/ui\/picker\.html$/.test(location.pathname)) {
  contextBridge.exposeInMainWorld('pickerPage', {
    get: () => ipcRenderer.invoke('picker:get'),
    pick: id => ipcRenderer.invoke('picker:pick', id),
    setShow: on => ipcRenderer.invoke('picker:show', on),
    add: () => ipcRenderer.invoke('picker:add'),
  });
}
