'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../src/shared/engine');
const F = require('../src/shared/follow');
const schema = require('../src/main/schema');
const store = require('../src/main/store');

const v1 = () => ({
  version: 1,
  settings: { scriptFolder: 'D:\\Scripts', theme: 'light', accent: '#ff0000', dueSoonDays: 5, weekStartsMonday: true, template: [{ id: 'editing', tasks: ['My cut'] }] },
  ideas: [{ id: 'i1', title: 'Idea', concept: 'Hook', category: 'Vlog', priority: 'High', tags: ['a'], createdAt: '2026-01-01T00:00:00.000Z' }],
  videos: [{ id: 'v1', title: 'Video', concept: '', category: '', priority: 'Low', tags: [], createdAt: '2026-01-01T00:00:00.000Z', publishDate: '2027-01-10', publishedAt: '', notes: 'keep me',
    milestones: [{ id: 'm', title: 'Lock', date: '2027-01-05', done: true }], scripts: [{ id: 's', type: 'file', target: 'D:\\Scripts\\a.docx', label: 'a.docx' }],
    stages: [{ id: 'recording', tasks: [{ id: 't', title: 'Record', done: true }, { id: 'u', title: 'Retake', done: false }] }] }]
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vwp-'));
const blank = () => schema.normalize({});

test('migration preserves records and settings, with a verified backup', () => {
  const dir = tmp();
  const text = JSON.stringify(v1());
  fs.writeFileSync(path.join(dir, 'planner-data.json'), text);
  const r = store.load(dir);
  assert.equal(r.blocked, false);
  assert.equal(r.data.version, 2);
  assert.equal(schema.fingerprint(r.data), schema.fingerprint(v1()));
  assert.equal(r.data.settings.scriptFolder, 'D:\\Scripts');
  assert.equal(r.data.settings.accent, '#ff0000');
  assert.deepEqual(r.data.settings.template[2].tasks, ['My cut']);
  assert.equal(r.data.settings.onboarded, true);
  const [backup] = fs.readdirSync(path.join(dir, 'backups'));
  assert.equal(fs.readFileSync(path.join(dir, 'backups', backup), 'utf8'), text);
});
test('migration is idempotent', () => {
  const once = schema.migrate(v1());
  assert.deepEqual(schema.migrate(structuredClone(once)), once);
});
test('damaged data recovers from the backup and is never silently replaced', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'planner-data.json'), '{broken');
  let r = store.load(dir);
  assert.equal(r.blocked, true);
  assert.equal(fs.readFileSync(path.join(dir, 'planner-data.json'), 'utf8'), '{broken');
  fs.writeFileSync(path.join(dir, 'planner-data.json.bak'), JSON.stringify(v1()));
  r = store.load(dir);
  assert.equal(r.blocked, false);
  assert.equal(r.data.videos[0].notes, 'keep me');
});
test('newer databases and foreign files are refused', () => {
  assert.throws(() => schema.migrate({ version: 9, ideas: [], videos: [] }), /newer/);
  assert.throws(() => schema.migrate({ hello: 1 }));
});
test('new installations are neutral', () => {
  const s = blank().settings;
  assert.deepEqual(s.work.days, []);
  assert.deepEqual(s.recovery.weekdays, {});
  assert.equal(s.holidays.us, false);
  assert.equal(s.streaming.contractHours, 0);
  assert.ok(Object.values(s.burnout.profiles[0].limits).every((l) => l.value === 0));
});
test('recurrence, cancellation and rescheduling', () => {
  const s = [{ date: '2027-01-04', repeat: 'weekly', start: '18:00', end: '20:00', exceptions: { '2027-01-11': { cancelled: true }, '2027-01-18': { date: '2027-01-19' } } }];
  const o = E.occurrences(s, '2027-01-01', '2027-01-31');
  assert.deepEqual(o.filter((x) => !x.cancelled).map((x) => x.date), ['2027-01-04', '2027-01-19', '2027-01-25']);
  assert.equal(E.occurrences([{ date: '2027-01-31', repeat: 'monthly', start: '1:00', end: '2:00' }], '2027-02-01', '2027-02-28')[0].date, '2027-02-28');
});
test('contract counts logged broadcast time only, with optional breaks', () => {
  const d = blank();
  d.settings.streaming.contractHours = 3;
  d.streams = [{ id: 'a', date: '2027-03-01', repeat: 'weekly', start: '18:00', end: '21:00', exceptions: {} }];
  assert.equal(E.contract(d, '2027-03-15').done, 0);
  assert.equal(E.contract(d, '2027-03-15').met, false);
  d.streamLogs = [{ date: '2027-03-01', liveMinutes: 200, breakMinutes: 30 }];
  assert.equal(E.contract(d, '2027-03-15').met, false);
  d.settings.streaming.breaksCount = true;
  assert.equal(E.contract(d, '2027-03-15').met, true);
});
test('break plan follows user settings', () => {
  const d = blank();
  assert.deepEqual(E.breakPlan(d, '10:00', '14:00'), []);
  d.settings.streaming.restEvery = 90; d.settings.streaming.restMinutes = 10;
  assert.deepEqual(E.breakPlan(d, '10:00', '14:00').map((b) => b.at), [90, 180]);
});
test('hard and soft recovery give zero capacity until overridden', () => {
  const d = blank();
  d.settings.work.days = [0, 1, 2, 3, 4, 5, 6];
  assert.equal(E.dayCapacity(d, '2027-01-04').hours, 8);
  for (const level of ['hard', 'soft']) {
    d.settings.recovery.weekdays = { 1: level };
    assert.equal(E.dayCapacity(d, '2027-01-04').hours, 0);
    assert.equal(E.protection(d, '2027-01-04').level, level);
  }
  d.overrides = ['2027-01-04'];
  assert.equal(E.dayCapacity(d, '2027-01-04').hours, 8);
});
test('holidays are optional and observed; whole-week blocking is opt-in', () => {
  const d = blank();
  assert.equal(E.holidayOn(d, '2027-12-24'), '');
  d.settings.holidays.us = true;
  assert.match(E.holidayOn(d, '2027-12-24'), /observed/);
  assert.match(E.holidayOn(d, '2027-12-31'), /New Year/);
  assert.equal(E.holidayOn(d, '2027-11-22'), '');
  d.settings.holidays.blockWeek = true;
  assert.match(E.holidayOn(d, '2027-11-22'), /Thanksgiving week/);
});
test('commitments and limits reduce capacity; optional time needs activation', () => {
  const d = blank();
  d.settings.work.days = [1];
  d.commitments = [{ type: 'education', date: '2027-01-04', repeat: 'none', start: '09:00', end: '12:00' }];
  assert.equal(E.dayCapacity(d, '2027-01-04').hours, 5);
  d.settings.burnout.profiles[0].limits.weeklyHours.value = 4;
  assert.equal(E.capacity(d, '2027-01-04', '2027-01-10')[0].hours, 4);
  d.commitments.push({ type: 'available', date: '2027-01-05', repeat: 'none', start: '18:00', end: '20:00' });
  assert.equal(E.dayCapacity(d, '2027-01-05').hours, 0);
  d.commitments[1].activated = true;
  assert.equal(E.dayCapacity(d, '2027-01-05').hours, 2);
});
test('estimates, no double counting and shortfall forecast', () => {
  const d = schema.migrate(v1());
  d.settings.work.days = [0, 1, 2, 3, 4, 5, 6];
  const v = d.videos[0];
  v.estimate = { method: 'manual', hours: 30, perMinute: 0, stages: {} };
  d.timeLogs = [{ videoId: 'v1', stage: 'editing', date: '2027-01-08', minutes: 120 }, { videoId: '', stage: 'admin', date: '2027-01-08', minutes: 60 }];
  d.streamLogs = [{ date: '2027-01-08', liveMinutes: 60, breakMinutes: 0 }];
  assert.equal(E.actual(d, '2027-01-08', '2027-01-08')[0].total, 4);
  assert.equal(E.estimate(d, v).remaining, 28);
  const f = E.forecast(d, '2027-01-09')[0];
  assert.equal(f.available, 16);
  assert.equal(f.shortfall, 12);
  assert.equal(f.risk, 'red');
  assert.equal(v.publishDate, '2027-01-10');
  v.estimate = { method: 'perMinute', hours: 0, perMinute: 1.5, stages: {} }; v.finishedMinutes = 10;
  assert.equal(E.estimate(d, v).total, 15);
});
test('burnout warnings use custom thresholds and explain themselves', () => {
  const d = blank();
  d.timeLogs = [{ videoId: '', stage: 'editing', date: '2027-01-08', minutes: 300 }];
  assert.deepEqual(E.warnings(d, '2027-01-08'), []);
  d.settings.burnout.profiles[0].limits.dailyHours.value = 6;
  assert.equal(E.warnings(d, '2027-01-08')[0].level, 'yellow');
  d.settings.burnout.profiles[0].limits.dailyHours.value = 4;
  assert.equal(E.warnings(d, '2027-01-08')[0].level, 'red');
  assert.match(E.warnings(d, '2027-01-08')[0].why, /5h/);
});
test('check-ins, trends and recovery history do not invent data', () => {
  const d = blank();
  assert.equal(E.checkinDue(d, '2027-01-01'), false);
  d.settings.checkins.frequency = 'weekly';
  assert.equal(E.checkinDue(d, '2027-01-01'), true);
  assert.deepEqual(E.trends(d, '2027-03-01'), []);
  for (let i = 1; i <= 56; i += 1) d.timeLogs.push({ stage: 'editing', date: E.addDays('2027-03-01', -i), minutes: i <= 28 ? 180 : 60 });
  assert.ok(E.trends(d, '2027-03-01').some((t) => /up \d+%/.test(t)));
  d.settings.recovery.weekdays = { 0: 'hard' };
  const h = E.recoveryHistory(d, '2027-02-01', '2027-02-28');
  assert.equal(h.planned, 4); assert.equal(h.interrupted, 4);
});
test('planner respects boundaries and only proposes', () => {
  const d = schema.migrate(v1());
  d.settings.work.days = [0, 1, 2, 3, 4, 5, 6];
  d.settings.recovery.weekdays = { 0: 'hard' };
  d.videos[0].estimate = { method: 'manual', hours: 200, perMinute: 0, stages: {} };
  const before = JSON.stringify(d);
  const p = E.adjustPlan(d, '2027-01-04');
  assert.ok(p.plan.every((x) => E.weekday(x.date) !== 0 && x.hours <= 8));
  assert.ok(p.unplaced[0].hours > 0);
  assert.equal(JSON.stringify(d), before);
  assert.match(E.recommend(d, '2027-01-10').rest, /recovery/);
  assert.equal(E.recommend(d, '2027-01-04').items[0].video.id, 'v1');
});
test('youtube links', () => {
  for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'https://youtu.be/dQw4w9WgXcQ?si=x', 'https://youtube.com/shorts/dQw4w9WgXcQ']) assert.equal(E.youtubeId(u), 'dQw4w9WgXcQ');
  for (const u of ['https://evil.com/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://youtu.be/short', 'x']) assert.equal(E.youtubeId(u), '');
  assert.equal(E.pruneSnapshots([{ source: 'api', at: '2020-01-01' }, { source: 'manual', at: '2020-01-01' }], Date.now()).length, 1);
});

const SCRIPT = 'Welcome back to the channel. Today we are going to build a small house in the mountains, and then we will test it in a storm. First we need to gather wood from the forest near the river. After that, the foundation goes down and the walls go up. Finally, stick around to see whether the roof survives the night. Thanks for watching and see you next week.';
const words = SCRIPT.split(/\s+/).flatMap(F.normalize);
const at = (w) => words.indexOf(w);
test('follower tracks speech, including recogniser mistakes', () => {
  assert.equal(F.locate(words, 'welcome back to the channel', 0), at('channel') + 1);
  assert.equal(F.locate(words, 'today we are gonna bild a small house', at('today')), at('house') + 1);
});
test('follower holds during silence and ad-libs', () => {
  assert.equal(F.locate(words, '', 10), null);
  assert.equal(F.locate(words, 'um excuse me my dog is barking loudly', 10), null);
  assert.equal(F.locate(words, 'the', 30), null);
});
test('follower recovers after skipped sentences and repeats', () => {
  assert.equal(F.locate(words, 'see whether the roof survives the night', 5), at('night') + 1);
  assert.equal(F.locate(words, 'welcome back to the channel today', 60), at('today') + 1);
});
test('numbers match their spoken form', () => {
  assert.deepEqual(F.normalize('25'), ['twenty', 'five']);
  assert.deepEqual(F.normalize("Don't"), ['dont']);
});
test('a recorded broadcast is not subtracted from capacity twice', () => {
  const d = blank();
  d.settings.work.days = [1];
  d.streams = [{ id: 'a', date: '2027-01-04', repeat: 'none', start: '18:00', end: '20:00', exceptions: {} }];
  d.streamLogs = [{ date: '2027-01-04', liveMinutes: 120, breakMinutes: 0 }];
  assert.equal(E.spent(d, '2027-01-04'), 0);
  assert.equal(E.recommend(d, '2027-01-04').left, 6);
});
