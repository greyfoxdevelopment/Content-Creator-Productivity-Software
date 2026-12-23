'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('prompter', {
  job: call('prompter:job'),
  open: call('prompter:open'),
  pickFile: call('prompter:pickFile'),
  saveSettings: call('prompter:settings'),
  fullscreen: call('prompter:fullscreen'),
  speechStart: call('speech:start'),
  speechStop: call('speech:stop'),
  audio: (buffer) => ipcRenderer.send('speech:audio', buffer),
  onJob: (fn) => ipcRenderer.on('prompter:job', (_e, v) => fn(v)),
  onResult: (fn) => ipcRenderer.on('speech:result', (_e, v) => fn(v)),
  onError: (fn) => ipcRenderer.on('speech:error', (_e, v) => fn(v))
});
