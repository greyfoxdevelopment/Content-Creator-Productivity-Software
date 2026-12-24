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
  work: call('work:do'),
  snooze: call('work:snooze'),
  exportSessions: call('work:export'),
  onWorkChanged: (fn) => ipcRenderer.on('work:changed', (_event, sessions) => fn(sessions)),
  onReminder: (fn) => ipcRenderer.on('work:reminder', (_event, text) => fn(text)),
  onControls: (fn) => ipcRenderer.on('work:controls', (_event, text) => fn(text)),
  exportBackup: call('backup:export'),
  importBackup: call('backup:import'),
  openPrompter: call('prompter:open'),
  hasApiKey: call('analytics:hasKey'),
  setApiKey: call('analytics:setKey'),
  fetchStats: call('analytics:fetch'),
  onTeleprompterSettings: (fn) => ipcRenderer.on('data:teleprompter', (_e, v) => fn(v))
});
