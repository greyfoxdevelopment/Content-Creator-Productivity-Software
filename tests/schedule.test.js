'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../src/shared/engine');
const S = require('../src/shared/sessions');
const schema = require('../src/main/schema');
const store = require('../src/main/store');

const blank = () => schema.normalize({});
const at = (text) => new Date(text).getTime(); // local time
const minutes = (d, date) => E.sessionEntries(d, at('2027-06-01T00:00')).filter((e) => e.date === date).reduce((a, e) => a + e.minutes, 0);
const reload = (d) => schema.normalize(JSON.parse(JSON.stringify(d)));
const v2 = () => ({
  version: 2, settings: {}, ideas: [], videos: [],
  streams: [{ id: 's', title: 'Live', date: '2027-01-04', start: '18:00', end: '21:00', repeat: 'weekly', exceptions: { '2027-01-11': { cancelled: true } } }],
  commitments: [{ id: 'c', title: 'Class', type: 'education', date: '2027-01-04', start: '09:00', end: '12:00', repeat: 'none', exceptions: {} }],
  timeLogs: [{ id: 't', videoId: '', stage: 'editing', date: '2027-01-02', minutes: 45 }],
  streamLogs: [{ id: 'l', streamId: 's', key: '2027-01-04', title: 'Live', date: '2027-01-04', liveMinutes: 100, breakMinutes: 0 }],
  checkins: [{ id: 'k', date: '2027-01-02', energy: 2 }]
});

test('a 2.1 database upgrades with every record and a verified backup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fox-'));
  const text = JSON.stringify(v2());
  fs.writeFileSync(path.join(dir, 'planner-data.json'), text);
  const r = store.load(dir);
  assert.equal(r.blocked, false);
  assert.equal(r.data.version, 3);
  assert.equal(schema.fingerprint(r.data), schema.fingerprint(v2()));
  assert.deepEqual(r.data.streams[0].exceptions['2027-01-11'].cancelled, true);
  const names = fs.readdirSync(path.join(dir, 'backups'));
  assert.equal(names.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, 'backups', names[0]), 'utf8'), text);
  assert.equal(store.load(dir).data.version, 3);
});
test('a failed upgrade leaves the original file alone and blocks saving', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fox-'));
  const bad = v2(); bad.streams[0].date = 'not a date'; // would be lost by the upgrade
  const text = JSON.stringify(bad);
  fs.writeFileSync(path.join(dir, 'planner-data.json'), text);
  const r = store.load(dir);
  assert.equal(r.blocked, true);
  assert.equal(fs.readFileSync(path.join(dir, 'planner-data.json'), 'utf8'), text);
});
test('clock in, breaks and clock out', () => {
  const d = blank();
  assert.throws(() => S.clockIn(d, {}), /Choose/);
  S.clockIn(d, { activity: 'content' }, at('2027-03-01T09:00'));
  assert.throws(() => S.clockIn(d, { activity: 'content' }), /already/);
  S.startBreak(d, at('2027-03-01T10:00'));
  assert.equal(S.status(d), 'break');
  S.resume(d, at('2027-03-01T10:15'));
  S.clockOut(d, at('2027-03-01T11:00'));
  assert.equal(S.status(d), 'off');
  assert.equal(minutes(d, '2027-03-01'), 105);
  assert.equal(reload(d).sessions.length, 1);
});
test('switching activity never overlaps and midnight splits the day', () => {
  const d = blank();
  S.clockIn(d, { activity: 'content' }, at('2027-03-01T23:00'));
  S.switchTo(d, { activity: 'streaming' }, at('2027-03-01T23:30'));
  S.clockOut(d, at('2027-03-02T01:00'));
  assert.equal(d.sessions.length, 2);
  assert.equal(d.sessions[0].clockOut, d.sessions[1].clockIn);
  assert.equal(minutes(d, '2027-03-01'), 60);
  assert.equal(minutes(d, '2027-03-02'), 60);
});
test('time the app was closed is not counted without an answer', () => {
  const d = blank();
  S.clockIn(d, { activity: 'content' }, at('2027-03-01T09:00'));
  d.sessions[0].lastSeen = new Date(at('2027-03-01T10:00')).toISOString();
  assert.equal(S.markInterrupted(d, at('2027-03-01T17:00')), true);
  assert.equal(minutes(d, '2027-03-01'), 60);
  assert.throws(() => S.clockOut(d), /interrupted/);
  const stopped = reload(d); S.recover(stopped, 'stopped', 0, at('2027-03-01T17:00'));
  assert.equal(minutes(stopped, '2027-03-01'), 60);
  const kept = reload(d); S.recover(kept, 'continued', 0, at('2027-03-01T17:00'));
  assert.equal(S.status(kept), 'working');
  const fixed = reload(d); S.recover(fixed, 'corrected', at('2027-03-01T12:00'), at('2027-03-01T17:00'));
  assert.equal(minutes(fixed, '2027-03-01'), 180);
  assert.equal(fixed.sessions.length, 1);
});
test('manual history edits cannot overlap or go backwards', () => {
  const d = blank();
  const entry = { activity: 'content', clockIn: '2027-03-01T09:00', clockOut: '2027-03-01T10:00', breakMinutes: 10 };
  const saved = S.save(d, entry, at('2027-04-01T00:00'));
  assert.equal(minutes(d, '2027-03-01'), 50);
  assert.throws(() => S.save(d, entry, at('2027-04-01T00:00')), /overlaps/);
  assert.throws(() => S.save(d, { ...entry, clockOut: '2027-03-01T08:00' }), /after/);
  S.remove(d, saved.id);
  assert.equal(d.sessions.length, 0);
  assert.match(S.csv({ ...d, sessions: [{ activity: 'content', clockIn: new Date().toISOString(), clockOut: '', breaks: [], lastSeen: '', notes: '=1+1', projectId: '', stage: '', taskId: '' }] }), /"'=1\+1"/);
});
test('clocked time counts once toward workload and project estimates', () => {
  const d = blank();
  d.videos = [{ id: 'v', stages: [], estimate: { method: 'manual', hours: 10, stages: {} }, finishedMinutes: 0 }];
  S.save(d, { activity: 'content', projectId: 'v', stage: 'editing', clockIn: '2027-03-01T09:00', clockOut: '2027-03-01T11:00' }, at('2027-04-01T00:00'));
  assert.equal(E.actual(d, '2027-03-01', '2027-03-01')[0].total, 2);
  assert.equal(E.actualHours(d, 'v'), 2);
  S.save(d, { activity: 'streaming', clockIn: '2027-03-02T18:00', clockOut: '2027-03-02T21:00' }, at('2027-04-01T00:00'));
  d.streamLogs = [{ date: '2027-03-02', liveMinutes: 120, breakMinutes: 0 }];
  assert.equal(E.actual(d, '2027-03-02', '2027-03-02')[0].total, 3);
});
test('one schedule: private titles are hidden and conflicts are flagged, nothing moves', () => {
  const d = blank();
  d.streams = [{ id: 's', title: 'Live', date: '2027-01-04', start: '18:00', end: '21:00', repeat: 'none', exceptions: {} }];
  d.commitments = [{ id: 'c', title: 'Secret', type: 'medical', availability: 'hard', privacy: 'private', date: '2027-01-04', start: '19:00', end: '20:00', repeat: 'none', exceptions: {} }];
  const list = E.agenda(d, '2027-01-01', '2027-01-31');
  assert.equal(list.find((e) => e.source === 'personal').title, 'Personal commitment');
  assert.match(list.find((e) => e.source === 'stream').conflict, /hard/);
  assert.equal(d.streams[0].start, '18:00');
  assert.ok(!JSON.stringify(E.warnings(d, '2027-01-04')).includes('Secret'));
  d.commitments[0].availability = 'info';
  assert.equal(E.agenda(d, '2027-01-04', '2027-01-04').find((e) => e.source === 'stream').conflict, '');
});
test('editing or cancelling one date, later dates, or the series', () => {
  const make = () => [{ id: 'a', title: 'X', date: '2027-01-04', start: '10:00', end: '11:00', repeat: 'weekly', exceptions: {} }];
  const dates = (list) => E.occurrences(list, '2027-01-01', '2027-01-31').filter((o) => !o.cancelled).map((o) => `${o.date} ${o.start}`);
  let n = 0; const id = () => `n${n += 1}`;
  let list = make();
  E.editSeries(list, list[0], '2027-01-11', { date: '2027-01-04', start: '12:00' }, 'one', id);
  assert.deepEqual(dates(list), ['2027-01-04 10:00', '2027-01-11 12:00', '2027-01-18 10:00', '2027-01-25 10:00']);
  list = make();
  E.editSeries(list, list[0], '2027-01-18', { date: '2027-01-04', start: '12:00' }, 'future', id);
  assert.deepEqual(dates(list), ['2027-01-04 10:00', '2027-01-11 10:00', '2027-01-18 12:00', '2027-01-25 12:00']);
  list = make(); E.cancelSeries(list[0], '2027-01-18', 'future');
  assert.deepEqual(dates(list), ['2027-01-04 10:00', '2027-01-11 10:00']);
  assert.equal(E.cancelSeries(make()[0], '2027-01-04', 'future'), false);
});
test('time zones and daylight saving', () => {
  assert.equal(new Date(E.zonedToMs('2027-01-15', '12:00', 'America/New_York')).toISOString(), '2027-01-15T17:00:00.000Z');
  assert.equal(new Date(E.zonedToMs('2027-07-15', '12:00', 'America/New_York')).toISOString(), '2027-07-15T16:00:00.000Z');
});
test('reminders are optional, not repeated, and respect quiet hours', () => {
  const d = blank();
  d.settings.work = { days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '17:00' };
  S.clockIn(d, { activity: 'content' }, at('2027-03-01T09:00'));
  const memory = {};
  assert.equal(S.reminder(d, at('2027-03-01T16:00'), memory), null);
  assert.match(S.reminder(d, at('2027-03-01T16:31'), memory).body, /ends in 29 minutes/);
  assert.equal(S.reminder(d, at('2027-03-01T16:32'), memory), null);
  assert.match(S.reminder(d, at('2027-03-01T16:46'), memory).body, /ends in 14/);
  assert.match(S.reminder(d, at('2027-03-01T17:00'), memory).body, /has ended/);
  d.settings.reminders.quietStart = '16:00'; d.settings.reminders.quietEnd = '18:00';
  assert.equal(S.reminder(d, at('2027-03-01T16:31'), {}), null);
  d.settings.reminders.quietStart = ''; d.settings.reminders.enabled = false;
  assert.equal(S.reminder(d, at('2027-03-01T16:31'), {}), null);
});
test('review fixes: carried timers, series edits, midnight broadcasts, overnight reminders', () => {
  const old = v2();
  old.videos = []; old.timer = { videoId: '', stage: 'editing', accumulatedMs: 0, startedAt: Date.now() - 20 * 86400000 };
  const d = schema.migrate(old);
  assert.equal(d.sessions[0].interrupted, true);
  assert.equal(E.sessionEntries(d).reduce((a, e) => a + e.minutes, 0), 0);

  let n = 0; const id = () => `n${n += 1}`;
  const list = [{ id: 'a', date: '2027-01-04', start: '09:00', end: '10:00', repeat: 'weekly', exceptions: { '2027-01-11': { cancelled: true }, '2027-01-18': { date: '2027-01-19', start: '15:00', end: '16:00' } } }];
  E.editSeries(list, list[0], '2027-01-18', { date: '2027-01-04', start: '09:00', end: '10:00', title: 'Renamed' }, 'one', id);
  assert.deepEqual([list[1].date, list[1].start], ['2027-01-19', '15:00']);
  E.editSeries(list, list[0], '2027-01-25', { date: '2027-01-04', until: '2027-03-01' }, 'all', id);
  assert.equal(list[0].exceptions['2027-01-11'].cancelled, true);
  assert.equal(list[0].exceptions['2027-01-18'].replaced, true);

  const monthly = [{ id: 'm', date: '2027-01-31', start: '09:00', end: '10:00', repeat: 'monthly', exceptions: {} }];
  E.editSeries(monthly, monthly[0], '2027-02-28', { date: '2027-01-31' }, 'future', id);
  assert.deepEqual(E.occurrences(monthly, '2027-03-01', '2027-03-31').map((o) => o.date), ['2027-03-31']);

  const logs = [{ streamId: 'a', key: '2027-01-25' }, { streamId: 'a', key: '2027-01-04' }];
  E.relink(logs, 'a', '2027-01-18', { id: 'b' }, 'future');
  assert.deepEqual(logs.map((l) => l.streamId), ['b', 'a']);

  const night = blank();
  S.save(night, { activity: 'streaming', clockIn: '2027-03-01T22:00', clockOut: '2027-03-02T02:00' }, at('2027-04-01T00:00'));
  night.streamLogs = [{ date: '2027-03-01', liveMinutes: 240, breakMinutes: 0 }];
  assert.equal(E.actual(night, '2027-03-01', '2027-03-02').reduce((a, x) => a + x.total, 0), 4);
  assert.equal(E.actual(night, '2027-03-02', '2027-03-02')[0].total, 0);

  const late = blank();
  late.settings.work = { days: [0, 1, 2, 3, 4, 5, 6], start: '16:00', end: '00:00' };
  S.clockIn(late, { activity: 'content' }, at('2027-03-01T20:00'));
  assert.match(S.reminder(late, at('2027-03-01T23:40'), {}).body, /ends in 20/);
  late.settings.work = { days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '17:00' };
  assert.equal(S.reminder(late, at('2027-03-01T20:01'), {}), null);
});
