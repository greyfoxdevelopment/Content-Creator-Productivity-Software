'use strict';
/* Clock in and out, breaks, the focus countdown, interrupted sessions and work history.
   The main process owns the session records; this file only asks it to change them. */
const ACTIVITY = { streaming: 'Streaming', content: 'Content Creation' };
const STATE_LABEL = { off: 'NOT WORKING', working: 'WORKING', break: 'ON BREAK' };
const clockText = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const activeSession = () => Sessions.active(data);
const tracking = () => data.settings.workTracking.enabled;
const activeMs = (s) => Engine.sessionSpans(data, s, Date.now()).activeMinutes * 60000;
const findTask = (projectId, taskId) => videoById(projectId)?.stages.flatMap((s) => s.tasks).find((t) => t.id === taskId);
const sessionLabel = (s) => [ACTIVITY[s.activity], s.projectId && videoTitle(s.projectId), s.stage && stageName(s.stage), s.taskId && findTask(s.projectId, s.taskId)?.title].filter(Boolean).join(' · ');
const timeOf = (isoText) => new Date(isoText).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const localInput = (isoText) => { const d = isoText ? new Date(isoText) : new Date(); return `${iso(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const closeModal = () => $('#modal-root').replaceChildren();

function applySessions(sessions) {
  data.sessions = sessions;
  if (focusTimer && focusTimer.sessionId && activeSession()?.id !== focusTimer.sessionId) focusTimer = null;
}
async function doWork(action, payload) {
  const res = await window.planner.work(action, payload);
  if (!res.ok) { toast(res.error, 'error'); return false; }
  applySessions(res.sessions);
  render();
  return true;
}

// Clock in, or switch if already working. Warns on recovery days but leaves the choice to the user.
function startWork(fields) {
  const go = () => doWork(activeSession() ? 'switch' : 'clockIn', fields);
  const p = Engine.protection(data, today());
  if (!activeSession() && p.level) setTimeout(() => modal('Recovery time', el('p', {}, `Today is ${p.level} recovery time (${p.reasons.join(', ')}). Start working anyway?`), 'Start anyway', () => { go(); }), 0);
  else go();
}
function workForm(activity, preset = {}) {
  const videos = data.videos.filter((v) => !v.publishedAt);
  const tasks = videos.flatMap((v) => v.stages.flatMap((s) => s.tasks.filter((t) => !t.done).map((t) => [`${v.id}|${t.id}`, `${v.title}: ${t.title}`])));
  const planned = Engine.agenda(data, today(), today()).filter((e) => !e.cancelled && ['stream', 'event'].includes(e.source) && (activity === 'streaming') === (e.source === 'stream'));
  const spec = activity === 'streaming'
    ? [{ key: 'eventId', label: 'Scheduled stream (optional)', type: 'select', options: [['', 'None'], ...planned.map((e) => [e.item.id, `${e.start} ${e.title}`])], value: preset.eventId }]
    : [{ key: 'projectId', label: 'Project (optional)', type: 'select', options: [['', 'General'], ...videos.map((v) => [v.id, v.title])], value: preset.projectId },
      { key: 'stage', label: 'Stage (optional)', type: 'select', options: [['', 'Not set'], ...TIME_STAGES], value: preset.stage },
      { key: 'task', label: 'Checklist task (optional)', type: 'select', options: [['', 'None'], ...tasks], value: preset.taskId ? `${preset.projectId}|${preset.taskId}` : '' },
      { key: 'eventId', label: 'Scheduled session (optional)', type: 'select', options: [['', 'None'], ...planned.map((e) => [e.item.id, `${e.start} ${e.title}`])], value: preset.eventId }];
  formModal(`${activeSession() ? 'Switch to' : 'Clock in:'} ${ACTIVITY[activity]}`, spec, (v) => {
    const [projectId, taskId] = (v.task || '').split('|');
    delete v.task;
    startWork({ activity, ...v, ...(taskId ? { projectId, taskId } : {}) });
    return true;
  }, 'Start');
}
function clockInModal() {
  const w = data.settings.workTracking;
  if (!activeSession() && !w.requireSelection && w.defaultActivity) { startWork({ activity: w.defaultActivity }); return; }
  const choose = (a) => btn(a.toUpperCase() === 'STREAMING' ? 'STREAMING' : 'CONTENT CREATION', () => workForm(a), 'primary big');
  modal('What are you working on?', el('div', { class: 'row' }, choose('streaming'), choose('content')), 'Not now', () => true);
}

// ---------- focus countdown (display only; time is recorded by the work session) ----------
let focusTimer = null;
const focusLeft = () => (focusTimer.endsAt ? focusTimer.endsAt - Date.now() : focusTimer.left);
function beginFocus(minutes, fields) {
  const run = () => { focusTimer = { minutes, left: minutes * 60000, endsAt: Date.now() + minutes * 60000, sessionId: activeSession()?.id || '' }; render(); };
  if (activeSession() || !tracking()) { run(); return; }
  modal('Clock in too?', el('div', { class: 'stack' },
    el('p', {}, 'You are not clocked in. Clock in to log this time, or just run the timer.'),
    el('div', {}, btn('Just run the timer, do not log', () => { closeModal(); run(); }))),
  'Clock in and start', () => { window.planner.work('clockIn', fields).then((res) => { if (!res.ok) { toast(res.error, 'error'); return; } applySessions(res.sessions); run(); }); });
}
function toggleFocus() {
  if (focusTimer.endsAt) { focusTimer.left = focusLeft(); focusTimer.endsAt = 0; }
  else focusTimer.endsAt = Date.now() + focusTimer.left;
  render();
}
const focusControls = () => el('div', { class: 'row' },
  el('b', { class: 'clock focus-clock' }, clockText(focusLeft())),
  el('span', { class: 'muted' }, `of ${focusTimer.minutes} min${focusTimer.sessionId ? '' : ' · not logged'}`),
  btn(focusTimer.endsAt ? 'Pause timer' : 'Resume timer', toggleFocus, 'sm'),
  btn('Stop timer', () => { focusTimer = null; render(); }, 'sm'));

// ---------- the bar at the top of every screen except the Stream Planner ----------
function workButtons(s) {
  const state = Sessions.status(data);
  if (!s) return [btn('Clock In', clockInModal, 'sm primary')];
  if (s.interrupted) return [btn('Resolve interrupted session', recoveryModal, 'sm primary')];
  return [
    state === 'break' ? btn('Resume', () => doWork('resume'), 'sm primary')
      : data.settings.workTracking.breaks && btn('Start Break', () => { if (focusTimer && focusTimer.endsAt) toggleFocus(); doWork('break'); }, 'sm'),
    btn('Switch', clockInModal, 'sm'),
    btn('Clock Out', () => doWork('clockOut'), 'sm')];
}
function renderWorkBar() {
  const bar = $('#timer-bar');
  if (ui.view === 'streams' || (!tracking() && !activeSession() && !focusTimer)) { bar.replaceChildren(); return; }
  const s = activeSession();
  const state = Sessions.status(data);
  bar.replaceChildren(el('div', { class: 'row' },
    el('span', { class: `badge ${{ off: 's-none', working: 's-ontrack', break: 's-soon' }[state]}` }, STATE_LABEL[state]),
    s && el('b', { class: 'clock work-clock' }, clockText(activeMs(s))),
    s && el('span', { class: 'muted' }, sessionLabel(s)),
    workButtons(s),
    focusTimer && focusControls()));
}
setInterval(() => {
  if (!data) return;
  const s = activeSession();
  if (s) for (const n of document.querySelectorAll('.work-clock')) n.textContent = clockText(activeMs(s));
  if (!focusTimer) return;
  for (const n of document.querySelectorAll('.focus-clock')) n.textContent = clockText(focusLeft());
  if (focusTimer.endsAt && focusLeft() <= 0) {
    toast(`${focusTimer.minutes} minutes done. A short break is a good idea.`);
    focusTimer = null;
    render();
  }
}, 1000);

// ---------- interrupted sessions and reminders ----------
function recoveryModal() {
  const s = activeSession();
  if (!s || !s.interrupted) return;
  formModal('Your last session was interrupted', [
    { key: 'choice', label: `Clocked in ${new Date(s.clockIn).toLocaleString()}; app last running ${new Date(s.lastSeen).toLocaleString()}. What happened?`, type: 'select',
      options: [['stopped', 'I stopped when the app closed'], ['continued', 'I kept working the whole time'], ['corrected', 'I stopped at the time below']], value: 'stopped' },
    { key: 'endAt', label: 'Correct end time (only for the last option)', type: 'datetime-local', value: localInput(s.lastSeen) }
  ], (v) => { doWork('recover', { choice: v.choice, endAt: new Date(v.endAt).getTime() }); return true; });
}
function reminderModal(text) {
  const s = activeSession();
  if (!s || s.interrupted) { toast(text); return; }
  const act = (fn) => () => { closeModal(); fn(); };
  modal('Reminder', el('div', { class: 'stack' }, el('p', {}, text), el('div', { class: 'row' },
    btn('Clock Out', act(() => doWork('clockOut'))), data.settings.workTracking.breaks && !Sessions.onBreak(s) && btn('Start Break', act(() => doWork('break'))),
    btn(`Remind me in ${data.settings.reminders.snooze} min`, act(() => window.planner.snooze())))), 'Continue working', () => true);
}

// ---------- history ----------
function editSession(s) {
  const t = s ? Engine.sessionSpans(data, s, Date.now()) : null;
  const x = s || { activity: 'content', clockIn: new Date(Date.now() - 3600000).toISOString(), clockOut: new Date().toISOString() };
  const tasks = data.videos.flatMap((v) => v.stages.flatMap((st) => st.tasks.map((k) => [`${v.id}|${k.id}`, `${v.title}: ${k.title}`])));
  formModal(s ? 'Edit work session' : 'Add a work session', [
    { key: 'activity', label: 'Activity', type: 'select', options: Object.entries(ACTIVITY), value: x.activity },
    { key: 'clockIn', label: 'Clock in', type: 'datetime-local', value: localInput(x.clockIn), required: true },
    { key: 'clockOut', label: 'Clock out', type: 'datetime-local', value: localInput(x.clockOut), required: true },
    { key: 'breakMinutes', label: 'Break minutes', type: 'number', value: t ? Math.round(t.breakMinutes) : 0 },
    { key: 'projectId', label: 'Project', type: 'select', options: [['', 'General'], ...data.videos.map((v) => [v.id, v.title])], value: x.projectId },
    { key: 'stage', label: 'Stage', type: 'select', options: [['', 'Not set'], ...TIME_STAGES], value: x.stage },
    { key: 'task', label: 'Checklist task', type: 'select', options: [['', 'None'], ...tasks], value: x.taskId ? `${x.projectId}|${x.taskId}` : '' },
    { key: 'notes', label: 'Notes', value: x.notes }
  ], (v) => {
    const [projectId, taskId] = (v.task || '').split('|');
    const entry = { ...v, id: s?.id, taskId: taskId || '', projectId: projectId || v.projectId };
    // An unchanged minute keeps the original seconds.
    for (const k of ['clockIn', 'clockOut']) entry[k] = s && v[k] === localInput(s[k]) ? s[k] : new Date(v[k]).toISOString();
    window.planner.work('save', entry).then((res) => { if (!res.ok) { toast(res.error, 'error'); return; } applySessions(res.sessions); closeModal(); render(); });
    return false; // stays open until the change is accepted
  });
}
const minutesText = (m) => (m < 60 ? `${Math.round(m)} min` : hours(m / 60));
function sessionsPanel(from, to) {
  const list = [...data.sessions].filter((s) => { const d = iso(new Date(s.clockIn)); return d >= from && d <= to; }).sort((a, b) => b.clockIn.localeCompare(a.clockIn));
  return panel(`Work sessions (${list.length})`,
    el('div', { class: 'row' }, btn('+ Manual session', () => editSession(null), 'sm primary'), btn('Export CSV', async () => { const r = await window.planner.exportSessions(); if (r.ok) toast(`Saved to ${r.path}`); else if (!r.canceled) toast(r.error, 'error'); }, 'sm')),
    list.length ? list.slice(0, 300).map((s) => {
      const t = Engine.sessionSpans(data, s, Date.now());
      return el('div', { class: 'spread' },
        el('span', {}, `${niceDate(iso(new Date(s.clockIn)))} ${timeOf(s.clockIn)}–${s.clockOut ? timeOf(s.clockOut) : s.interrupted ? 'interrupted' : 'now'} · ${sessionLabel(s)} · ${minutesText(t.activeMinutes)} active, ${minutesText(t.breakMinutes)} break${s.notes ? ` · ${s.notes}` : ''}`),
        s.clockOut && el('div', { class: 'row' }, btn('Edit', () => editSession(s), 'sm'), removeBtn('Delete session', () => confirmDelete('Delete this work session?', () => { doWork('remove', { id: s.id }); }))));
    }) : empty('No sessions in this range.'));
}
function totalsPanel(from, to) {
  const t = today();
  const all = Engine.workEntries(data);
  const sumFor = (list) => list.reduce((a, e) => a + e.minutes, 0);
  const between = (a, b) => all.filter((e) => e.date >= a && e.date <= b);
  const group = (list, key, label) => {
    const map = new Map();
    for (const e of list) if (key(e)) map.set(key(e), (map.get(key(e)) || 0) + e.minutes);
    const rows = [...map].filter(([, m]) => m >= 1).sort((a, b) => b[1] - a[1]).map(([k, m]) => el('div', { class: 'spread' }, el('span', {}, label(k)), el('span', {}, minutesText(m))));
    return rows.length ? rows : el('p', { class: 'muted small' }, 'Nothing tracked.');
  };
  const range = between(from, to);
  const broadcast = data.streamLogs.filter((l) => l.date >= from && l.date <= to).reduce((a, l) => a + l.liveMinutes, 0);
  return el('div', { class: 'stack' },
    el('div', { class: 'stats' }, [['Tracked today', sumFor(between(t, t))], ['This week', sumFor(between(Engine.weekStart(t, data.settings.weekStartsMonday), t))], ['This month', sumFor(between(`${t.slice(0, 8)}01`, t))], ['Confirmed broadcast (range)', broadcast]].map(([l, m]) => el('div', { class: 'panel stat' }, el('b', {}, minutesText(m)), el('span', { class: 'muted small' }, l)))),
    panel('By project (selected range)', group(range, (e) => e.videoId || 'none', (k) => (k === 'none' ? 'General' : videoTitle(k)))),
    panel('By stage', group(range, (e) => e.stage, (k) => (k === 'streaming' ? 'Streaming' : k === 'general' ? 'No stage' : stageName(k)))),
    panel('By task', group(range, (e) => e.taskId, (k) => data.videos.flatMap((v) => v.stages.flatMap((s) => s.tasks)).find((x) => x.id === k)?.title || 'Removed task')));
}

// Time and estimate controls on a checklist task.
function taskTime(v, stage, t) {
  const logged = Engine.workEntries(data).filter((e) => e.taskId === t.id).reduce((a, e) => a + e.minutes, 0);
  return el('div', { class: 'row task-time small muted' },
    el('span', {}, logged >= 1 ? `Time logged: ${minutesText(logged)}` : 'No time logged'),
    el('label', { class: 'row' }, 'Estimate (min)', num(t, 'estimateMinutes', { class: 'mini', 'aria-label': `Estimate for ${t.title}` })),
    tracking() && !t.done && btn('Start Work', () => startWork({ activity: 'content', projectId: v.id, taskId: t.id, stage: stageToTime[stage.id] || '' }), 'sm'));
}
