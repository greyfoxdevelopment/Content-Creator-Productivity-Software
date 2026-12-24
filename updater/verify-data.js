'use strict';
// Confirms every record in the backup is still in the live data file.
const fs = require('fs');
const path = require('path');
const schema = require(path.join(__dirname, '..', 'updated-files', 'src', 'main', 'schema.js'));
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const before = read(process.argv[2]);
const after = read(process.argv[3]);
const missing = ['videos', 'ideas', 'streams', 'commitments', 'timeLogs', 'streamLogs'].flatMap((k) => (before[k] || []).filter((x) => !(after[k] || []).some((y) => y.id === x.id)));
if (missing.length || !schema.looksLikePlanner(after)) { console.error(`${missing.length} record(s) missing.`); process.exit(1); }
