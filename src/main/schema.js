'use strict';
/* Versioned data model. normalize() validates every save, load and import;
   migrate() upgrades older files. Both are safe to run repeatedly. */
const { randomUUID } = require('crypto');

const VERSION = 3;
const EVENT_TYPES = ['production', 'administration', 'special', 'custom'];
const str = (v, max = 20000) => (typeof v === 'string' ? v.slice(0, max) : '');
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const id = (v) => str(v, 80) || randomUUID();
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
const time = (v, d = '') => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
const num = (v, d = 0, min = 0, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const one = (v, list, d = list[0]) => (list.includes(v) ? v : d);
const words = (v, max = 60) => (Array.isArray(v) ? v.map((t) => str(t, max).trim()).filter(Boolean) : []);
const stamp = (v) => str(v, 40) || new Date().toISOString();
const moment = (v) => (typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : '');
const numberMap = (v) => Object.fromEntries(Object.entries(obj(v)).slice(0, 30).map(([k, n]) => [k.slice(0, 40), num(n, 0, 0, 100000)]));

const STAGES = [
  ['scripting', 'Scripting & Research', ['Research topic & references', 'Outline hook and structure', 'Write script', 'Proofread script']],
  ['recording', 'Recording', ['Set up mic, camera and capture', 'Record voiceover / A-roll', 'Capture B-roll / gameplay']],
  ['editing', 'Editing', ['Rough cut', 'Add B-roll, graphics and captions', 'Music and sound mix']],
  ['finalization', 'Finalization', ['Watch full review', 'Color / audio polish', 'Export final render']],
  ['prepost', 'Pre-Post Checklist', ['Description written', 'Thumbnail created & verified']]
];
const LIMIT_KEYS = ['dailyHours', 'weeklyHours', 'sessionMinutes', 'continuousMinutes', 'streamMinutes', 'consecutiveDays', 'breakEveryMinutes', 'breakMinutes', 'restHours', 'adminHours'];
const WIDGETS = ['stats', 'calendar', 'deadlines', 'burnout', 'top3', 'productions', 'releases', 'streaming', 'capacity', 'checkin', 'timer', 'backlog', 'goals', 'history', 'recovery'];
const DEFAULT_VISIBLE = ['stats', 'calendar', 'deadlines', 'burnout'];
const STATUSES = ['Idea', 'Research Candidate', 'Script In Progress', 'Script Complete', 'Recording', 'Editing', 'Finalization', 'Scheduled', 'Published'];

// Illustrative starter estimates; every value is editable.
const PRESETS = [
  ['standard', 'Standard Video', 'fixed', 10], ['tutorial', 'Tutorial', 'fixed', 12], ['documentary', 'Documentary', 'fixed', 40],
  ['spotlight', 'Spotlight', 'fixed', 8], ['highlight', 'Stream Highlight', 'fixed', 4], ['short', 'Short-Form Video', 'fixed', 2], ['custom', 'Custom Format', 'fixed', 0]
];

const defaultTemplate = () => STAGES.map(([sid, name, tasks]) => ({ id: sid, name, tasks: [...tasks] }));
function template(input) {
  const given = arr(input);
  return defaultTemplate().map((def) => {
    const found = given.find((s) => s.id === def.id);
    if (!found || !Array.isArray(found.tasks)) return def;
    return { ...def, tasks: found.tasks.map((t) => str(t, 300).trim()).filter(Boolean) };
  });
}
const limits = (v) => Object.fromEntries(LIMIT_KEYS.map((k) => {
  const l = obj(obj(v)[k]);
  return [k, { value: num(l.value, 0, 0, 100000), hard: !!l.hard }];
}));

function settings(input) {
  const s = obj(input);
  const work = obj(s.work); const rec = obj(s.recovery); const hol = obj(s.holidays); const st = obj(s.streaming);
  const ci = obj(s.checkins); const tr = obj(s.trends); const bo = obj(s.burnout); const tp = obj(s.teleprompter);
  const an = obj(s.analytics); const sg = obj(s.strategy); const cr = obj(s.creator); const fo = obj(s.focus);
  const profiles = arr(bo.profiles).map((p) => ({ id: id(p.id), name: str(p.name, 80) || 'Profile', limits: limits(p.limits) }));
  if (!profiles.length) profiles.push({ id: 'default', name: 'Custom Creator', limits: limits({}) });
  const presets = Array.isArray(obj(s.production).presets) ? arr(obj(s.production).presets) : PRESETS.map(([pid, name, method, hours]) => ({ id: pid, name, method, hours }));
  const widgets = arr(obj(s.dashboard).widgets).filter((w) => WIDGETS.includes(w.id)).map((w) => ({ id: w.id, visible: !!w.visible }));
  for (const w of WIDGETS) if (!widgets.some((x) => x.id === w)) widgets.push({ id: w, visible: DEFAULT_VISIBLE.includes(w) });
  return {
    scriptFolder: str(s.scriptFolder, 1000),
    theme: s.theme === 'light' ? 'light' : 'dark',
    accent: /^#[0-9a-f]{6}$/i.test(s.accent) ? s.accent : '#7c6cff',
    dueSoonDays: Number.isInteger(s.dueSoonDays) && s.dueSoonDays >= 1 && s.dueSoonDays <= 60 ? s.dueSoonDays : 3,
    weekStartsMonday: !!s.weekStartsMonday,
    template: template(s.template),
    onboarded: !!s.onboarded,
    creator: { name: str(cr.name, 80), platforms: words(cr.platforms), categories: words(cr.categories) },
    work: {
      days: Array.isArray(work.days) ? work.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [],
      start: time(work.start, '09:00'), end: time(work.end, '17:00'), warnOutside: !!work.warnOutside
    },
    production: {
      presets: presets.map((p) => ({ id: id(p.id), name: str(p.name, 80), method: one(p.method, ['fixed', 'perMinute', 'stages', 'manual', 'historical']), hours: num(p.hours), perMinute: num(p.perMinute), stages: numberMap(p.stages) }))
    },
    burnout: { profiles, activeId: profiles.some((p) => p.id === bo.activeId) ? bo.activeId : profiles[0].id, yellow: num(bo.yellow, 80, 1, 500), red: num(bo.red, 100, 1, 500) },
    recovery: { weekdays: Object.fromEntries(Object.entries(obj(rec.weekdays)).filter(([k, v]) => /^[0-6]$/.test(k) && ['hard', 'soft'].includes(v))), minPerWeek: num(rec.minPerWeek, 0, 0, 7) },
    holidays: { us: !!hol.us, blockWeek: !!hol.blockWeek, level: one(hol.level, ['soft', 'hard']), custom: arr(hol.custom).map((h) => ({ date: day(h.date), name: str(h.name, 120) })).filter((h) => h.date), exceptions: words(hol.exceptions).filter(day) },
    streaming: {
      goalHours: num(st.goalHours), contractHours: num(st.contractHours), contractPeriod: one(st.contractPeriod, ['month', 'week']), breaksCount: !!st.breaksCount,
      restEvery: num(st.restEvery), restMinutes: num(st.restMinutes), mealEvery: num(st.mealEvery), mealMinutes: num(st.mealMinutes), reminders: !!st.reminders
    },
    checkins: { frequency: one(ci.frequency, ['off', 'daily', 'weekly', 'biweekly', 'custom']), customDays: num(ci.customDays, 10, 1, 365), lowAt: num(ci.lowAt, 2, 1, 5), stressAt: num(ci.stressAt, 4, 1, 5) },
    trends: { enabled: tr.enabled !== false, weeks: num(tr.weeks, 4, 2, 12), increasePct: num(tr.increasePct, 20, 1, 500), ratingChange: num(tr.ratingChange, 1, 0.5, 4) },
    focus: { minutes: num(fo.minutes, 25, 1, 600), light: !!fo.light },
    analytics: { enabled: !!an.enabled, refreshHours: num(an.refreshHours, 0, 0, 168), notifications: !!an.notifications, lastSuccess: str(an.lastSuccess, 40) },
    strategy: { reviewFrequency: one(sg.reviewFrequency, ['off', 'weekly', 'biweekly', 'monthly', 'custom']), reviewDays: num(sg.reviewDays, 60, 1, 366), statuses: words(sg.statuses).length ? words(sg.statuses) : [...STATUSES] },
    dashboard: { widgets },
    workTracking: (() => { const w = obj(s.workTracking); return {
      enabled: w.enabled !== false, defaultActivity: one(w.defaultActivity, ['', 'streaming', 'content']), requireSelection: w.requireSelection !== false,
      breaks: w.breaks !== false, streamBreaksCount: !!w.streamBreaksCount, recovery: w.recovery !== false, employmentFatigue: !!w.employmentFatigue }; })(),
    tray: { enabled: obj(s.tray).enabled !== false, closeToTray: !!obj(s.tray).closeToTray },
    reminders: (() => { const r = obj(s.reminders); return {
      enabled: r.enabled !== false, clockOut: r.clockOut !== false, first: num(r.first, 30, 0, 600), second: num(r.second, 15, 0, 600), atEnd: r.atEnd !== false,
      snooze: num(r.snooze, 15, 1, 600), quietStart: time(r.quietStart), quietEnd: time(r.quietEnd), continuous: r.continuous !== false, breaks: !!r.breaks,
      daily: !!r.daily, weekly: !!r.weekly, recovery: !!r.recovery, sound: r.sound !== false, cooldown: num(r.cooldown, 10, 1, 600) }; })(),
    personal: (() => { const p = obj(s.personal); return { categories: words(p.categories, 40), defaultAvailability: one(p.defaultAvailability, ['hard', 'soft', 'info']), defaultPrivacy: one(p.defaultPrivacy, ['private', 'public', 'busy']) }; })(),
    calendars: { productionBusy: obj(s.calendars).productionBusy !== false, actual: !!obj(s.calendars).actual },
    teleprompter: {
      fontSize: num(tp.fontSize, 52, 18, 160), lineHeight: num(tp.lineHeight, 1.5, 1, 3), paragraphGap: num(tp.paragraphGap, 0.8, 0, 4),
      wordGap: num(tp.wordGap, 0, 0, 0.6), margin: num(tp.margin, 10, 0, 35), speed: num(tp.speed, 60, 5, 400), mirror: !!tp.mirror, micId: str(tp.micId, 200)
    }
  };
}

const idea = (i) => ({
  id: id(i.id), title: str(i.title, 300), concept: str(i.concept), category: str(i.category, 80),
  priority: one(i.priority, ['Low', 'Medium', 'High'], 'Medium'), tags: words(i.tags, 40), createdAt: stamp(i.createdAt),
  nicheId: str(i.nicheId, 80), channelId: str(i.channelId, 80), status: str(i.status, 60)
});
function video(v) {
  const stages = arr(v.stages);
  const e = obj(v.estimate); const g = obj(v.goal);
  return {
    ...idea(v),
    publishDate: day(v.publishDate), publishedAt: str(v.publishedAt, 40), notes: str(v.notes, 100000),
    milestones: arr(v.milestones).map((m) => ({ id: id(m.id), title: str(m.title, 200), date: day(m.date), done: !!m.done })),
    stages: STAGES.map(([sid, name]) => ({ id: sid, name, tasks: arr((stages.find((s) => s.id === sid) || {}).tasks).map((t) => ({ id: id(t.id), title: str(t.title, 300), done: !!t.done, estimateMinutes: num(t.estimateMinutes, 0, 0, 100000) })) })),
    remainingOverride: num(v.remainingOverride, 0, 0, 100000),
    scripts: arr(v.scripts).map((s) => ({ id: id(s.id), type: s.type === 'url' ? 'url' : 'file', target: str(s.target, 4000), label: str(s.label, 300), addedAt: stamp(s.addedAt) })),
    presetId: str(v.presetId, 80), finishedMinutes: num(v.finishedMinutes),
    estimate: { method: one(e.method, ['', 'fixed', 'perMinute', 'stages', 'manual', 'historical']), hours: num(e.hours), perMinute: num(e.perMinute), stages: numberMap(e.stages) },
    sourceType: one(v.sourceType, ['', 'Livestream', 'Long-form video', 'Existing footage']), sourceId: str(v.sourceId, 80), clips: str(v.clips, 500),
    youtubeUrl: str(v.youtubeUrl, 500), goal: { views: num(g.views), date: day(g.date) }
  };
}
const schedule = (x) => ({
  id: id(x.id), title: str(x.title, 200), date: day(x.date), start: time(x.start, '09:00'), end: time(x.end, '10:00'),
  repeat: one(x.repeat, ['none', 'weekly', 'biweekly', 'monthly', 'custom']), interval: num(x.interval, 1, 1, 730), until: day(x.until),
  timeZone: str(x.timeZone, 60), fromSeries: str(x.fromSeries, 80), monthDay: num(x.monthDay, 0, 0, 31),
  exceptions: Object.fromEntries(Object.entries(obj(x.exceptions)).filter(([k]) => day(k)).map(([k, v]) => [k, { cancelled: !!obj(v).cancelled, replaced: !!obj(v).replaced, date: day(obj(v).date), start: time(obj(v).start), end: time(obj(v).end) }]))
});

// Fields shared by personal commitments and other calendar events.
const details = (x) => ({
  description: str(x.description, 4000), endDate: day(x.endDate), allDay: !!x.allDay, privacy: one(x.privacy, ['private', 'public', 'busy']),
  reminderMinutes: num(x.reminderMinutes, 0, 0, 10080), createdAt: stamp(x.createdAt), updatedAt: stamp(x.updatedAt || x.createdAt)
});
function commitment(x) {
  const type = one(x.type, ['family', 'appointment', 'medical', 'education', 'employment', 'travel', 'errands', 'personal', 'vacation', 'recovery', 'unavailable', 'available', 'custom']);
  return { ...schedule(x), ...details(x), type, category: str(x.category, 40), availability: one(x.availability, ['hard', 'soft', 'info'], type === 'available' ? 'info' : 'hard'),
    protect: one(x.protect, ['', 'soft', 'hard']), activated: !!x.activated };
}
const calendarEvent = (x) => ({
  ...schedule(x), ...details(x), type: one(x.type, EVENT_TYPES), status: one(x.status, ['planned', 'in progress', 'completed', 'canceled', 'rescheduled']),
  availability: one(x.availability, ['info', 'soft', 'hard']), projectId: str(x.projectId, 80), taskId: str(x.taskId, 80), stage: str(x.stage, 40), estimatedMinutes: num(x.estimatedMinutes, 0, 0, 100000)
});
function session(s) {
  const clockIn = moment(s.clockIn);
  return {
    id: id(s.id), activity: s.activity === 'streaming' ? 'streaming' : 'content', clockIn, clockOut: moment(s.clockOut),
    breaks: arr(s.breaks).map((b) => ({ start: moment(b.start), end: moment(b.end) })).filter((b) => b.start),
    projectId: str(s.projectId, 80), stage: str(s.stage, 40), taskId: str(s.taskId, 80), eventId: str(s.eventId, 80), notes: str(s.notes, 2000),
    lastSeen: moment(s.lastSeen) || moment(s.clockOut) || clockIn, interrupted: !!s.interrupted, createdAt: stamp(s.createdAt), updatedAt: stamp(s.updatedAt)
  };
}
// A 2.1 timer becomes a session. One left running is never counted without asking.
function sessionFromTimer(t) {
  const now = Date.now();
  const saved = num(t.accumulatedMs, 0, 0, 24 * 3600000);
  const at = (ms) => new Date(ms).toISOString();
  const base = { activity: 'content', projectId: t.videoId, stage: str(t.stage, 40), notes: 'Timer carried over from version 2.1', createdAt: at(now) };
  const startedAt = num(t.startedAt, 0, 0, now);
  if (startedAt) return session({ ...base, clockIn: at(startedAt - saved), clockOut: '', lastSeen: at(startedAt), interrupted: true });
  return saved < 60000 ? null : session({ ...base, clockIn: at(now - saved), clockOut: at(now) });
}

function normalize(raw) {
  const d = obj(raw);
  const carried = d.timer && typeof d.timer === 'object' ? sessionFromTimer(d.timer) : null;
  const sessions = arr(d.sessions).map(session).filter((x) => x.clockIn);
  if (carried) sessions.push(carried);
  let open = false; // there can only ever be one running session
  for (let i = sessions.length - 1; i >= 0; i -= 1) if (!sessions[i].clockOut) { if (open) sessions[i].clockOut = sessions[i].lastSeen; open = true; }
  return {
    version: VERSION,
    settings: settings(d.settings),
    ideas: arr(d.ideas).map(idea),
    videos: arr(d.videos).map(video),
    streams: arr(d.streams).map((x) => ({ ...schedule(x), prepMinutes: num(x.prepMinutes, 0, 0, 1440) })),
    streamLogs: arr(d.streamLogs).map((l) => ({ id: id(l.id), streamId: str(l.streamId, 80), key: day(l.key), title: str(l.title, 200), date: day(l.date), liveMinutes: num(l.liveMinutes, 0, 0, 2880), breakMinutes: num(l.breakMinutes, 0, 0, 2880), notes: str(l.notes, 2000) })),
    commitments: arr(d.commitments).map(commitment),
    events: arr(d.events).map(calendarEvent),
    sessions,
    timeLogs: arr(d.timeLogs).map((l) => ({ id: id(l.id), videoId: str(l.videoId, 80), stage: str(l.stage, 40), date: day(l.date), minutes: num(l.minutes, 0, 0, 1440), notes: str(l.notes, 2000), source: l.source === 'timer' ? 'timer' : 'manual' })),
    checkins: arr(d.checkins).map((c) => ({ id: id(c.id), date: day(c.date), energy: num(c.energy, 0, 0, 5), motivation: num(c.motivation, 0, 0, 5), sleep: num(c.sleep, 0, 0, 5), stress: num(c.stress, 0, 0, 5), recovery: num(c.recovery, 0, 0, 5) })).filter((c) => c.date).sort((a, b) => a.date.localeCompare(b.date)),
    overrides: words(d.overrides).filter(day),
    recoveryExtra: words(d.recoveryExtra).filter(day),
    niches: arr(d.niches).map((n) => ({ id: id(n.id), name: str(n.name, 120), description: str(n.description, 2000), audience: str(n.audience, 500), formats: str(n.formats, 300), priority: one(n.priority, ['High', 'Medium', 'Low'], 'Medium'), status: one(n.status, ['Active', 'Testing', 'Paused']) })),
    channels: arr(d.channels).map((c) => ({ id: id(c.id), name: str(c.name, 120), notes: str(c.notes, 2000), goalViews: num(c.goalViews) })),
    cadence: arr(d.cadence).map((c) => ({ id: id(c.id), format: str(c.format, 80), count: num(c.count, 1, 0, 1000), period: one(c.period, ['week', 'month']), kind: one(c.kind, ['Preferred', 'Contractual', 'Optional']), channelId: str(c.channelId, 80) })),
    categoryGoals: arr(d.categoryGoals).map((g) => ({ id: id(g.id), category: str(g.category, 80), views: num(g.views), date: day(g.date) })),
    reviews: arr(d.reviews).map((r) => ({ id: id(r.id), date: day(r.date), skipped: !!r.skipped, enjoyment: num(r.enjoyment, 0, 0, 5), notes: str(r.notes, 5000) })),
    snapshots: arr(d.snapshots).map((s) => ({ videoId: str(s.videoId, 80), at: stamp(s.at), views: num(s.views), likes: num(s.likes), comments: num(s.comments), publishedAt: str(s.publishedAt, 40), source: s.source === 'api' ? 'api' : 'manual' })),
    top3: { date: day(obj(d.top3).date), ids: words(obj(d.top3).ids, 80).slice(0, 3) },
    lastVideoId: str(d.lastVideoId, 80)
  };
}

const looksLikePlanner = (raw) => !!raw && typeof raw === 'object' && [1, 2, 3].includes(raw.version) && Array.isArray(raw.ideas) && Array.isArray(raw.videos);

// Returns every id/title/task that must survive a migration.
function fingerprint(d) {
  return JSON.stringify({
    ideas: arr(d.ideas).map((i) => [i.id, i.title, i.concept]),
    videos: arr(d.videos).map((v) => [v.id, v.title, v.concept, v.publishDate || '', v.notes || '',
      arr(v.scripts).map((s) => s.target), arr(v.milestones).map((m) => [m.title, m.date, !!m.done]),
      arr(v.stages).flatMap((s) => arr(s.tasks).map((t) => [t.title, !!t.done]))]),
    streams: arr(d.streams).map((x) => [x.id, x.date]),
    commitments: arr(d.commitments).map((x) => [x.id, x.title, x.date]),
    logs: [...arr(d.timeLogs), ...arr(d.streamLogs)].map((x) => [x.id, x.date]),
    checkins: arr(d.checkins).map((x) => x.date).sort()
  });
}

function migrate(raw) {
  if (!looksLikePlanner(raw)) {
    if (raw && raw.version > VERSION) throw new Error('This data was made by a newer version of the app.');
    throw new Error('Not a Foxy Management (Video Workflow Planner) database.');
  }
  const next = normalize(raw);
  // Existing installations keep their settings and are not sent through onboarding.
  if (raw.version === 1) next.settings.onboarded = true;
  if (fingerprint(next) !== fingerprint(raw)) throw new Error('Migration check failed: some records would have changed.');
  return next;
}

module.exports = { EVENT_TYPES, VERSION, normalize, migrate, looksLikePlanner, fingerprint, defaultTemplate, LIMIT_KEYS, WIDGETS, DEFAULT_VISIBLE, STATUSES };
