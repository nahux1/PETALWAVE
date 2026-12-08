// puente entre la interfaz y la ventana de Electron: el mismo idioma de mensajes que usa la ventana de Windows (WebView2)
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Set();
ipcRenderer.on('pw', (_e, data) => { for (const fn of listeners) { try { fn({ data }); } catch {} } });

contextBridge.exposeInMainWorld('pwHost', {
  electron: true,
  platform: process.platform,
  postMessage: (m) => ipcRenderer.send('pw', String(m)),
  addEventListener: (type, fn) => { if (type === 'message' && typeof fn === 'function') listeners.add(fn); },
});
