'use strict';
// Rehearses the upgrade and a restore on copies of the backed-up data. The real file is not touched.
const fs = require('fs');
const path = require('path');
const os = require('os');
const schema = require(path.join(__dirname, '..', 'updated-files', 'src', 'main', 'schema.js'));
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
try {
  const backup = process.argv[2];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foxy-check-'));
  const copy = path.join(dir, 'planner-data.json');
  fs.copyFileSync(backup, copy);
  const data = schema.migrate(read(copy));
  fs.writeFileSync(copy, JSON.stringify(data));
  schema.migrate(read(copy));
  fs.copyFileSync(backup, copy); // restore
  if (!fs.readFileSync(copy).equals(fs.readFileSync(backup))) throw new Error('Test restore did not match the backup.');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`Data check passed: ${data.videos.length} videos, ${data.ideas.length} ideas, ${data.streams.length} streams, ${data.commitments.length} commitments. Test restore OK.`);
} catch (err) {
  console.error(`Data check failed: ${err.message}`);
  process.exit(1);
}
