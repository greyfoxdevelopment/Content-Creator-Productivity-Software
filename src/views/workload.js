'use strict';
/* Time tracking, check-ins, workload history, recovery and burnout display. */

// ---------- timer: the single source of tracked time (Focus uses it too) ----------
function startTimer(videoId, stage, targetMinutes = 0) {
  if (data.timer) { toast('A timer is already running. Stop or save it first.', 'error'); return; }
  const p = Engine.protection(data, today());
  const begin = () => { data.timer = { videoId, stage, accumulatedMs: 0, startedAt: Date.now(), targetMinutes }; commit(); };
  if (p.level) modal('Recovery time', el('p', {}, `Today is ${p.level} recovery time (${p.reasons.join(', ')}). Start working anyway?`), 'Start anyway', begin);
  else begin();
}
function pauseTimer() {
  const t = data.timer;
  if (t.startedAt) { t.accumulatedMs += Date.now() - t.startedAt; t.startedAt = 0; }
  else t.startedAt = Date.now();
  commit();
}
function stopTimer() {
  const t = data.timer;
  if (t.startedAt) { t.accumulatedMs += Date.now() - t.startedAt; t.startedAt = 0; commit(); }
  const minutes = Math.round(Engine.timerMinutes(t, Date.now()));
  if (minutes < 1) { data.timer = null; commit(); toast('Less than a minute: nothing saved.'); return; }
  formModal('Save this session', [
    { key: 'minutes', label: 'Minutes worked', type: 'number', value: minutes, required: true },
    { key: 'date', label: 'Date', type: 'date', value: today(), required: true },
    { key: 'notes', label: 'Notes', value: '' }
  ], (v) => {
    if (!data.timer) return true;
    data.timeLogs.push({ id: uid(), videoId: t.videoId, stage: t.stage, date: v.date, minutes: Math.min(1440, v.minutes), notes: v.notes, source: 'timer' });
    data.timer = null;
    commit();
    return true;
  });
}
const clockText = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const elapsed = () => data.timer.accumulatedMs + (data.timer.startedAt ? Date.now() - data.timer.startedAt : 0);
function timerControls() {
  const t = data.timer;
  return el('div', { class: 'row' },
    el('b', { class: 'clock' }, clockText(elapsed())),
    el('span', { class: 'muted' }, `${t.videoId ? videoTitle(t.videoId) : 'General'} · ${stageName(t.stage)}${t.targetMinutes ? ` · goal ${t.targetMinutes} min` : ''}`),
    btn(t.startedAt ? 'Pause' : 'Resume', pauseTimer, 'sm'),
    btn('Stop & save', stopTimer, 'sm primary'),
    btn('Discard', () => confirmDelete('Discard this session without saving?', () => { data.timer = null; commit(); }), 'sm danger'));
}
function renderTimerBar() {
  $('#timer-bar').replaceChildren(...(data.timer ? [timerControls()] : []));
}
let notified = 0;
setInterval(() => {
  if (!data || !data.timer) return;
  for (const node of document.querySelectorAll('.clock')) node.textContent = clockText(elapsed());
  const t = data.timer;
  if (t.startedAt && t.targetMinutes && elapsed() >= t.targetMinutes * 60000 && notified !== t.startedAt) {
    notified = t.startedAt;
    pauseTimer();
    toast(`${t.targetMinutes} minutes done. A short break is a good idea.`);
  }
}, 1000);

function editTimeLog(log, videoId) {
  const x = log || { videoId: videoId || '', stage: 'editing', date: today(), minutes: 30, notes: '' };
  formModal(log ? 'Edit time entry' : 'Add time entry', [
    { key: 'videoId', label: 'Project', type: 'select', options: [['', 'General (no project)'], ...data.videos.map((v) => [v.id, v.title])], value: x.videoId },
    { key: 'stage', label: 'Stage', type: 'select', options: TIME_STAGES, value: x.stage },
    { key: 'date', label: 'Date', type: 'date', value: x.date, required: true },
    { key: 'minutes', label: 'Minutes', type: 'number', value: x.minutes, required: true },
    { key: 'notes', label: 'Notes', value: x.notes }
  ], (v) => {
    if (v.minutes > 1440) { toast('An entry cannot be longer than a day.', 'error'); return false; }
    const dup = data.timeLogs.some((l) => l !== log && l.videoId === v.videoId && l.stage === v.stage && l.date === v.date && l.minutes === v.minutes && l.notes === v.notes);
    if (dup) { toast('An identical entry already exists.', 'error'); return false; }
    if (log) Object.assign(log, v); else data.timeLogs.push({ ...v, id: uid(), source: 'manual' });
    commit();
    return true;
  });
}

// ---------- check-ins ----------
const SCALES = [['energy', 'Energy', '1 = drained, 5 = full'], ['motivation', 'Motivation', '1 = none, 5 = high'], ['sleep', 'Sleep quality', '1 = poor, 5 = great'], ['stress', 'Stress', '1 = calm, 5 = very high'], ['recovery', 'Recovery', '1 = not recovered, 5 = rested']];
function checkinModal() {
  formModal('Check-in (every question is optional)', SCALES.map(([key, label, help]) => ({ key, label: `${label} (${help})`, type: 'select', options: [['', 'Skip'], '1', '2', '3', '4', '5'] })), (v) => {
    const entry = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x) || 0]));
    if (!Object.values(entry).some(Boolean)) return true;
    data.checkins = data.checkins.filter((c) => c.date !== today());
    data.checkins.push({ ...entry, id: uid(), date: today() });
    commit();
    return true;
  });
}

// ---------- warnings ----------
const LEVEL_TEXT = { green: 'Green – within your limits', yellow: 'Yellow – getting close', red: 'Red – over a limit' };
const LEVEL_CLASS = { green: 's-ontrack', yellow: 's-soon', red: 's-overdue' };
function warningPanel(title = 'Workload status') {
  const list = Engine.warnings(data, today());
  const level = Engine.overall(list);
  const noLimits = Object.values(Engine.profile(data).limits).every((l) => !l.value);
  return panel(title,
    el('div', {}, el('span', { class: `badge ${LEVEL_CLASS[level]}` }, LEVEL_TEXT[level])),
    list.map((w) => el('div', { class: `card ${LEVEL_CLASS[w.level]} flag` }, el('b', {}, w.title), el('span', {}, w.why), w.advice && el('span', { class: 'small muted' }, w.advice))),
    !list.length && el('p', { class: 'muted small' }, noLimits ? 'No limits are set yet. Add yours under Settings > Burnout Protection.' : 'Nothing to flag.'));
}

// ---------- history ----------
const RANGES = [['28', 'Last 4 weeks'], ['56', 'Last 8 weeks'], ['84', 'Last 12 weeks'], ['182', 'Last 6 months'], ['365', 'Last 12 months'], ['custom', 'Custom range']];
function historyView() {
  const t = today();
  const from = ui.range === 'custom' ? ui.from || Engine.addDays(t, -27) : Engine.addDays(t, 1 - Number(ui.range));
  const to = ui.range === 'custom' ? ui.to || t : t;
  const valid = from <= to && Engine.diffDays(from, to) <= 1100;
  const weekly = Engine.limit(data, 'weeklyHours').value;
  const short = (d) => Engine.fromIso(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const weeks = valid ? Engine.weeks(data, from, to) : [];
  const rows = weeks.map((w) => ({ label: short(w.week), values: w }));
  const head = pageHeader('Workload History', tabs('workTab', [['history', 'History'], ['entries', 'Time entries'], ['recovery', 'Recovery'], ['checkins', 'Check-ins']]), btn('+ Time entry', () => editTimeLog(null)), btn('Check in', checkinModal, 'primary'));
  const rangeRow = el('div', { class: 'row' }, select(ui.range, RANGES, { 'aria-label': 'Range', onchange: (e) => { ui.range = e.target.value; render(); } }),
    ui.range === 'custom' && [input('date', from, { onchange: (e) => { ui.from = e.target.value; render(); } }), input('date', to, { onchange: (e) => { ui.to = e.target.value; render(); } })]);
  let body;
  if (ui.workTab === 'entries') {
    const list = [...data.timeLogs].sort((a, b) => b.date.localeCompare(a.date));
    body = panel(`Time entries (${list.length})`, list.length ? list.slice(0, 300).map((l) => el('div', { class: 'spread' },
      el('span', {}, `${niceDate(l.date)} · ${l.videoId ? videoTitle(l.videoId) : 'General'} · ${stageName(l.stage)} · ${l.minutes} min${l.notes ? ` · ${l.notes}` : ''}`),
      el('div', { class: 'row' }, btn('Edit', () => editTimeLog(l), 'sm'), removeBtn('Delete entry', () => confirmDelete('Delete this time entry?', () => { data.timeLogs = data.timeLogs.filter((x) => x !== l); commit(); }))))) : empty('No time tracked yet.'));
  } else if (ui.workTab === 'recovery') {
    const h = Engine.recoveryHistory(data, from, to);
    const isExtra = data.recoveryExtra.includes(t);
    body = el('div', { class: 'stack' }, rangeRow,
      el('div', { class: 'stats' }, [['Planned recovery days', h.planned], ['Completed', h.completed], ['Interrupted', h.interrupted], ['Extra recovery days', h.extra]].map(([l, v]) => el('div', { class: 'panel stat' }, el('b', {}, String(v)), el('span', { class: 'muted small' }, l)))),
      panel('By week', chart(h.weeks.map((w) => ({ label: short(w.week), values: w })), [['completed', 'Completed', 'c3'], ['interrupted', 'Interrupted', 'c4']], { unit: '' }),
        el('p', {}, `Current run of consecutive workdays: ${h.streak}`),
        el('div', {}, btn(isExtra ? 'Remove today as extra recovery' : 'I took today as extra recovery', () => { data.recoveryExtra = isExtra ? data.recoveryExtra.filter((d) => d !== t) : [...data.recoveryExtra, t]; commit(); }))));
  } else if (ui.workTab === 'checkins') {
    const list = data.checkins.filter((c) => c.date >= from && c.date <= to);
    body = el('div', { class: 'stack' }, rangeRow, panel('Ratings over time',
      list.length ? chart(list.map((c) => ({ label: short(c.date), values: c })), [['energy', 'Energy', 'c2'], ['sleep', 'Sleep', 'c3'], ['stress', 'Stress', 'c4']], { kind: 'line', unit: '' }) : empty('No check-ins in this range.'),
      el('p', { class: 'small muted' }, 'These are your own ratings, not a health assessment.')));
  } else {
    const ahead = Engine.projected(data, Engine.addDays(t, 1), Engine.addDays(t, 28));
    const trends = Engine.trends(data, t);
    body = el('div', { class: 'stack' }, rangeRow,
      !valid && el('p', { class: 'badge s-overdue' }, 'Choose a start date before the end date (up to 3 years).'),
      panel('Actual hours per week', chart(rows, SERIES, { limit: weekly })),
      panel('Trend lines', chart(rows.map((r) => ({ label: r.label, values: { total: r.values.total, live: r.values.live, production: r.values.production } })), [['total', 'Total', 'c1'], ['live', 'Livestream', 'c4'], ['production', 'Production', 'c2']], { kind: 'line', limit: weekly })),
      panel('Projected (scheduled streams, next 4 weeks – not actual work)', chart(Array.from({ length: 4 }, (_, i) => ({ label: short(ahead[i * 7].date), values: { live: ahead.slice(i * 7, i * 7 + 7).reduce((a, d) => a + d.hours, 0) } })), [['live', 'Scheduled stream + prep', 'c5']], { limit: weekly })),
      data.settings.trends.enabled && panel('Trends', trends.length ? trends.map((x) => el('p', {}, x)) : el('p', { class: 'muted' }, 'No sustained changes detected, or not enough history yet.')),
      warningPanel());
  }
  return [head, el('div', { class: 'stack' }, body)];
}
