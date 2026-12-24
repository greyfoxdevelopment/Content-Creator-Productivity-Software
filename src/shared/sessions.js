/* Clock in / out, breaks and reminders. Pure functions over the data object, so the main
   process (which owns work sessions) and the tests share one implementation. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'), () => require('crypto').randomUUID());
  else root.Sessions = factory(root.Engine, () => crypto.randomUUID());
})(this, (Engine, uid) => {
  'use strict';
  const at = (ms) => new Date(ms).toISOString();
  const active = (data) => data.sessions.find((s) => !s.clockOut) || null;
  const onBreak = (s) => !!s && s.breaks.length > 0 && !s.breaks[s.breaks.length - 1].end;
  const status = (data) => { const s = active(data); return !s ? 'off' : onBreak(s) ? 'break' : 'working'; };
  const LINKS = ['projectId', 'stage', 'taskId', 'eventId'];

  function clockIn(data, fields, now = Date.now()) {
    if (active(data)) throw new Error('You are already clocked in.');
    if (!['streaming', 'content'].includes(fields.activity)) throw new Error('Choose Streaming or Content Creation.');
    const s = { id: uid(), activity: fields.activity, clockIn: at(now), clockOut: '', breaks: [], notes: String(fields.notes || '').slice(0, 2000), lastSeen: at(now), interrupted: false, createdAt: at(now), updatedAt: at(now) };
    for (const k of LINKS) s[k] = String(fields[k] || '').slice(0, 80);
    data.sessions.push(s);
    return s;
  }
  function need(data) {
    const s = active(data);
    if (!s) throw new Error('You are not clocked in.');
    if (s.interrupted) throw new Error('First tell the app what happened to the interrupted session.');
    return s;
  }
  function startBreak(data, now = Date.now()) {
    const s = need(data);
    if (!onBreak(s)) { s.breaks.push({ start: at(now), end: '' }); s.updatedAt = at(now); }
    return s;
  }
  function resume(data, now = Date.now()) {
    const s = need(data);
    if (onBreak(s)) { s.breaks[s.breaks.length - 1].end = at(now); s.updatedAt = at(now); }
    return s;
  }
  function clockOut(data, now = Date.now()) {
    const s = need(data);
    if (onBreak(s)) s.breaks[s.breaks.length - 1].end = at(now);
    s.clockOut = at(Math.max(now, Date.parse(s.clockIn)));
    s.lastSeen = s.clockOut; s.updatedAt = at(now);
    return s;
  }
  // Changing activity or what you are working on closes one record and opens the next.
  function switchTo(data, fields, now = Date.now()) {
    const old = need(data);
    if (old.activity === fields.activity && LINKS.every((k) => (old[k] || '') === (fields[k] || ''))) return old;
    clockOut(data, now);
    return clockIn(data, fields, now);
  }

  // ---------- interrupted sessions ----------
  const GAP = 5 * 60000;
  // Called at start-up and after sleep: time the app was not running is never assumed to be work.
  function markInterrupted(data, now = Date.now(), gap = GAP) {
    const s = active(data);
    if (!s || s.interrupted || now - Date.parse(s.lastSeen) < gap) return false;
    if (data.settings.workTracking.recovery) s.interrupted = true;
    else clockOut(data, Date.parse(s.lastSeen));
    return true;
  }
  function recover(data, choice, endAt, now = Date.now()) {
    const s = active(data);
    if (!s || !s.interrupted) return null;
    const lastSeen = Date.parse(s.lastSeen);
    const end = choice === 'stopped' ? lastSeen : choice === 'corrected' ? Number(endAt) : now;
    if (choice === 'corrected' && !(end >= Date.parse(s.clockIn) && end <= now)) throw new Error('The end time must be between clock in and now.');
    s.interrupted = false;
    s.lastSeen = at(now);
    if (choice !== 'continued') {
      for (const b of s.breaks) { if (!b.end || Date.parse(b.end) > end) b.end = at(end); }
      s.breaks = s.breaks.filter((b) => Date.parse(b.start) < end);
      s.clockOut = at(end);
    }
    s.updatedAt = at(now);
    return s;
  }

  // ---------- history editing ----------
  function save(data, entry, now = Date.now()) {
    const start = Date.parse(entry.clockIn); const end = Date.parse(entry.clockOut);
    if (!(end > start)) throw new Error('Clock out must be after clock in.');
    if (end - start > 24 * 3600000) throw new Error('A session cannot be longer than 24 hours.');
    if (end > now + 60000) throw new Error('A session cannot end in the future.');
    const clash = data.sessions.find((s) => s.id !== entry.id && Date.parse(s.clockIn) < end && (s.clockOut ? Date.parse(s.clockOut) : now) > start);
    if (clash) throw new Error('That overlaps another session.');
    const old = data.sessions.find((s) => s.id === entry.id);
    if (old && !old.clockOut) throw new Error('Clock out before editing this session.');
    const next = { ...(old || { id: uid(), breaks: [], eventId: '', createdAt: at(now), interrupted: false }), activity: entry.activity === 'streaming' ? 'streaming' : 'content', clockIn: at(start), clockOut: at(end), lastSeen: at(end), updatedAt: at(now) };
    for (const k of ['projectId', 'stage', 'taskId', 'notes']) next[k] = String(entry[k] || '').slice(0, k === 'notes' ? 2000 : 80);
    if (entry.breakMinutes !== undefined) {
      const length = Math.min(Math.max(0, Number(entry.breakMinutes) || 0) * 60000, end - start);
      const unchanged = old && Math.round(Engine.sessionSpans(data, old, now).breakMinutes) === Math.round(length / 60000) && old.clockIn === next.clockIn && old.clockOut === next.clockOut;
      if (!unchanged) next.breaks = length ? [{ start: at(end - length), end: at(end) }] : [];
    }
    if (old) Object.assign(old, next); else data.sessions.push(next);
    return next;
  }
  function remove(data, id) {
    const s = data.sessions.find((x) => x.id === id);
    if (s && !s.clockOut) throw new Error('Clock out before deleting this session.');
    data.sessions = data.sessions.filter((x) => x.id !== id);
  }
  function csv(data) {
    const video = (id) => data.videos.find((v) => v.id === id);
    const cell = (v) => { const t = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
    const rows = [['Clock in', 'Clock out', 'Activity', 'Active minutes', 'Break minutes', 'Project', 'Stage', 'Task', 'Notes']];
    for (const s of [...data.sessions].sort((a, b) => a.clockIn.localeCompare(b.clockIn))) {
      const t = Engine.sessionSpans(data, s, Date.now());
      const v = video(s.projectId);
      const task = v && v.stages.flatMap((x) => x.tasks).find((x) => x.id === s.taskId);
      rows.push([new Date(s.clockIn).toLocaleString(), s.clockOut ? new Date(s.clockOut).toLocaleString() : '', s.activity, Math.round(t.activeMinutes), Math.round(t.breakMinutes), v ? v.title : '', s.stage, task ? task.title : '', s.notes]);
    }
    return rows.map((r) => r.map(cell).join(',')).join('\r\n');
  }

  // ---------- reminders ----------
  const inQuiet = (r, minute) => {
    const a = Engine.mins(r.quietStart); const b = Engine.mins(r.quietEnd);
    if (a === null || b === null || a === b) return false;
    return a < b ? minute >= a && minute < b : minute >= a || minute < b;
  };
  // The end of the current stretch of work: a scheduled block if one covers now, else the workday.
  function workEnd(data, s, now) {
    const d = new Date(now);
    const day = (ms) => { const x = new Date(ms); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    const today = day(now);
    const planned = [...data.streams, ...data.events.filter((e) => e.status !== 'canceled')];
    const minute = d.getHours() * 60 + d.getMinutes();
    const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    for (const o of Engine.localOccurrences(planned, today, today)) {
      if (o.cancelled || o.item.allDay) continue;
      const slice = Engine.sliceOn(o, today);
      if (slice && Date.parse(s.clockIn) < startOfDay + slice[1] * 60000 && (o.item.id === s.eventId || (minute >= slice[0] - 30 && minute < slice[1] + 30))) return { ms: startOfDay + slice[1] * 60000, kind: 'session' };
    }
    const work = data.settings.work;
    const end = Engine.mins(work.end);
    const overnight = end <= Engine.mins(work.start);
    // Yesterday's shift is checked first: it may run past midnight.
    for (const offset of [-1, 0]) {
      const base = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
      if (!work.days.includes(base.getDay())) continue;
      const ms = new Date(base.getFullYear(), base.getMonth(), base.getDate() + (overnight ? 1 : 0), 0, end).getTime();
      if (ms > now - 2 * 3600000 && Date.parse(s.clockIn) < ms) return { ms, kind: 'workday' };
    }
    return null;
  }
  // Returns at most one reminder. `memory` remembers what was already shown.
  function reminder(data, now, memory) {
    const r = data.settings.reminders;
    const d = new Date(now);
    if (!r.enabled || inQuiet(r, d.getHours() * 60 + d.getMinutes())) return null;
    if (memory.snoozeUntil && now < memory.snoozeUntil) return null;
    memory.sent = memory.sent || {};
    const day = d.toDateString();
    const found = [];
    const s = active(data);
    if (s && !s.interrupted && !onBreak(s)) {
      const end = r.clockOut && workEnd(data, s, now);
      if (end) {
        const left = (end.ms - now) / 60000;
        const name = end.kind === 'workday' ? 'preferred workday' : 'scheduled session';
        const stages = [r.atEnd && [0, 'end'], r.second && [r.second, 'second'], r.first && [r.first, 'first']].filter(Boolean).sort((a, b) => a[0] - b[0]);
        // Only the closest stage that applies: missed earlier ones are not replayed.
        const hit = stages.find(([minutes]) => left <= minutes);
        if (hit && left > -120) {
          found.push({ key: `${end.ms}:${hit[1]}`, urgent: true, body: left > 0 ? `Your ${name} ends in ${Math.ceil(left)} minutes. You're still clocked in. Would you like to start wrapping up?` : `Your ${name} has ended. You're still clocked in. Clock out or keep going?` });
        }
      }
      const limit = (k) => { const p = data.settings.burnout; return (p.profiles.find((x) => x.id === p.activeId) || p.profiles[0]).limits[k].value; };
      const run = Engine.continuousMinutes(s, now);
      if (r.continuous && limit('continuousMinutes') && run >= limit('continuousMinutes')) found.push({ key: `${s.id}:continuous:${s.breaks.length}`, body: `You have been working for ${Math.round(run)} minutes without a break.` });
      else if (r.breaks && limit('breakEveryMinutes') && run >= limit('breakEveryMinutes')) found.push({ key: `${s.id}:break:${s.breaks.length}`, body: 'Time for a break, if it suits you.' });
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const week = Engine.weekStart(today, data.settings.weekStartsMonday);
      const total = (from) => Engine.actual(data, from, today).reduce((a, x) => a + x.total, 0);
      if (r.daily && limit('dailyHours') && total(today) >= limit('dailyHours')) found.push({ key: `${day}:daily`, body: `You have reached your daily limit of ${limit('dailyHours')}h.` });
      if (r.weekly && limit('weeklyHours') && total(week) >= limit('weeklyHours')) found.push({ key: `${week}:weekly`, body: `You have reached your weekly limit of ${limit('weeklyHours')}h.` });
      if (r.recovery && Engine.protection(data, today).level) found.push({ key: `${day}:recovery`, body: 'Today is set aside for recovery, and you are clocked in.' });
    }
    // Optional reminders on personal commitments.
    for (const offset of [0, 1]) {
      const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
      const date = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
      for (const o of Engine.localOccurrences(data.commitments, date, date)) {
        if (o.cancelled || o.date !== date || !o.item.reminderMinutes || o.item.allDay) continue;
        const start = x.getTime() + Engine.mins(o.start) * 60000;
        const left = (start - now) / 60000;
        if (left > 0 && left <= o.item.reminderMinutes) found.push({ key: `${o.item.id}:${date}:event`, body: `${o.item.privacy === 'public' ? o.item.title : 'A personal commitment'} starts in ${Math.ceil(left)} minutes.` });
      }
    }
    const next = found.find((f) => !memory.sent[f.key] && (f.urgent || !memory.last || now - memory.last >= r.cooldown * 60000));
    if (!next) return null;
    memory.sent[next.key] = now;
    memory.last = now;
    return next;
  }

  return { active, onBreak, status, clockIn, startBreak, resume, clockOut, switchTo, markInterrupted, recover, save, remove, csv, reminder, workEnd, inQuiet };
});
