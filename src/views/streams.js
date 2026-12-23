'use strict';
const REPEATS = [['none', 'One time'], ['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly'], ['custom', 'Every N days']];
const COMMIT_TYPES = [['family', 'Family'], ['appointment', 'Appointment'], ['education', 'Education'], ['employment', 'Other employment'], ['personal', 'Personal obligation'], ['vacation', 'Vacation'], ['recovery', 'Recovery time'], ['unavailable', 'Unavailable period'], ['available', 'Optional work period']];

const scheduleFields = (x) => [
  { key: 'title', label: 'Title', value: x.title, required: true },
  { key: 'date', label: 'Date (or first date)', type: 'date', value: x.date || today(), required: true },
  { key: 'start', label: 'Start time', type: 'time', value: x.start || '18:00', required: true },
  { key: 'end', label: 'End time', type: 'time', value: x.end || '20:00', required: true },
  { key: 'repeat', label: 'Repeats', type: 'select', options: REPEATS, value: x.repeat || 'none' },
  { key: 'interval', label: 'Interval in days (for "Every N days")', type: 'number', value: x.interval || 1 },
  { key: 'until', label: 'Repeat until (optional)', type: 'date', value: x.until || '' }
];
function editStream(stream) {
  const x = stream || { exceptions: {} };
  formModal(stream ? 'Edit stream series' : 'New stream', [...scheduleFields(x), { key: 'prepMinutes', label: 'Preparation minutes', type: 'number', value: x.prepMinutes || 0 }], (v) => {
    if (stream) Object.assign(stream, v); else data.streams.push({ ...v, id: uid(), exceptions: {} });
    commit();
    const clash = Engine.occurrences([stream || data.streams[data.streams.length - 1]], today(), Engine.addDays(today(), 60)).find((o) => !o.cancelled && Engine.protection(data, o.date).level);
    if (clash) toast(`Heads up: ${niceDate(clash.date)} is recovery time.`, 'error');
  });
}
function reschedule(o) {
  formModal('Reschedule this one', [
    { key: 'date', label: 'New date', type: 'date', value: o.date, required: true },
    { key: 'start', label: 'Start', type: 'time', value: o.start }, { key: 'end', label: 'End', type: 'time', value: o.end }
  ], (v) => { o.item.exceptions[o.key] = v; commit(); });
}
function logStream(o, log) {
  const x = log || (o ? { title: o.item.title, date: o.date, liveMinutes: 0, breakMinutes: 0 } : { date: today() });
  formModal(log ? 'Edit broadcast record' : 'Record what actually happened', [
    { key: 'title', label: 'Stream', value: x.title, required: true },
    { key: 'date', label: 'Date', type: 'date', value: x.date, required: true },
    { key: 'liveMinutes', label: 'Minutes actually live (including live breaks)', type: 'number', value: x.liveMinutes, required: true },
    { key: 'breakMinutes', label: 'Of which on-air break minutes', type: 'number', value: x.breakMinutes },
    { key: 'notes', label: 'Notes', type: 'textarea', value: x.notes }
  ], (v) => {
    if (v.breakMinutes > v.liveMinutes) { toast('Break minutes cannot exceed live minutes.', 'error'); return false; }
    if (log) Object.assign(log, v);
    else {
      if (data.streamLogs.some((l) => l.date === v.date && l.title === v.title && l.liveMinutes === v.liveMinutes)) { toast('That broadcast is already recorded.', 'error'); return false; }
      data.streamLogs.push({ ...v, id: uid(), streamId: o ? o.item.id : '', key: o ? o.key : '' });
    }
    commit();
    return true;
  });
}
const loggedFor = (o) => data.streamLogs.find((l) => l.streamId === o.item.id && l.key === o.key);

function occurrenceRow(o) {
  const log = loggedFor(o);
  const prot = Engine.protection(data, o.date);
  const breaks = Engine.breakPlan(data, o.start, o.end);
  return el('div', { class: 'card' },
    el('div', { class: 'spread' }, el('b', {}, `${o.item.title}${o.cancelled ? ' (cancelled)' : ''}`), el('span', { class: 'small muted' }, `${niceDate(o.date)} · ${o.start}–${o.end} · ${hours(Engine.span(o.start, o.end))}`)),
    prot.level && !o.cancelled && el('span', { class: 'badge s-soon' }, `Recovery: ${prot.reasons.join(', ')}`),
    breaks.length > 0 && !o.cancelled && el('span', { class: 'small muted' }, `Suggested breaks: ${breaks.map((b) => `${b.type.toLowerCase()} at +${b.at} min`).join(', ')}`),
    el('div', { class: 'row' },
      log ? el('span', { class: 'badge s-ontrack' }, `Recorded ${log.liveMinutes} min live`) : !o.cancelled && btn('Record actual', () => logStream(o), 'sm primary'),
      !log && !o.cancelled && btn('Reschedule', () => reschedule(o), 'sm'),
      !log && btn(o.cancelled ? 'Restore' : 'Cancel', () => { if (o.cancelled) delete o.item.exceptions[o.key]; else o.item.exceptions[o.key] = { cancelled: true }; commit(); }, 'sm'),
      btn('Edit series', () => editStream(o.item), 'sm'),
      btn('Delete series', () => confirmDelete(`Delete "${o.item.title}" and all its future dates? Broadcast history is kept.`, () => { data.streams = data.streams.filter((s) => s !== o.item); commit(); }), 'sm danger')));
}
function streamsView() {
  const t = today();
  const s = data.settings.streaming;
  const from = Engine.weekStart(t, data.settings.weekStartsMonday);
  const week = Engine.streamSummary(data, from, Engine.addDays(from, 6));
  const c = Engine.contract(data, t);
  const head = pageHeader('Stream Planner', tabs('streamTab', [['calendar', 'Calendar'], ['upcoming', 'Upcoming'], ['history', 'History']]), btn('Record unplanned', () => logStream(null)), btn('+ Stream', () => editStream(null), 'primary'));
  const summary = el('div', { class: 'stats' },
    [['Planned this week', hours(week.planned)], ['Actually live this week', hours(week.live)], ['On-air breaks', hours(week.breaks)],
      s.goalHours ? ['Weekly goal', `${week.counted} / ${s.goalHours}h`] : ['Counted live', hours(week.counted)]].map(([l, v]) => el('div', { class: 'panel stat' }, el('b', {}, v), el('span', { class: 'muted small' }, l))));
  const contractBox = c && panel('Contract requirement',
    el('p', {}, `${c.done} of ${c.required} hours broadcast between ${niceDate(c.from)} and ${niceDate(c.to)}. ${c.met ? 'Met.' : `${c.remaining}h remaining; ${c.scheduledAhead}h still scheduled.`}`),
    !c.met && c.scheduledAhead < c.remaining && el('p', { class: 'badge s-overdue' }, 'The remaining schedule does not cover the requirement.'),
    c.conflicts.length > 0 && el('p', { class: 'badge s-soon' }, `Conflicts with recovery or holiday time: ${c.conflicts.join(', ')}`),
    el('p', { class: 'small muted' }, `Only recorded broadcast time counts. Live breaks ${s.breaksCount ? 'count' : 'do not count'} (Settings > Streaming).`));
  let body;
  if (ui.streamTab === 'history') {
    const logs = [...data.streamLogs].sort((a, b) => b.date.localeCompare(a.date));
    body = panel('Broadcast history', logs.length ? logs.slice(0, 200).map((l) => el('div', { class: 'spread' },
      el('span', {}, `${niceDate(l.date)} · ${l.title} · ${l.liveMinutes} min live, ${l.breakMinutes} min breaks${l.notes ? ` · ${l.notes}` : ''}`),
      el('div', { class: 'row' }, btn('Edit', () => logStream(null, l), 'sm'), removeBtn('Delete record', () => confirmDelete('Delete this broadcast record?', () => { data.streamLogs = data.streamLogs.filter((x) => x !== l); commit(); }))))) : empty('No broadcasts recorded yet.'));
  } else if (ui.streamTab === 'upcoming') {
    const list = Engine.occurrences(data.streams, Engine.addDays(t, -7), Engine.addDays(t, 28));
    body = el('div', { class: 'stack' }, list.length ? list.map(occurrenceRow) : empty('Nothing scheduled.'));
  } else {
    body = calendar((a, b) => Engine.occurrences(data.streams, a, b).map((o) => ({
      date: o.date, label: `${o.start} ${o.item.title}${o.cancelled ? ' (cancelled)' : ''}`, status: o.cancelled ? 'none' : loggedFor(o) ? 'ontrack' : Engine.protection(data, o.date).level ? 'soon' : 'published',
      onclick: () => modal('Stream', occurrenceRow(o), 'Done', () => true)
    })));
  }
  return [head, el('div', { class: 'stack' }, summary, contractBox, body)];
}

// ---------- personal commitments ----------
function editCommitment(item) {
  const x = item || { type: 'personal', exceptions: {}, start: '09:00', end: '12:00' };
  formModal(item ? 'Edit commitment' : 'New commitment', [
    ...scheduleFields(x),
    { key: 'type', label: 'Type', type: 'select', options: COMMIT_TYPES, value: x.type },
    { key: 'allDay', label: 'All day', type: 'checkbox', value: x.allDay },
    { key: 'endDate', label: 'Last day (multi-day, one-time only)', type: 'date', value: x.endDate },
    { key: 'protect', label: 'Protected recovery', type: 'select', options: [['', 'No'], ['soft', 'Soft – warn me'], ['hard', 'Hard boundary']], value: x.protect },
    { key: 'activated', label: 'Optional work period: count it as available', type: 'checkbox', value: x.activated }
  ], (v) => {
    if (item) Object.assign(item, v); else data.commitments.push({ ...v, id: uid(), exceptions: {} });
    commit();
  });
}
function commitmentList() {
  return panel('Personal commitments and unavailable time',
    el('p', { class: 'muted small' }, 'The planner keeps these hours free.'),
    data.commitments.length ? data.commitments.map((c) => el('div', { class: 'spread' },
      el('span', {}, `${c.title} · ${(COMMIT_TYPES.find((x) => x[0] === c.type) || [])[1]} · ${niceDate(c.date)}${c.endDate ? ` to ${niceDate(c.endDate)}` : ''} · ${c.allDay ? 'all day' : `${c.start}–${c.end}`} · ${(REPEATS.find((r) => r[0] === c.repeat) || [])[1]}${c.protect ? ` · ${c.protect} recovery` : ''}`),
      el('div', { class: 'row' }, btn('Edit', () => editCommitment(c), 'sm'), removeBtn('Delete', () => confirmDelete(`Delete "${c.title}"?`, () => { data.commitments = data.commitments.filter((y) => y !== c); commit(); }))))) : empty('None yet.'),
    el('div', {}, btn('+ Commitment', () => editCommitment(null), 'primary')));
}
