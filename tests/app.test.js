'use strict';
// Checks on packaging settings and script reading that must not regress.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const pkg = require('../package.json');
const { readScript } = require('../src/main/scripts');

test('installer keeps the application identity and creates a desktop shortcut', () => {
  assert.equal(pkg.build.appId, 'com.local.videoworkflowplanner');
  assert.equal(pkg.name, 'video-workflow-planner');
  assert.equal(pkg.productName, 'Foxy Management');
  // Same program file and install folder as before, so upgrades and taskbar pins keep working.
  assert.equal(pkg.build.win.executableName, 'Video Workflow Planner');
  // The data folder must not move when the display name changes.
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8'), /setPath\('userData', path\.join\(app\.getPath\('appData'\), 'Video Workflow Planner'\)\)/);
  assert.equal(pkg.build.nsis.createDesktopShortcut, 'always');
  assert.equal(pkg.build.nsis.deleteAppDataOnUninstall, false);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'build', 'installer.nsh'), 'utf8'), /\$DESKTOP/);
});
test('the renderer stays isolated from Node', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.equal((main.match(/contextIsolation: true/g) || []).length, 2);
  assert.ok(!/nodeIntegration: true|sandbox: false/.test(main));
});
test('teleprompter reads text, markdown and rtf, and rejects programs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vwp-s-'));
  const write = (name, text) => { const p = path.join(dir, name); fs.writeFileSync(p, text); return p; };
  assert.equal(await readScript(write('a.txt', 'Hello\r\nthere')), 'Hello\nthere');
  assert.equal(await readScript(write('a.md', '# Title\n\n**Bold** [link](https://x.y)')), 'Title\n\nBold link');
  assert.match(await readScript(write('a.rtf', '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0 Hello\\par World}')), /^Hello\s+World$/);
  await assert.rejects(readScript(write('a.exe', 'x')));
});
test('every version has release notes, and they ship with the app', () => {
  const log = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8').replace(/\r/g, '');
  assert.equal(log.match(/^## (.+)$/m)[1].trim(), pkg.version, 'add a CHANGELOG.md section for this version at the top');
  assert.ok(pkg.build.files.includes('CHANGELOG.md'));
});
