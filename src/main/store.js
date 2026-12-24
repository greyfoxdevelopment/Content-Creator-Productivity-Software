'use strict';
const fs = require('fs');
const path = require('path');
const schema = require('./schema');

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file); // atomic replace: a crash never leaves a half-written file
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

/* Loads the database. A user's existing data is never replaced with empty defaults:
   if it cannot be read or migrated, this returns blocked=true and nothing is saved. */
function load(dir) {
  const file = path.join(dir, 'planner-data.json');
  if (!fs.existsSync(file)) return { file, data: schema.normalize({}), warning: '', blocked: false };
  let raw;
  try {
    raw = readJson(file);
    if (!schema.looksLikePlanner(raw) && !(raw && raw.version > schema.VERSION)) throw new Error('bad shape');
  } catch {
    const damaged = `${file}.damaged-${Date.now()}`;
    fs.copyFileSync(file, damaged);
    try {
      const data = schema.migrate(readJson(file + '.bak'));
      writeJson(file, data);
      return { file, data, blocked: false, warning: `Your data file was unreadable, so the last backup was restored. The damaged file was kept at ${damaged}` };
    } catch {
      return { file, data: schema.normalize({}), blocked: true, warning: `Your data file is unreadable and no backup could be used. Nothing will be overwritten. It is at ${file} (copy: ${damaged}).` };
    }
  }
  try {
    if (raw.version < schema.VERSION) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backup = path.join(dir, 'backups', `planner-data.v${raw.version}.${stamp}.json`);
      fs.mkdirSync(path.dirname(backup), { recursive: true });
      fs.copyFileSync(file, backup);
      const original = fs.readFileSync(file);
      if (!fs.readFileSync(backup).equals(original)) throw new Error('Backup verification failed.');
      // Rehearse on a copy first. The real file is only replaced if the rehearsal is sound.
      const rehearsal = `${backup}.rehearsal`;
      fs.copyFileSync(backup, rehearsal);
      writeJson(rehearsal, schema.migrate(readJson(rehearsal)));
      schema.migrate(readJson(rehearsal));
      fs.rmSync(rehearsal);
      const data = schema.migrate(raw);
      writeJson(file, data);
      try { schema.migrate(readJson(file)); } catch (err) { fs.copyFileSync(backup, file); throw err; }
      return { file, data, blocked: false, warning: `Your data was upgraded for this version. A verified backup of the old file is at ${backup}` };
    }
    const data = schema.migrate(raw);
    fs.copyFileSync(file, file + '.bak');
    return { file, data, warning: '', blocked: false };
  } catch (err) {
    return { file, data: schema.normalize({}), blocked: true, warning: `${err.message} Your data file was left untouched: ${file}` };
  }
}

module.exports = { load, writeJson, readJson };
