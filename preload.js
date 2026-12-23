'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('planner', {
  load: call('data:load'),
  save: call('data:save'),
  flush: (data) => ipcRenderer.sendSync('data:flush', data),
  pickScript: call('dialog:pickScript'),
  pickFolder: call('dialog:pickFolder'),
  openScript: call('script:open'),
  revealScript: call('script:reveal'),
  revealData: call('data:reveal'),
  exportBackup: call('backup:export'),
  importBackup: call('backup:import'),
  openPrompter: call('prompter:open'),
  hasApiKey: call('analytics:hasKey'),
  setApiKey: call('analytics:setKey'),
  fetchStats: call('analytics:fetch'),
  onTeleprompterSettings: (fn) => ipcRenderer.on('data:teleprompter', (_e, v) => fn(v))
});
