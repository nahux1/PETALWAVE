// ventana de TikTok: expone el mismo puente que usa ui/tiktok-page.js y lo carga antes que la página
'use strict';
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('pwHost', {
  electron: true,
  postMessage: (m) => ipcRenderer.send('pw-tiktok', String(m)),
  addEventListener: () => {},
});
const src = ipcRenderer.sendSync('pw-tiktok-script');
if (src) webFrame.executeJavaScript(src).catch(() => {});
