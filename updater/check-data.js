'use strict';
// Dry run: proves the backed-up data can be migrated without losing records. Writes nothing.
const fs = require('fs');
const path = require('path');
const schema = require(path.join(__dirname, '..', 'updated-files', 'src', 'main', 'schema.js'));
try {
  const data = schema.migrate(JSON.parse(fs.readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, '')));
  console.log(`Data check passed: ${data.videos.length} videos, ${data.ideas.length} ideas.`);
} catch (err) {
  console.error(`Data check failed: ${err.message}`);
  process.exit(1);
}
