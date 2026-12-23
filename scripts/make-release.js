'use strict';
/* Assembles release/2.0 (the updater) from this repository. Zip the folder to publish it. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const out = path.join(root, 'release', '2.0');
const original = JSON.parse(fs.readFileSync(path.join(root, 'updater', 'v1-hashes.json'), 'utf8'));

// Everything that belongs in a user's project folder.
const ROOT_FILES = ['.gitignore', 'main.js', 'preload.js', 'prompter-preload.js', 'package.json', 'package-lock.json', 'README.md', 'CHANGELOG.md', 'TEST_REPORT.md', 'KNOWN_LIMITATIONS.md'];
const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const files = [...ROOT_FILES, ...['src', 'build', 'tests', 'scripts'].flatMap(walk), ...walk('updater')];

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const textSha = (rel, b) => sha(rel.endsWith('.png') ? b : Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1'));
const copy = (from, to) => { fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true }); fs.copyFileSync(path.join(root, from), path.join(out, to)); };
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true }); fs.writeFileSync(path.join(out, rel), text); };

fs.rmSync(out, { recursive: true, force: true });
const manifest = { product: 'Video Workflow Planner', appId: 'com.local.videoworkflowplanner', fromVersion: '1.0.0', toVersion: '2.0.0', files: [] };
for (const rel of files) {
  const bytes = fs.readFileSync(path.join(root, rel));
  copy(rel, `updated-files/${rel}`);
  manifest.files.push({ path: rel, sha256: sha(bytes), textSha256: textSha(rel, bytes), originalSha256: original[rel] || null });
}
write('manifest.json', JSON.stringify(manifest, null, 2));
for (const f of ['update.bat', 'update.ps1']) write(f, fs.readFileSync(path.join(root, 'updater', f), 'utf8').replace(/\r?\n/g, '\r\n'));
copy('updater/check-data.js', 'validation/check-data.js');
copy('updater/verify-data.js', 'validation/verify-data.js');
copy('src/main/schema.js', 'migration/schema.js');
write('migration/README.txt', 'The app migrates your data on first launch using schema.js (copied here for reference).\r\nA timestamped, verified backup is made first in %APPDATA%\\Video Workflow Planner\\backups.\r\n');
for (const f of ['core.test.js', 'app.test.js']) copy(`tests/${f}`, `tests/${f}`);
write('backup/README.txt', 'The updater puts data-* and source-* backups here. Do not delete them until you are happy with 2.0.\r\n');
write('dist/README.txt', 'The updater places VideoWorkflowPlanner-Setup-2.0.0.exe here after a successful build.\r\n');
for (const f of ['README.md', 'CHANGELOG.md', 'TEST_REPORT.md', 'KNOWN_LIMITATIONS.md']) copy(f === 'README.md' ? 'updater/README-UPDATE.md' : f, f);
console.log(`Release ready: ${out} (${manifest.files.length} project files)`);
