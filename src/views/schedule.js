'use strict';
/* The four calendars. All of them read Engine.agenda, so they always agree. */
const EVENT_KINDS = [['production', 'Production session'], ['administration', 'Administration'], ['special', 'Special event'], ['custom', 'Custom']];
const EVENT_STATUS = [['planned', 'Planned'], ['in progress', 'In progress'], ['completed', 'Completed'], ['rescheduled', 'Rescheduled'], ['canceled', 'Canceled']];
const OBLIGATION_TYPES = [['family', 'Family'], ['appointment', 'Appointments'], ['medical', 'Medical'], ['education', 'Education'], ['employment', 'Other employment'], ['travel', 'Travel'], ['errands', 'Errands'], ['vacation', 'Vacation'], ['personal', 'Personal events'], ['custom', 'Custom'], ['recovery', 'Recovery time'], ['unavailable', 'Unavailable period'], ['available', 'Optional work period']];
const PRIVACY = [['private', 'Private details (shared calendars say "Personal commitment")'], ['public', 'Public label (title shown everywhere)'], ['busy', 'Busy only (shared calendars say "Unavailable")']];
const AVAILABILITY = [['hard', 'Hard: never plan work here'], ['soft', 'Soft: warn me first'], ['info', 'Information only']];
const DASH_FILTERS = [['all', 'All'], ['streaming', 'Streaming'], ['production', 'Production'], ['publishing', 'Publishing'], ['recovery', 'Recovery'], ['personal', 'Personal'], ['administration', 'Administration']];
const view = { dash: 'all', stream: 'all', project: '', stage: '', production: 'all', category: '' };

const categoryName = (c) => (c.type === 'custom' && c.category ? c.category : (OBLIGATION_TYPES.find((x) => x[0] === c.type) || ['', c.type])[1]);
const chips = (key, list) => el('div', { class: 'row' }, list.map(([id, label]) => btn(label, () => { view[key] = id; render(); }, `sm ${view[key] === id ? 'on' : ''}`)));
const eventStatus = (e) => (e.cancelled ? 'none' : e.status === 'completed' ? 'ontrack' : e.conflict ? 'overdue' : ['personal', 'recovery'].includes(e.group) || e.type === 'holiday' ? 'soon' : 'published');
const eventText = (e, title = e.title) => `${e.start ? `${e.start} ` : ''}${e.type === 'publication' ? '▶ ' : e.type === 'milestone' ? '◆ ' : ''}${title}${e.cancelled ? ' (canceled)' : ''}${e.conflict ? ' ⚠' : ''}`;
const toCalendar = (e, title) => ({ date: e.date, label: eventText(e, title), status: eventStatus(e), onclick: () => eventDetail(e) });
// A time block shown on a calendar that does not own it.
const busy = (e) => ({ date: e.date, label: `▒ ${e.start ? `${e.start}–${e.end} ` : ''}${e.source === 'stream' ? `Stream: ${e.title}` : e.title}`, status: 'none', onclick: () => modal('Busy time', el('p', {}, `${niceDate(e.date)} ${e.start ? `${e.start}–${e.end}` : 'all day'}: ${e.title}`), 'Done', () => true) });

// Ask before planning on top of a block or a recovery day. Nothing is ever moved automatically.
function confirmBlocks(item, proceed) {
  const found = [];
  for (const o of Engine.occurrences([{ ...item, exceptions: item.exceptions || {} }], item.date, Engine.addDays(item.date, 60))) {
    if (o.cancelled) continue;
    const mine = Engine.sliceOn({ ...o, item: { ...item, allDay: item.allDay } }, o.date);
    const hit = mine && Engine.blockedIntervals(data, o.date).find((b) => b.item.id !== item.id && b.from < mine[1] && b.to > mine[0]);
    const rest = Engine.protection(data, o.date);
    if (hit) found.push(`${niceDate(o.date)}: ${hit.level === 'hard' ? 'HARD' : 'soft'} block (${Engine.sharedTitle(hit.item)})`);
    else if (rest.level) found.push(`${niceDate(o.date)}: ${rest.level} recovery (${rest.reasons.join(', ')})`);
    if (found.length >= 4) break;
  }
  if (!found.length) { proceed(); return; }
  // Opened after the current form closes.
  setTimeout(() => modal('This overlaps protected time', el('div', { class: 'stack' }, found.map((t) => el('p', {}, t)), el('p', { class: 'muted small' }, 'Save it anyway, or cancel and pick another time.')), 'Save anyway', () => { proceed(); }), 0);
}

const scopeField = (item, key) => (item && key && item.repeat !== 'none'
  ? [{ key: 'scope', label: 'Apply to', type: 'select', options: [['one', 'Only this date'], ['future', 'This date and later'], ['all', 'The whole series']], value: 'one' }] : []);
function saveSeries(list, item, key, scope, values) {
  const saved = Engine.editSeries(list, item, key, values, scope || 'all', uid);
  if (saved !== item && list === data.streams) Engine.relink(data.streamLogs, item.id, key, saved, scope);
  return saved;
}
function removeSeries(listName, item, key, scope) {
  // Deleting a series also removes the single dates that were edited out of it.
  if (!Engine.cancelSeries(item, key, scope || 'all')) data[listName] = data[listName].filter((x) => x !== item && !(x.fromSeries === item.id && x.repeat === 'none'));
  commit();
}
function cancelDialog(listName, item, key) {
  if (item.repeat === 'none') { confirmDelete(`Delete "${listName === 'commitments' && ui.view !== 'personal' ? Engine.sharedTitle(item) : item.title}"?`, () => removeSeries(listName, item, key, 'all')); return; }
  formModal('Cancel which dates?', scopeField(item, key), (v) => { removeSeries(listName, item, key, v.scope); return true; }, 'Cancel these dates');
}

function editEvent(item, preset = {}, key = '') {
  const x = item || { type: 'production', status: 'planned', availability: 'info', date: today(), start: '10:00', end: '12:00', repeat: 'none', ...preset };
  const videos = [['', 'None'], ...data.videos.map((v) => [v.id, v.title])];
  formModal(item ? 'Edit scheduled session' : 'New scheduled session', [
    { key: 'type', label: 'Type', type: 'select', options: EVENT_KINDS, value: x.type },
    ...scheduleFields(x), ...scopeField(item, key),
    { key: 'allDay', label: 'All day', type: 'checkbox', value: x.allDay },
    { key: 'status', label: 'Status', type: 'select', options: EVENT_STATUS, value: x.status },
    { key: 'projectId', label: 'Project (optional)', type: 'select', options: videos, value: x.projectId },
    { key: 'stage', label: 'Stage (optional)', type: 'select', options: [['', 'Not set'], ...TIME_STAGES], value: x.stage },
    { key: 'task', label: 'Checklist task (optional)', type: 'select', options: [['', 'None'], ...data.videos.flatMap((v) => v.stages.flatMap((st) => st.tasks.map((t) => [`${v.id}|${t.id}`, `${v.title}: ${t.title}`])))], value: x.taskId ? `${x.projectId}|${x.taskId}` : '' },
    { key: 'estimatedMinutes', label: 'Estimated minutes (optional)', type: 'number', value: x.estimatedMinutes || 0 },
    { key: 'availability', label: 'Effect on availability', type: 'select', options: AVAILABILITY, value: x.availability || 'info' },
    { key: 'description', label: 'Notes', type: 'textarea', value: x.description }
  ], (v) => {
    const { scope, task, ...values } = v;
    const [taskProject, taskId] = (task || '').split('|');
    Object.assign(values, { taskId: taskId || '', projectId: taskProject || values.projectId });
    Object.assign(values, { timeZone: item?.timeZone || Engine.localZone(), updatedAt: new Date().toISOString() });
    confirmBlocks({ ...x, ...values, id: item?.id, date: scope && scope !== 'all' && values.date === x.date ? key : values.date, exceptions: {} }, () => {
      if (item) saveSeries(data.events, item, key, scope, values);
      else data.events.push({ ...values, id: uid(), exceptions: {}, createdAt: new Date().toISOString() });
      commit();
    });
    return true;
  });
}

function editCommitment(item, key = '', preset = {}) {
  const p = data.settings.personal;
  const x = item || { type: 'personal', exceptions: {}, start: '09:00', end: '12:00', availability: p.defaultAvailability, privacy: p.defaultPrivacy, ...preset };
  formModal(item ? 'Edit obligation' : 'New obligation', [
    ...scheduleFields(x), ...scopeField(item, key),
    { key: 'type', label: 'Category', type: 'select', options: OBLIGATION_TYPES, value: x.type },
    { key: 'category', label: `Custom category name (for "Custom")${p.categories.length ? `: ${p.categories.join(', ')}` : ''}`, value: x.category },
    { key: 'allDay', label: 'All day', type: 'checkbox', value: x.allDay },
    { key: 'endDate', label: 'Last day (multi-day, one-time only)', type: 'date', value: x.endDate },
    { key: 'availability', label: 'Effect on availability', type: 'select', options: AVAILABILITY, value: x.availability || 'hard' },
    { key: 'privacy', label: 'Privacy', type: 'select', options: PRIVACY, value: x.privacy || 'private' },
    { key: 'protect', label: 'Protected recovery day', type: 'select', options: [['', 'No'], ['soft', 'Soft: warn me'], ['hard', 'Hard boundary']], value: x.protect },
    { key: 'reminderMinutes', label: 'Remind me this many minutes before (0 = no)', type: 'number', value: x.reminderMinutes || 0 },
    { key: 'activated', label: 'Optional work period: count it as available', type: 'checkbox', value: x.activated },
    { key: 'description', label: 'Private details', type: 'textarea', value: x.description }
  ], (v) => {
    const { scope, ...values } = v;
    if (values.endDate && values.endDate < values.date) { toast('The last day cannot be before the first.', 'error'); return false; }
    Object.assign(values, { timeZone: item?.timeZone || Engine.localZone(), updatedAt: new Date().toISOString() });
    if (values.type === 'custom' && values.category && !p.categories.includes(values.category)) p.categories.push(values.category);
    if (item) saveSeries(data.commitments, item, key, scope, values);
    else data.commitments.push({ ...values, id: uid(), exceptions: {}, createdAt: new Date().toISOString() });
    commit();
    return true;
  });
}

function addAnything(date) {
  const open = (fn) => () => { closeModal(); fn(); };
  modal(`Add on ${niceDate(date)}`, el('div', { class: 'row' },
    btn('Stream', open(() => editStream(null, date))), btn('Production session', open(() => editEvent(null, { date }))),
    btn('Personal obligation', open(() => editCommitment(null, '', { date }))), btn('Recovery time', open(() => editCommitment(null, '', { date, type: 'recovery', allDay: true, protect: 'soft', title: 'Recovery' }))),
    btn('Administration or other', open(() => editEvent(null, { date, type: 'administration' })))), 'Done', () => true);
}

function loggedList(entries) {
  return entries.length ? entries.map((e) => el('p', { class: 'small' }, `${niceDate(e.date)} · ${ACTIVITY[e.activity] || stageName(e.stage)} · ${minutesText(e.minutes)}`)) : el('p', { class: 'muted small' }, 'No time logged.');
}
function eventDetail(e, showWork = true) {
  const act = (fn) => () => { closeModal(); fn(); };
  const when = `${niceDate(e.date)}${e.start && !e.allDay ? ` · ${e.start}–${e.end}` : ' · all day'}`;
  if (e.source === 'stream') {
    modal('Stream', el('div', { class: 'stack' }, e.conflict && el('p', { class: 'badge s-overdue' }, e.conflict), occurrenceRow({ item: e.item, date: e.date, key: e.key, start: e.start, end: e.end, cancelled: e.cancelled })), 'Done', () => true);
    return;
  }
  if (e.source === 'publish' || e.source === 'milestone') { openVideo((e.video || e.item).id); return; }
  if (e.source === 'holiday') { modal('Holiday', el('p', {}, `${when}: ${e.title}`), 'Done', () => true); return; }
  if (e.source === 'personal') {
    const c = e.item;
    // Shared calendars never reveal private details.
    const own = ui.view === 'personal' || c.privacy === 'public';
    modal(own ? c.title : e.title, el('div', { class: 'stack' }, el('p', {}, when), own && el('p', { class: 'muted' }, `${categoryName(c)} · ${e.availability} availability${c.description ? ` · ${c.description}` : ''}`),
      el('div', { class: 'row' }, ui.view === 'personal'
        ? [btn('Edit', act(() => editCommitment(c, e.key))), btn('Cancel / delete', act(() => cancelDialog('commitments', c, e.key)), 'danger')]
        : btn('Open in Personal Obligations', act(() => { ui.view = 'personal'; ui.openId = null; render(); })))), 'Done', () => true);
    return;
  }
  const x = e.item;
  const lineage = new Set([x.id, x.fromSeries].filter(Boolean));
  const logged = Engine.sessionEntries(data).filter((s) => lineage.has(data.sessions.find((r) => r.id === s.sessionId)?.eventId) && (x.repeat === 'none' && !x.fromSeries ? true : s.date === e.date));
  const setStatus = (status) => act(() => {
    if (x.repeat === 'none') x.status = status; else saveSeries(data.events, x, e.key, 'one', { status, date: x.date });
    commit();
  });
  modal(x.title, el('div', { class: 'stack' },
    el('p', {}, `${when} · ${(EVENT_KINDS.find((k) => k[0] === x.type) || [])[1]} · ${e.status}`),
    e.conflict && el('p', { class: 'badge s-overdue' }, e.conflict),
    x.description && el('p', { class: 'muted' }, x.description),
    x.projectId && el('p', {}, `Project: ${videoTitle(x.projectId)}`),
    el('div', { class: 'row' },
      showWork && tracking() && !e.cancelled && btn('Start Work', act(() => startWork({ activity: 'content', projectId: x.projectId, stage: x.stage, taskId: x.taskId, eventId: x.id })), 'primary'),
      x.projectId && btn('Open project / task', act(() => openVideo(x.projectId))),
      btn('Edit / reschedule', act(() => editEvent(x, {}, e.key))),
      !e.cancelled && e.status !== 'completed' && btn('Mark completed', setStatus('completed')),
      !e.cancelled && btn('Cancel session', setStatus('canceled')),
      btn('Delete', act(() => cancelDialog('events', x, e.key)), 'danger')),
    showWork && el('div', {}, el('h3', {}, 'Logged work'), loggedList(logged))), 'Done', () => true);
}

// ---------- 1. dashboard ----------
// The dashboard mixes everything, so it colors by kind of entry instead of by status.
const DASH_KINDS = [['stream', 'Streams'], ['video', 'Video production'], ['personal', 'Personal commitments'], ['none', 'Other']];
const dashKind = (e) => (e.cancelled || e.source === 'holiday' ? 'none'
  : e.source === 'stream' ? 'stream'
  : e.source === 'personal' ? 'personal'
  : e.source === 'event' && e.type !== 'production' ? 'none' : 'video');
const toDashboard = (e) => ({
  ...toCalendar(e, `${e.status === 'completed' ? '✔ ' : ''}${e.title}`),
  status: `${dashKind(e)}${e.conflict ? ' alert' : ''}`
});
const legend = () => el('div', { class: 'row small muted' }, DASH_KINDS.map(([id, label]) => el('span', {}, el('span', { class: `key swatch s-${id}` }), ` ${label}`)));
function dashboardCalendar() {
  const filter = view.dash;
  const cal = data.settings.calendars;
  const events = (a, b) => [
    ...Engine.agenda(data, a, b).filter((e) => filter === 'all' || e.group === filter).map(toDashboard),
    ...(cal.actual ? Engine.workEntries(data).filter((w) => w.date >= a && w.date <= b).map((w) => ({ date: w.date, label: `✔ ${minutesText(w.minutes)} ${w.activity === 'streaming' ? 'streaming' : stageName(w.stage)}`, status: w.activity === 'streaming' ? 'stream' : 'video', onclick: () => { ui.view = 'history'; ui.workTab = 'sessions'; render(); } })) : [])
  ];
  return el('div', { class: 'stack' },
    el('div', { class: 'spread' }, chips('dash', DASH_FILTERS), tick('Show actual work', cal, 'actual')),
    legend(),
    calendar(events, addAnything));
}

// ---------- 2. stream planner (no clock-in state or work logs here) ----------
function streamCalendar() {
  const f = view.stream;
  const events = (a, b) => {
    const all = Engine.agenda(data, a, b);
    return [
      ...all.filter((e) => e.source === 'stream' && (f === 'all' || (f === 'conflicts' ? e.conflict : e.status === f))).map((e) => toCalendar(e)),
      ...all.filter((e) => !e.cancelled && (e.source === 'holiday' || (e.source === 'personal' && e.availability !== 'info'))).map(busy)
    ];
  };
  return el('div', { class: 'stack' }, chips('stream', [['all', 'All'], ['scheduled', 'Scheduled'], ['completed', 'Completed'], ['canceled', 'Canceled'], ['conflicts', 'Conflicts']]), calendar(events, (date) => editStream(null, date)));
}

// ---------- 3. production ----------
function productionCalendar() {
  const events = (a, b) => Engine.agenda(data, a, b).flatMap((e) => {
    if (e.source === 'stream') return data.settings.calendars.productionBusy && !e.cancelled ? [busy(e)] : [];
    if (e.source === 'holiday' || e.source === 'personal') return !e.cancelled && e.availability !== 'info' ? [busy(e)] : [];
    const projectId = e.source === 'event' ? e.item.projectId : (e.video || e.item).id;
    const stage = e.source === 'event' ? e.item.stage : '';
    if (view.project && projectId !== view.project) return [];
    if (view.stage && stage !== view.stage) return [];
    if (view.production === 'planned' && (e.status === 'completed' || e.cancelled)) return [];
    if (view.production === 'completed' && e.status !== 'completed') return [];
    return [toCalendar(e)];
  });
  return el('div', { class: 'stack' },
    el('div', { class: 'row' },
      select(view.project, [['', 'All projects'], ...data.videos.map((v) => [v.id, v.title])], { 'aria-label': 'Project', onchange: (x) => { view.project = x.target.value; render(); } }),
      select(view.stage, [['', 'All stages'], ...TIME_STAGES], { 'aria-label': 'Stage', onchange: (x) => { view.stage = x.target.value; render(); } }),
      chips('production', [['all', 'All'], ['planned', 'Planned'], ['completed', 'Completed']]),
      btn('+ Production session', () => editEvent(null), 'sm primary')),
    calendar(events, (date) => editEvent(null, { date })));
}

// ---------- 4. personal obligations ----------
function personalView() {
  const t = today();
  const types = view.category;
  const mine = (a, b) => Engine.agenda(data, a, b).filter((e) => (e.source === 'personal' && (!types || e.item.type === types)) || (e.source === 'holiday' && !types));
  const upcoming = mine(t, Engine.addDays(t, 60)).filter((e) => !e.cancelled).slice(0, 25);
  return [pageHeader('Personal Obligations', btn('+ Obligation', () => editCommitment(null), 'primary')),
    el('div', { class: 'stack' },
      el('div', { class: 'row' }, el('span', { class: 'muted small' }, 'Kept on this PC. These reduce your available time and are not counted as creator work.'),
        select(view.category, [['', 'All categories'], ...OBLIGATION_TYPES], { 'aria-label': 'Category', onchange: (x) => { view.category = x.target.value; render(); } })),
      calendar((a, b) => mine(a, b).map((e) => toCalendar(e, e.privateTitle || e.title)), (date) => editCommitment(null, '', { date })),
      panel('Upcoming (next 60 days)', upcoming.length ? upcoming.map((e) => el('div', { class: 'card click', tabindex: 0, onclick: () => eventDetail(e), onkeydown: (k) => { if (k.key === 'Enter') eventDetail(e); } },
        el('div', { class: 'spread' }, el('b', {}, e.privateTitle || e.title), el('span', { class: 'small muted' }, `${niceDate(e.date)} · ${e.allDay ? 'all day' : `${e.start}–${e.end}`}`)),
        e.source === 'personal' && el('span', { class: 'small muted' }, `${categoryName(e.item)} · ${e.availability} availability`))) : empty('Nothing coming up.')),
      commitmentList())];
}
