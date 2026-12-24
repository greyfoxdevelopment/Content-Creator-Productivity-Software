'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, session, utilityProcess, Tray, Notification, powerMonitor, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const Engine = require('./src/shared/engine');
const Sessions = require('./src/shared/sessions');

// The app was renamed in 2.1.3. Its data stays in the original folder.
app.setPath('userData', path.join(app.getPath('appData'), 'Video Workflow Planner'));
app.setName('Foxy Management');

let win = null;
let data = null;
let loadWarning = '';

const dataFile = () => path.join(app.getPath('userData'), 'planner-data.json');

// Only document-type files may be opened, so a bad path (or an imported
// backup) can never launch a program or script.
const OPENABLE = new Set([
  '.txt', '.md', '.markdown', '.doc', '.docx', '.pdf', '.rtf', '.odt', '.pages',
  '.fdx', '.fountain', '.celtx', '.xlsx', '.xls', '.ods', '.csv', '.pptx', '.gdoc'
]);

const schema = require('./src/main/schema');
const store = require('./src/main/store');
const { readScript, READABLE } = require('./src/main/scripts');
const youtube = require('./src/main/youtube');

let blocked = false; // true when the data file must not be overwritten

// Work sessions and teleprompter settings are owned by this process, so an older copy
// held by the window can never overwrite them. A backup import replaces everything.
function save(next, replace = false) {
  if (blocked) throw new Error('Saving is off so your unreadable data file is not overwritten.');
  const clean = schema.normalize(next);
  if (!replace && data && clean !== data) {
    clean.sessions = data.sessions;
    clean.settings.teleprompter = data.settings.teleprompter;
  }
  data = clean;
  data.snapshots = Engine.pruneSnapshots(data.snapshots, Date.now());
  store.writeJson(dataFile(), data);
}

// ---------- opening scripts ----------
async function openTarget(target) {
  let t = String(target || '').trim().replace(/^"(.*)"$/, '$1');
  if (/^https?:\/\//i.test(t)) {
    await shell.openExternal(t);
    return { ok: true };
  }
  if (/^file:\/\//i.test(t)) {
    try { t = fileURLToPath(t); } catch { return { ok: false, error: 'That file URL is not valid.' }; }
  }
  if (!path.isAbsolute(t)) return { ok: false, error: 'Use a full file path (like C:\\Scripts\\video.docx) or an http(s) link.' };
  if (t.slice(2).includes(':') && process.platform === 'win32') return { ok: false, error: 'That path is not valid.' };
  const ext = path.extname(t).toLowerCase();
  if (!OPENABLE.has(ext)) return { ok: false, error: `For safety, only document files can be opened (not "${ext || 'no extension'}").` };
  try {
    if (!fs.statSync(t).isFile()) return { ok: false, error: 'That path is not a file.' };
  } catch {
    return { ok: false, error: `File not found: ${t}. Was it moved or renamed?` };
  }
  const error = await shell.openPath(t); // '' on success
  return error ? { ok: false, error } : { ok: true };
}

// ---------- IPC ----------
function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try { return await fn(...args); }
    catch (err) { return { ok: false, error: err.message }; }
  });
}

function registerIpc() {
  handle('data:load', () => {
    const warning = loadWarning;
    loadWarning = '';
    return { data, warning, path: dataFile(), defaultTemplate: schema.defaultTemplate(), statuses: schema.STATUSES, version: app.getVersion(), changelog: fs.readFileSync(path.join(__dirname, 'CHANGELOG.md'), 'utf8') };
  });
  handle('data:save', (next) => { save(next); refreshTray(); return { ok: true }; });
  // Synchronous save used while the window is closing.
  ipcMain.on('data:flush', (event, next) => {
    try { save(next); } catch (err) { dialog.showErrorBox('Could not save', err.message); }
    event.returnValue = true;
  });

  handle('dialog:pickScript', async () => {
    const folder = data.settings.scriptFolder;
    const res = await dialog.showOpenDialog(win, {
      title: 'Link a script file',
      defaultPath: folder && fs.existsSync(folder) ? folder : app.getPath('documents'),
      properties: ['openFile'],
      filters: [{ name: 'Scripts and documents', extensions: [...OPENABLE].map((e) => e.slice(1)) }]
    });
    return res.canceled ? null : res.filePaths[0];
  });
  handle('dialog:pickFolder', async () => {
    const res = await dialog.showOpenDialog(win, { title: 'Default script folder', properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0];
  });
  handle('script:open', (target) => openTarget(target));
  handle('script:reveal', (target) => {
    if (!fs.existsSync(target)) return { ok: false, error: 'File not found.' };
    shell.showItemInFolder(path.normalize(target));
    return { ok: true };
  });
  handle('data:reveal', () => { shell.showItemInFolder(dataFile()); return { ok: true }; });

  handle('backup:export', async () => {
    const stamp = new Date().toLocaleDateString('en-CA');
    const res = await dialog.showSaveDialog(win, {
      title: 'Export backup',
      defaultPath: path.join(app.getPath('documents'), `foxy-management-backup-${stamp}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (res.canceled) return { ok: false, canceled: true };
    store.writeJson(res.filePath, data);
    return { ok: true, path: res.filePath };
  });

  handle('backup:import', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Import backup', properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (res.canceled) return { ok: false, canceled: true };
    let raw;
    try { raw = store.readJson(res.filePaths[0]); } catch { return { ok: false, error: 'That file is not valid JSON.' }; }
    let upgraded;
    try { upgraded = schema.migrate(raw); } catch (err) { return { ok: false, error: err.message }; }
    const confirm = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Cancel', 'Replace my data'], defaultId: 0, cancelId: 0,
      message: 'Replace all current data with this backup?',
      detail: `${raw.videos.length} videos and ${raw.ideas.length} ideas will be loaded. Your current data is saved first as planner-data.pre-import.json.`
    });
    if (confirm.response !== 1) return { ok: false, canceled: true };
    store.writeJson(path.join(app.getPath('userData'), 'planner-data.pre-import.json'), data);
    blocked = false;
    save(upgraded, true);
    if (Sessions.markInterrupted(data, Date.now(), 0)) persistData();
    refreshTray();
    return { ok: true, data };
  });
}

// ---------- teleprompter ----------
let prompter = null;
let prompterJob = { text: '', title: 'Teleprompter' };
let worker = null;

const modelDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'speech-model') : path.join(__dirname, 'models', 'speech'));

function stopSpeech() {
  if (worker) worker.kill();
  worker = null;
}
function startSpeech() {
  stopSpeech();
  return new Promise((resolve) => {
    const child = utilityProcess.fork(path.join(__dirname, 'src', 'main', 'speech.js'), [], { serviceName: 'speech' });
    worker = child;
    const timeout = setTimeout(() => resolve({ ok: false, error: 'The speech engine did not start.' }), 20000);
    const done = (result) => { clearTimeout(timeout); resolve(result); };
    child.on('message', (m) => {
      if (m.type === 'ready') done({ ok: true });
      else if (m.type === 'error') { done({ ok: false, error: m.message }); prompter?.webContents.send('speech:error', m.message); }
      else if (m.type === 'result') prompter?.webContents.send('speech:result', m);
    });
    child.on('exit', () => {
      done({ ok: false, error: 'The speech engine stopped.' });
      if (worker === child) { worker = null; prompter?.webContents.send('speech:error', 'The speech engine stopped.'); }
    });
    child.postMessage({ type: 'start', dir: modelDir() });
  });
}

function openPrompter(job) {
  prompterJob = job;
  if (prompter) { prompter.webContents.send('prompter:job', job); prompter.focus(); return; }
  prompter = new BrowserWindow({
    width: 1100, height: 750, minWidth: 600, minHeight: 400, backgroundColor: '#000000', title: 'Teleprompter',
    icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'prompter-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  prompter.removeMenu();
  prompter.loadFile(path.join(__dirname, 'src', 'prompter', 'prompter.html'));
  prompter.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  prompter.webContents.on('will-navigate', (e) => e.preventDefault());
  prompter.on('closed', () => { prompter = null; stopSpeech(); });
}

// The microphone is the only permission ever granted, and only to the teleprompter.
function lockPermissions() {
  const allowed = (wc, permission, types) => !!prompter && wc === prompter.webContents && permission === 'media' && !types.includes('video');
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => callback(allowed(wc, permission, details.mediaTypes || [])));
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) => allowed(wc, permission, [details.mediaType || '']));
}

function registerExtraIpc() {
  const findScript = (videoId, scriptId) => data.videos.find((v) => v.id === videoId)?.scripts.find((s) => s.id === scriptId);
  handle('prompter:open', async (videoId, scriptId) => {
    const video = data.videos.find((v) => v.id === videoId);
    const script = findScript(videoId, scriptId);
    if (videoId && !script) return { ok: false, error: 'Link a script file to this video first.' };
    if (!script) { openPrompter({ text: '', title: 'Teleprompter' }); return { ok: true }; }
    if (script.type !== 'file') return { ok: false, error: 'The teleprompter needs a local file, not a web link.' };
    let target = script.target;
    if (/^file:\/\//i.test(target)) target = fileURLToPath(target);
    openPrompter({ text: await readScript(target), title: video.title });
    return { ok: true };
  });
  handle('prompter:job', () => ({ job: prompterJob, settings: data.settings.teleprompter, accent: data.settings.accent, videos: data.videos.filter((v) => v.scripts.some((s) => s.type === 'file')).map((v) => ({ id: v.id, title: v.title, scripts: v.scripts.filter((s) => s.type === 'file').map((s) => ({ id: s.id, label: s.label })) })) }));
  handle('prompter:pickFile', async () => {
    const res = await dialog.showOpenDialog(prompter, { title: 'Open a script', defaultPath: data.settings.scriptFolder || app.getPath('documents'), properties: ['openFile'], filters: [{ name: 'Scripts', extensions: READABLE.map((e) => e.slice(1)) }] });
    if (res.canceled) return { ok: false, canceled: true };
    return { ok: true, job: { text: await readScript(res.filePaths[0]), title: path.basename(res.filePaths[0]) } };
  });
  handle('prompter:settings', (next) => {
    data.settings.teleprompter = { ...data.settings.teleprompter, ...next };
    save(data);
    win?.webContents.send('data:teleprompter', data.settings.teleprompter);
    return { ok: true };
  });
  handle('prompter:fullscreen', (on) => { prompter?.setFullScreen(!!on); return { ok: true }; });
  handle('speech:start', () => startSpeech());
  handle('speech:stop', () => { stopSpeech(); return { ok: true }; });
  ipcMain.on('speech:audio', (event, samples) => {
    if (worker && event.sender === prompter?.webContents && samples.byteLength <= 65536) worker.postMessage({ type: 'audio', samples });
  });

  handle('analytics:hasKey', () => ({ ok: true, hasKey: youtube.hasKey() }));
  handle('analytics:setKey', (key) => { youtube.setKey(key); return { ok: true }; });
  handle('analytics:fetch', async (ids) => ({ ok: true, items: await youtube.fetchStats(Array.isArray(ids) ? ids.slice(0, 500) : []) }));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 960, minHeight: 620,
    backgroundColor: data.settings.theme === 'light' ? '#f4f5f8' : '#0f1117',
    icon: path.join(__dirname, 'build', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true
    }
  });
  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    const t = data.settings.tray;
    if (quitting || !tray || !t.closeToTray || !data.settings.workTracking.enabled) return;
    e.preventDefault();
    win.hide();
  });
  win.on('closed', () => { win = null; prompter?.close(); });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  // The window only ever shows the local app.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

// ---------- work tracking: clock, tray, reminders ----------
let tray = null;
let quitting = false;
let memory = {};
const memoryFile = () => path.join(app.getPath('userData'), 'reminders.json');

function persistData() {
  if (blocked) return;
  try { data.snapshots = Engine.pruneSnapshots(data.snapshots, Date.now()); store.writeJson(dataFile(), data); }
  catch (err) { console.warn('Could not save:', err.message); }
}
function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
const sendWork = () => win?.webContents.send('work:changed', data.sessions);

const ACTIONS = {
  clockIn: (p) => Sessions.clockIn(data, p),
  switch: (p) => Sessions.switchTo(data, p),
  clockOut: () => Sessions.clockOut(data),
  break: () => Sessions.startBreak(data),
  resume: () => Sessions.resume(data),
  recover: (p) => Sessions.recover(data, p.choice, p.endAt),
  save: (p) => Sessions.save(data, p),
  remove: (p) => Sessions.remove(data, p.id)
};
function work(action, payload = {}) {
  if (blocked) throw new Error('Saving is off, so time cannot be tracked.');
  if (!Object.hasOwn(ACTIONS, action)) throw new Error('Unknown action.');
  const before = JSON.stringify(data.sessions);
  try {
    ACTIONS[action](payload);
    data = Object.assign(data, { sessions: schema.normalize(data).sessions });
    store.writeJson(dataFile(), data);
  } catch (err) {
    data.sessions = JSON.parse(before);
    throw err;
  }
  refreshTray();
  sendWork();
  return { ok: true, sessions: data.sessions };
}

function refreshTray() {
  if (!data) return;
  if (!data.settings.tray.enabled) { tray?.destroy(); tray = null; return; }
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 16, height: 16 }));
    tray.on('click', showWindow);
  }
  const s = Sessions.active(data);
  const state = Sessions.status(data);
  const label = { off: 'NOT WORKING', working: 'WORKING', break: 'ON BREAK' }[state];
  const act = (action, payload) => () => {
    try { work(action, payload); } catch (err) { dialog.showErrorBox('Foxy Management', err.message); }
  };
  const tracking = data.settings.workTracking.enabled;
  const waiting = !!s && s.interrupted;
  tray.setToolTip(`Foxy Management: ${label}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: waiting ? 'Interrupted session: open the app' : label, enabled: false },
    { type: 'separator' },
    { label: 'Clock In', visible: tracking && !s, submenu: [{ label: 'Streaming', click: act('clockIn', { activity: 'streaming' }) }, { label: 'Content Creation', click: act('clockIn', { activity: 'content' }) }] },
    { label: 'Start Break', visible: tracking && state === 'working' && data.settings.workTracking.breaks && !waiting, click: act('break') },
    { label: 'Resume', visible: state === 'break' && !waiting, click: act('resume') },
    { label: 'Clock Out', visible: !!s && !waiting, click: act('clockOut') },
    { label: 'Open Foxy Management', click: showWindow },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]));
}

function notify(reminder) {
  win?.webContents.send('work:reminder', reminder.body);
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: 'Foxy Management', body: reminder.body, silent: !data.settings.reminders.sound });
  n.on('click', () => { showWindow(); win?.webContents.send('work:controls', reminder.body); });
  n.show();
}

// Runs every 30 seconds and after the PC wakes.
function tick() {
  if (!data || blocked) return;
  const now = Date.now();
  if (Sessions.markInterrupted(data, now)) { persistData(); refreshTray(); sendWork(); showWindow(); return; }
  const open = Sessions.active(data);
  if (open && !open.interrupted && now - Date.parse(open.lastSeen) >= 55000) { open.lastSeen = new Date(now).toISOString(); persistData(); }
  const reminder = Sessions.reminder(data, now, memory);
  if (reminder) {
    try { store.writeJson(memoryFile(), memory); } catch { /* reminders may repeat after a restart */ }
    notify(reminder);
  }
}

function startWorkTracking() {
  app.setAppUserModelId('com.local.videoworkflowplanner');
  try { memory = store.readJson(memoryFile()); } catch { memory = {}; }
  // Whatever happened while the app was closed is never counted without asking.
  if (Sessions.markInterrupted(data, Date.now(), 0)) persistData();
  handle('work:do', (action, payload) => work(action, payload));
  handle('work:snooze', () => { memory.snoozeUntil = Date.now() + data.settings.reminders.snooze * 60000; memory.sent = {}; return { ok: true }; });
  handle('work:export', async () => {
    const res = await dialog.showSaveDialog(win, { title: 'Export work sessions', defaultPath: path.join(app.getPath('documents'), 'foxy-work-sessions.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (res.canceled) return { ok: false, canceled: true };
    fs.writeFileSync(res.filePath, `\uFEFF${Sessions.csv(data)}`);
    return { ok: true, path: res.filePath };
  });
  refreshTray();
  setInterval(tick, 30000);
  powerMonitor.on('suspend', () => {
    const open = Sessions.active(data);
    if (open && !open.interrupted) { open.lastSeen = new Date().toISOString(); persistData(); }
  });
  powerMonitor.on('resume', tick);
}

app.on('before-quit', () => {
  quitting = true;
  const open = data && Sessions.active(data);
  if (open && !open.interrupted) { open.lastSeen = new Date().toISOString(); persistData(); }
});

// ---------- auto update ----------
// Installed copies check the public releases repo, download quietly and install
// when the app is closed. Nothing pops up over a stream or a recording.
function checkForUpdates() {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.disableWebInstaller = true; // updates always use the full installer
  autoUpdater.on('error', (err) => console.warn('Update check failed:', err.message));
  const check = () => autoUpdater.checkForUpdatesAndNotify().catch(() => {}); // offline is fine
  check();
  setInterval(check, 6 * 60 * 60 * 1000);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWindow();
  });
  app.whenReady().then(() => {
    if (app.isPackaged) Menu.setApplicationMenu(null);
    const loaded = store.load(app.getPath('userData'));
    data = loaded.data;
    loadWarning = loaded.warning;
    blocked = loaded.blocked;
    registerIpc();
    registerExtraIpc();
    lockPermissions();
    createWindow();
    startWorkTracking();
    checkForUpdates();
  });
  app.on('window-all-closed', () => app.quit());
}
