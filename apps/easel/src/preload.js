// Easel — bridge between the window and the main process. The window never touches Node directly.
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const invoke = async (ch, ...a) => { const r = await ipcRenderer.invoke(ch, ...a); if (!r || !r.ok) throw new Error(r ? r.error : 'No answer'); return r.data; };
contextBridge.exposeInMainWorld('easel', {
  call: invoke,
  on: (ch, fn) => { const l = (e, d) => fn(d); ipcRenderer.on(ch, l); return () => ipcRenderer.removeListener(ch, l); },
  reply: (id, result) => ipcRenderer.send('agent:reply', { id, result }),
  ready: () => ipcRenderer.send('window:ready'),
  pathFor: (file) => { try { return webUtils.getPathForFile(file); } catch { return file && file.path; } },
  platform: process.platform,
});
