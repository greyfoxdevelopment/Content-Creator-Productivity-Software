'use strict';
/* Assembles release/<version>/ (the updater) from this repository.
   Usage: node scripts/make-release.js <folder of the previous version's source> */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const pkg = require('../package.json');
const previous = path.resolve(process.argv[2]);
const out = path.join(root, 'release', pkg.version);

const skip = new Set(['node_modules', 'dist', 'models', 'release', '.git']);
const walk = (base, dir = '') => fs.readdirSync(path.join(base, dir), { withFileTypes: true }).flatMap((e) => {
  const rel = dir ? `${dir}/${e.name}` : e.name;
  if (e.isDirectory()) return skip.has(rel) || /^\d+\.\d+\.\d+$/.test(rel) ? [] : walk(base, rel);
  return [rel];
});
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const textSha = (rel, b) => sha(rel.endsWith('.png') ? b : Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1'));
const copy = (from, to) => { fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true }); fs.copyFileSync(path.join(root, from), path.join(out, to)); };
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true }); fs.writeFileSync(path.join(out, rel), text); };

fs.rmSync(out, { recursive: true, force: true });
const manifest = { product: 'Foxy Management', appId: pkg.build.appId, fromVersion: '2.1.2', toVersion: pkg.version, files: [] };
for (const rel of walk(root)) {
  const bytes = fs.readFileSync(path.join(root, rel));
  const old = path.join(previous, rel);
  const originalSha256 = fs.existsSync(old) ? textSha(rel, fs.readFileSync(old)) : null;
  if (originalSha256 === textSha(rel, bytes)) continue; // unchanged since the previous version
  copy(rel, `updated-files/${rel}`);
  manifest.files.push({ path: rel, sha256: sha(bytes), textSha256: textSha(rel, bytes), originalSha256 });
}
// The data checks need the new schema even if it had not changed.
write('manifest.json', JSON.stringify(manifest, null, 2));
for (const f of ['update.bat', 'update.ps1']) write(f, fs.readFileSync(path.join(root, 'updater', f), 'utf8').replace(/\r?\n/g, '\r\n'));
copy('updater/check-data.js', 'validation/check-data.js');
copy('updater/verify-data.js', 'validation/verify-data.js');
copy('src/main/schema.js', 'migration/schema.js');
write('migration/README.txt', 'The app upgrades your data on first launch using schema.js (copied here for reference).\r\nA verified backup is made first in %APPDATA%\\Video Workflow Planner\\backups.\r\n');
for (const f of walk(root, 'tests')) copy(f, f);
// The package holds copies of personal data once it has run: never commit it.
write('.gitignore', '*\n');
write('backup/README.txt', 'The updater puts data-* and source-* backups here. Keep them until you are happy with the update.\r\n');
write('dist/README.txt', `The updater places VideoWorkflowPlanner-Setup-${pkg.version}.exe here after a successful build.\r\n`);
for (const f of ['CHANGELOG.md', 'TEST_REPORT.md', 'KNOWN_LIMITATIONS.md']) copy(f, f);
copy('updater/README-UPDATE.md', 'README.md');
console.log(`Release ready: ${out} (${manifest.files.length} changed files)`);
