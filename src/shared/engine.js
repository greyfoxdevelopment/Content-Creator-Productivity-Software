/* One shared scheduling and workload engine. Every screen reads its numbers from here.
   Pure functions only: no DOM and no file access, so it runs in the app and in tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Engine = api;
})(this, () => {
  'use strict';
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return iso(d); };
  const diffDays = (a, b) => Math.round((fromIso(b) - fromIso(a)) / 86400000);
  const weekday = (s) => fromIso(s).getDay();
  const weekStart = (s, monday) => addDays(s, -((weekday(s) - (monday ? 1 : 0) + 7) % 7));
  const range = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
  const mins = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  // Length in hours; an end earlier than the start means it runs past midnight.
  const span = (start, end) => { const a = mins(start); const b = mins(end); return a === null || b === null ? 0 : ((b - a + 1440) % 1440) / 60; };
  const round = (n) => Math.round(n * 10) / 10;
  const sum = (list) => list.reduce((a, b) => a + b, 0);

  // ---------- recurrence ----------
  function matches(item, date) {
    if (!item.date || date < item.date || (item.until && date > item.until)) return false;
    const n = diffDays(item.date, date);
    switch (item.repeat) {
      case 'weekly': return n % 7 === 0;
      case 'biweekly': return n % 14 === 0;
      case 'monthly': {
        const a = fromIso(item.date); const b = fromIso(date);
        const last = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
        return b.getDate() === Math.min(item.monthDay || a.getDate(), last);
      }
      case 'custom': return n % Math.max(1, item.interval || 1) === 0;
      default: return item.endDate ? date <= item.endDate : n === 0;
    }
  }
  // Occurrences between two dates, with per-date cancellations and reschedules applied.
  function occurrences(items, from, to) {
    const out = [];
    for (const item of items) {
      const ex = item.exceptions || {};
      for (const date of range(from, to)) {
        if (matches(item, date) && !ex[date]) out.push({ item, date, key: date, start: item.start, end: item.end });
      }
      for (const [key, e] of Object.entries(ex)) {
        if (e.replaced) continue; // edited into its own record
        const date = e.date || key;
        if (date >= from && date <= to) out.push({ item, date, key, start: e.start || item.start, end: e.end || item.end, cancelled: !!e.cancelled, moved: !e.cancelled });
      }
    }
    return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  }

  // ---------- time zones ----------
  const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  // Wall-clock time in a named zone to an absolute instant. Handles daylight saving changes.
  function zonedToMs(date, time, zone) {
    const [y, m, d] = date.split('-').map(Number);
    const wall = Date.UTC(y, m - 1, d, 0, mins(time) || 0);
    let fmt;
    try { fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return new Date(y, m - 1, d, 0, mins(time) || 0).getTime(); }
    const offset = (t) => { const p = Object.fromEntries(fmt.formatToParts(t).map((x) => [x.type, x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - t; };
    const guess = wall - offset(wall);
    return wall - offset(guess);
  }
  // A wall-clock time shown here, expressed in another zone.
  function toZone(date, time, zone) {
    if (!zone || zone === localZone()) return { date, time };
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(zonedToMs(date, time, localZone())).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  }
  const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  // Occurrences shown in this computer's zone. Each keeps its own wall time when the zone matches.
  function localOccurrences(items, from, to) {
    const here = localZone();
    const out = [];
    for (const o of occurrences(items, addDays(from, -2), addDays(to, 2))) {
      const zone = o.item.timeZone;
      let { date, start, end } = o;
      if (zone && zone !== here && !o.item.allDay) {
        const a = new Date(zonedToMs(date, start, zone));
        const b = new Date(zonedToMs(end <= start ? addDays(date, 1) : date, end, zone));
        date = iso(a); start = hhmm(a); end = hhmm(b);
      }
      out.push({ ...o, date, start, end });
    }
    return out.filter((o) => o.date >= addDays(from, -1) && o.date <= to);
  }

  // ---------- availability ----------
  const availability = (c) => c.availability || (c.type === 'available' ? 'info' : 'hard');
  // Minutes of one day covered by an occurrence, including ones that run past midnight.
  function sliceOn(o, date) {
    if (o.item.allDay) return o.date === date ? [0, 1440] : null;
    const a = mins(o.start); const b = mins(o.end);
    if (a === null || b === null) return null;
    const overnight = b <= a;
    if (o.date === date) return [a, overnight ? 1440 : b];
    if (overnight && addDays(o.date, 1) === date && b > 0) return [0, b];
    return null;
  }
  function blockedIntervals(data, date) {
    const out = [];
    const events = (data.events || []).filter((e) => (e.availability === 'hard' || e.availability === 'soft') && e.status !== 'canceled');
    for (const o of localOccurrences([...data.commitments, ...events], date, date)) {
      if (o.cancelled || o.item.type === 'available' || availability(o.item) === 'info') continue;
      const slice = sliceOn(o, date);
      if (slice) out.push({ from: slice[0], to: slice[1], level: availability(o.item), item: o.item });
    }
    return out;
  }
  function coveredMinutes(intervals, from, to) {
    let total = 0; let edge = from;
    for (const i of [...intervals].sort((a, b) => a.from - b.from)) {
      const a = Math.max(edge, i.from); const b = Math.min(to, i.to);
      if (b > a) { total += b - a; edge = b; }
    }
    return total;
  }

  // ---------- privacy ----------
  // What a personal item is called outside the Personal Obligations screen.
  const sharedTitle = (c) => (c.privacy === 'public' || ['production', 'administration', 'special'].includes(c.type) || (c.type === 'custom' && c.status) ? c.title : c.type === 'recovery' ? 'Recovery time' : c.privacy === 'busy' ? 'Unavailable' : 'Personal commitment');

  // ---------- recurring series ----------
  const sameSeries = (a, b) => ['repeat', 'interval', 'until', 'date', 'endDate'].every((k) => String(a[k] || '') === String(b[k] || ''));
  // scope: 'one' (this date), 'future' (this date onwards) or 'all'.
  function editSeries(list, item, key, values, scope, newId) {
    if (item.repeat === 'none' || !key || scope === 'all') {
      const next = { ...item, ...values };
      if (!sameSeries(item, next)) {
        if (next.date !== item.date) item.monthDay = 0;
        // Keep cancelled and moved dates that the new pattern still contains.
        item.exceptions = item.repeat === 'none' ? {} : Object.fromEntries(Object.entries(item.exceptions || {}).filter(([k]) => matches(next, k)));
      }
      Object.assign(item, values);
      return item;
    }
    if (scope === 'future' && key <= item.date) return editSeries(list, item, key, values, 'all', newId);
    const current = (item.exceptions || {})[key] || {};
    const copy = { ...structuredClone(item), ...values, id: newId(), fromSeries: item.fromSeries || item.id, exceptions: {} };
    const moved = values.date && values.date !== item.date;
    if (scope === 'one') {
      // A date that was already moved keeps its times unless they are changed now.
      for (const k of ['start', 'end']) if (current[k] && (values[k] === undefined || values[k] === item[k])) copy[k] = current[k];
      Object.assign(copy, { repeat: 'none', until: '', endDate: '', monthDay: 0, date: moved ? values.date : current.date || key });
      item.exceptions[key] = { cancelled: true, replaced: true };
    } else {
      copy.date = moved ? values.date : key;
      copy.monthDay = !moved && copy.repeat === 'monthly' ? item.monthDay || fromIso(item.date).getDate() : 0;
      for (const [k, v] of Object.entries(item.exceptions || {})) if (k >= key) { copy.exceptions[k] = v; delete item.exceptions[k]; }
      item.until = addDays(key, -1);
    }
    list.push(copy);
    return copy;
  }
  // Broadcast records follow their dates when a series is split, so nothing is recorded twice.
  function relink(logs, oldId, key, copy, scope) {
    for (const l of logs) {
      if (l.streamId !== oldId || (scope === 'one' ? l.key !== key : l.key < key)) continue;
      l.streamId = copy.id;
      if (scope === 'one') l.key = copy.date;
    }
  }
  function cancelSeries(item, key, scope) {
    if (scope === 'all' || item.repeat === 'none' || (scope === 'future' && key <= item.date)) return false; // caller removes the item
    if (scope === 'one') item.exceptions[key] = { cancelled: true };
    else {
      for (const k of Object.keys(item.exceptions)) if (k >= key) delete item.exceptions[k];
      item.until = addDays(key, -1);
    }
    return true;
  }

  // ---------- the master schedule ----------
  // One view over the records that already exist, so every calendar shows the same facts.
  const GROUPS = { livestream: 'streaming', production: 'production', milestone: 'production', publication: 'publishing', recovery: 'recovery', holiday: 'recovery', vacation: 'personal', personal: 'personal', administration: 'administration', special: 'administration', custom: 'administration' };
  function agenda(data, from, to) {
    const out = [];
    const push = (e) => out.push({ group: GROUPS[e.type], start: '', end: '', allDay: false, cancelled: false, ...e, id: `${e.source}:${e.item.id || e.date}:${e.key || e.date}` });
    for (const o of localOccurrences(data.streams, from, to)) {
      if (o.date < from) continue;
      const done = (data.streamLogs || []).some((l) => l.streamId === o.item.id && l.key === o.key);
      push({ source: 'stream', type: 'livestream', item: o.item, key: o.key, date: o.date, start: o.start, end: o.end, title: o.item.title, cancelled: !!o.cancelled, status: o.cancelled ? 'canceled' : done ? 'completed' : 'scheduled' });
    }
    for (const o of localOccurrences(data.events || [], from, to)) {
      if (o.date < from) continue;
      const status = o.cancelled ? 'canceled' : o.item.status;
      push({ source: 'event', type: o.item.type, item: o.item, key: o.key, date: o.date, start: o.start, end: o.end, allDay: o.item.allDay, title: o.item.title, cancelled: status === 'canceled', status });
    }
    for (const o of localOccurrences(data.commitments, from, to)) {
      if (o.date < from) continue;
      const c = o.item;
      const type = c.type === 'recovery' ? 'recovery' : c.type === 'vacation' ? 'vacation' : 'personal';
      push({ source: 'personal', type, item: c, key: o.key, date: o.date, start: o.start, end: o.end, allDay: c.allDay, title: sharedTitle(c), privateTitle: c.title, cancelled: !!o.cancelled, status: o.cancelled ? 'canceled' : 'scheduled', availability: c.type === 'available' ? 'info' : availability(c) });
    }
    for (const v of data.videos) {
      if (v.publishDate >= from && v.publishDate <= to) push({ source: 'publish', type: 'publication', item: v, date: v.publishDate, allDay: true, title: v.title, status: v.publishedAt ? 'completed' : 'scheduled' });
      for (const m of v.milestones) if (m.date >= from && m.date <= to) push({ source: 'milestone', type: 'milestone', item: m, video: v, date: m.date, allDay: true, title: `${m.title}: ${v.title}`, status: m.done || v.publishedAt ? 'completed' : 'scheduled' });
    }
    for (const date of range(from, to)) {
      const name = holidayOn(data, date);
      if (name) push({ source: 'holiday', type: 'holiday', item: { id: date }, date, allDay: true, title: name, status: 'scheduled' });
    }
    const blocks = new Map();
    for (const e of out) {
      if (e.cancelled || !e.start || !['stream', 'event'].includes(e.source)) continue;
      if (!blocks.has(e.date)) blocks.set(e.date, blockedIntervals(data, e.date));
      const [a, b] = [mins(e.start), mins(e.end) <= mins(e.start) ? 1440 : mins(e.end)];
      const hit = blocks.get(e.date).find((x) => x.item.id !== e.item.id && x.from < b && x.to > a);
      const clash = out.find((x) => x !== e && !x.cancelled && x.date === e.date && x.start && ['stream', 'event'].includes(x.source) && mins(x.start) < b && (mins(x.end) <= mins(x.start) ? 1440 : mins(x.end)) > a);
      const prot = protection(data, e.date).level;
      if (e.status !== 'completed') e.conflict = hit ? `Overlaps a ${hit.level} commitment` : prot ? `${prot === 'hard' ? 'Protected' : 'Preferred'} recovery day` : clash ? 'Overlaps another plan' : '';
    }
    return out.sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`));
  }

  // ---------- holidays (United States federal, with observed days) ----------
  function usHolidays(year) {
    const nth = (month, dow, n) => { const d = new Date(year, month, 1); d.setDate(1 + ((dow - d.getDay() + 7) % 7) + (n - 1) * 7); return iso(d); };
    const lastMon = () => { const d = new Date(year, 4, 31); d.setDate(31 - ((d.getDay() + 6) % 7)); return iso(d); };
    const fixed = (month, day, name) => {
      const date = iso(new Date(year, month, day));
      const dow = weekday(date);
      const list = [{ date, name }];
      if (dow === 6) list.push({ date: addDays(date, -1), name: `${name} (observed)` });
      if (dow === 0) list.push({ date: addDays(date, 1), name: `${name} (observed)` });
      return list;
    };
    return [
      ...fixed(0, 1, "New Year's Day"), { date: nth(0, 1, 3), name: 'Martin Luther King Jr. Day' },
      { date: nth(1, 1, 3), name: "Washington's Birthday" }, { date: lastMon(), name: 'Memorial Day' },
      ...fixed(5, 19, 'Juneteenth'), ...fixed(6, 4, 'Independence Day'), { date: nth(8, 1, 1), name: 'Labor Day' },
      { date: nth(9, 1, 2), name: 'Columbus Day' }, ...fixed(10, 11, 'Veterans Day'),
      { date: nth(10, 4, 4), name: 'Thanksgiving' }, ...fixed(11, 25, 'Christmas Day')
    ];
  }
  function holidayOn(data, date) {
    const h = data.settings.holidays;
    const own = h.custom.find((c) => c.date === date);
    if (own) return own.name;
    if (!h.us) return '';
    const year = Number(date.slice(0, 4));
    const list = [...usHolidays(year), ...usHolidays(year + 1)];
    const hit = list.find((x) => x.date === date);
    if (hit) return hit.name;
    if (!h.blockWeek) return '';
    const monday = weekStart(date, true);
    const wk = list.find((x) => x.date >= monday && x.date <= addDays(monday, 6));
    return wk ? `${wk.name} week` : '';
  }

  // ---------- limits ----------
  function profile(data) {
    const b = data.settings.burnout;
    return b.profiles.find((p) => p.id === b.activeId) || b.profiles[0];
  }
  const limit = (data, key) => (profile(data) ? profile(data).limits[key] : null) || { value: 0, hard: false };

  // ---------- recovery & capacity ----------
  function protection(data, date) {
    const reasons = [];
    let level = '';
    const add = (lv, why) => { reasons.push(why); if (lv === 'hard' || !level) level = lv; };
    const rec = data.settings.recovery;
    const wd = rec.weekdays[weekday(date)];
    if (wd) add(wd, `${wd === 'hard' ? 'Protected' : 'Preferred'} recovery weekday`);
    for (const o of occurrences(data.commitments, date, date)) {
      if (!o.cancelled && o.item.protect) add(o.item.protect, sharedTitle(o.item));
    }
    const holiday = holidayOn(data, date);
    const excepted = data.settings.holidays.exceptions.includes(date);
    if (holiday && !excepted) add(data.settings.holidays.level, holiday);
    const overridden = data.overrides.includes(date);
    return { level: overridden ? '' : level, reasons, overridden };
  }

  function streamHoursOn(data, date) {
    return sum(occurrences(data.streams, date, date).filter((o) => !o.cancelled)
      .map((o) => span(o.start, o.end) + (o.item.prepMinutes || 0) / 60));
  }

  // Hours available for offline work on one day, before the weekly cap.
  function dayCapacity(data, date) {
    const work = data.settings.work;
    const p = protection(data, date);
    if (p.level) return { hours: 0, why: p.reasons.join(', '), protection: p };
    const occ = occurrences(data.commitments, date, date).filter((o) => !o.cancelled);
    const extra = sum(occ.filter((o) => o.item.type === 'available' && o.item.activated).map((o) => span(o.start, o.end)));
    const workday = work.days.includes(weekday(date)) || p.overridden;
    let base = workday ? span(work.start, work.end) : 0;
    const daily = limit(data, 'dailyHours').value;
    if (daily && base) base = Math.min(base, daily);
    // Hard and soft blocks are both kept free by automatic planning; informational ones are not.
    const blocks = blockedIntervals(data, date);
    if (blocks.some((b) => b.item.allDay)) return { hours: 0, why: 'All-day commitment', protection: p };
    const busy = coveredMinutes(blocks, mins(work.start), mins(work.end)) / 60;
    let hours = Math.max(0, base + extra - busy - streamHoursOn(data, date));
    const every = limit(data, 'breakEveryMinutes').value;
    const len = limit(data, 'breakMinutes').value;
    if (every && len) hours *= every / (every + len);
    return { hours: round(hours), why: workday || extra ? '' : 'Not a work day', protection: p };
  }

  // Capacity per day with the weekly limit applied (counting work already done that week).
  function capacity(data, from, to) {
    const weekly = limit(data, 'weeklyHours').value;
    const used = {};
    return range(from, to).map((date) => {
      let hours = dayCapacity(data, date).hours;
      if (weekly) {
        const wk = weekStart(date, data.settings.weekStartsMonday);
        if (used[wk] === undefined) {
          used[wk] = from > wk ? sum(actual(data, wk, addDays(from, -1)).map((d) => d.total)) : 0;
          used[wk] += sum(range(from > wk ? from : wk, addDays(wk, 6)).map((d) => streamHoursOn(data, d)));
        }
        hours = Math.max(0, Math.min(hours, weekly - used[wk]));
        used[wk] += hours;
      }
      return { date, hours: round(hours) };
    });
  }

  // ---------- work sessions ----------
  // Sessions are the only record of clocked time. Older manual and timer entries stay in timeLogs.
  function sessionSpans(data, s, now) {
    const start = Date.parse(s.clockIn);
    const end = s.clockOut ? Date.parse(s.clockOut) : s.interrupted ? Date.parse(s.lastSeen) : now;
    const keepBreaks = s.activity === 'streaming' && data.settings.workTracking && data.settings.workTracking.streamBreaksCount;
    let spans = [[start, Math.max(start, end)]];
    let paused = 0;
    for (const b of s.breaks || []) {
      const a = Math.max(start, Date.parse(b.start)); const z = Math.min(end, b.end ? Date.parse(b.end) : end);
      if (z <= a) continue;
      paused += z - a;
      if (!keepBreaks) spans = spans.flatMap(([x, y]) => (z <= x || a >= y ? [[x, y]] : [[x, a], [z, y]].filter(([p, q]) => q > p)));
    }
    return { spans, breakMinutes: paused / 60000, activeMinutes: spans.reduce((t, [x, y]) => t + y - x, 0) / 60000 };
  }
  function sessionEntries(data, now = Date.now()) {
    const out = [];
    for (const s of data.sessions || []) {
      const byDate = new Map();
      for (const [from, to] of sessionSpans(data, s, now).spans) {
        for (let at = from; at < to;) {
          const d = new Date(at);
          const next = Math.min(to, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime());
          byDate.set(iso(d), (byDate.get(iso(d)) || 0) + (next - at) / 60000);
          at = next;
        }
      }
      for (const [date, minutes] of byDate) {
        out.push({ sessionId: s.id, date, minutes, videoId: s.projectId, taskId: s.taskId, activity: s.activity, stage: s.stage || (s.activity === 'streaming' ? 'streaming' : 'general') });
      }
    }
    return out;
  }
  const workEntries = (data) => [...data.timeLogs, ...sessionEntries(data)];

  // ---------- actual work (never counted twice) ----------
  function actual(data, from, to) {
    const days = new Map(range(from, to).map((date) => [date, { date, live: 0, production: 0, prep: 0, admin: 0, total: 0 }]));
    for (const s of data.streamLogs) {
      const d = days.get(s.date);
      if (d) d.live += s.liveMinutes / 60;
    }
    const clocked = new Map(); // date -> clocked streaming hours
    const sessionsOn = new Map();
    for (const t of workEntries(data)) {
      if (t.activity === 'streaming') {
        clocked.set(t.date, (clocked.get(t.date) || 0) + t.minutes / 60);
        sessionsOn.set(t.date, (sessionsOn.get(t.date) || new Set()).add(t.sessionId));
        continue;
      }
      const d = days.get(t.date);
      if (d) d[t.stage === 'prep' ? 'prep' : t.stage === 'admin' ? 'admin' : 'production'] += t.minutes / 60;
    }
    // Clocked streaming time includes the broadcast, so only the part beyond it is added.
    // A broadcast running past midnight also covers the start of the next day.
    let spare = 0; let previous = '';
    for (const date of [...clocked.keys()].sort()) {
      const crossed = previous === addDays(date, -1) && [...sessionsOn.get(date)].some((id) => sessionsOn.get(previous).has(id));
      const live = sum(data.streamLogs.filter((l) => l.date === date).map((l) => l.liveMinutes)) / 60 + (crossed ? spare : 0);
      spare = Math.max(0, live - clocked.get(date));
      previous = date;
      if (days.has(date)) days.get(date).prep += Math.max(0, clocked.get(date) - live);
    }
    return [...days.values()].map((d) => ({ ...d, total: d.live + d.production + d.prep + d.admin }));
  }
  // Offline hours already used today. Scheduled streams are removed from capacity up front,
  // so the same broadcast must not be subtracted a second time once it is recorded.
  function spent(data, date) {
    const d = actual(data, date, date)[0];
    return d.total - Math.min(d.live + d.prep, streamHoursOn(data, date));
  }
  function projected(data, from, to) {
    return range(from, to).map((date) => ({ date, hours: round(streamHoursOn(data, date)) }));
  }

  // ---------- streaming ----------
  function streamSummary(data, from, to) {
    const s = data.settings.streaming;
    const planned = sum(occurrences(data.streams, from, to).filter((o) => !o.cancelled).map((o) => span(o.start, o.end)));
    const logs = data.streamLogs.filter((l) => l.date >= from && l.date <= to);
    const live = sum(logs.map((l) => l.liveMinutes)) / 60;
    const breaks = sum(logs.map((l) => l.breakMinutes)) / 60;
    // Contracts are judged on broadcast time actually logged, never on the schedule.
    const counted = s.breaksCount ? live : Math.max(0, live - breaks);
    return { planned: round(planned), live: round(live), breaks: round(breaks), counted: round(counted) };
  }
  function contract(data, today) {
    const s = data.settings.streaming;
    if (!s.contractHours) return null;
    let from; let to;
    if (s.contractPeriod === 'week') { from = weekStart(today, data.settings.weekStartsMonday); to = addDays(from, 6); }
    else {
      const d = fromIso(today);
      from = iso(new Date(d.getFullYear(), d.getMonth(), 1));
      to = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    }
    const sm = streamSummary(data, from, to);
    const remaining = round(Math.max(0, s.contractHours - sm.counted));
    const rest = sum(occurrences(data.streams, addDays(today, 1), to).filter((o) => !o.cancelled).map((o) => span(o.start, o.end)));
    const conflicts = occurrences(data.streams, today, to).filter((o) => !o.cancelled && protection(data, o.date).level).map((o) => o.date);
    return { from, to, required: s.contractHours, done: sm.counted, remaining, scheduledAhead: round(rest), met: sm.counted >= s.contractHours, conflicts };
  }
  function breakPlan(data, start, end) {
    const s = data.settings.streaming;
    const total = span(start, end) * 60;
    const out = [];
    for (const [type, every, len] of [['Rest break', s.restEvery, s.restMinutes], ['Meal break', s.mealEvery, s.mealMinutes]]) {
      if (!every || !len) continue;
      for (let at = every; at < total; at += every) out.push({ type, at, minutes: len });
    }
    return out.sort((a, b) => a.at - b.at);
  }

  // ---------- production estimates ----------
  const preset = (data, video) => data.settings.production.presets.find((p) => p.id === video.presetId);
  const actualHours = (data, videoId) => sum(workEntries(data).filter((t) => t.videoId === videoId).map((t) => t.minutes)) / 60;
  function historical(data, video) {
    const done = data.videos.filter((v) => v.id !== video.id && v.publishedAt && v.presetId === video.presetId && actualHours(data, v.id) > 0);
    return done.length ? sum(done.map((v) => actualHours(data, v.id))) / done.length : 0;
  }
  function estimate(data, video) {
    const e = video.estimate;
    const p = preset(data, video);
    const method = e.method || (p ? p.method : 'none');
    let total = 0;
    if (method === 'manual') total = e.hours;
    else if (method === 'fixed') total = e.hours || (p ? p.hours : 0);
    else if (method === 'perMinute') total = (video.finishedMinutes || 0) * (e.perMinute || (p ? p.perMinute : 0));
    else if (method === 'stages') {
      const stages = Object.keys(e.stages).length ? e.stages : (p ? p.stages : {});
      total = sum(Object.values(stages));
    } else if (method === 'historical') total = historical(data, video);
    const spent = actualHours(data, video.id);
    const tasks = video.stages.flatMap((s) => s.tasks);
    const complete = !!video.publishedAt || (tasks.length > 0 && tasks.every((t) => t.done));
    return {
      method, total: round(total), actual: round(spent),
      remaining: complete ? 0 : video.remainingOverride > 0 ? video.remainingOverride : round(Math.max(0, total - spent)),
      editing: round(sum(workEntries(data).filter((t) => t.videoId === video.id && t.stage === 'editing').map((t) => t.minutes)) / 60),
      over: total > 0 && spent > total
    };
  }
  // Releases in date order share the same capacity, so earlier projects use it first.
  function forecast(data, today) {
    const list = data.videos.filter((v) => !v.publishedAt && v.publishDate).sort((a, b) => a.publishDate.localeCompare(b.publishDate));
    if (!list.length) return [];
    const last = list[list.length - 1].publishDate;
    const end = last < today ? today : last > addDays(today, 730) ? addDays(today, 730) : last;
    const cap = capacity(data, today, end);
    let need = 0;
    return list.map((v) => {
      const e = estimate(data, v);
      need += e.remaining;
      const available = sum(cap.filter((d) => d.date <= v.publishDate).map((d) => d.hours));
      const shortfall = round(Math.max(0, need - available));
      const pct = available ? (need / available) * 100 : need ? Infinity : 0;
      const b = data.settings.burnout;
      const risk = !e.total && e.remaining === 0 ? 'unknown' : shortfall > 0 || pct > b.red ? 'red' : pct > b.yellow ? 'yellow' : 'green';
      return { video: v, ...e, needed: round(need), available: round(available), shortfall, risk };
    });
  }

  // Minutes since the latest break ended (or since clock in). Zero while on a break.
  function continuousMinutes(s, now) {
    const last = (s.breaks || [])[s.breaks.length - 1];
    if (last && !last.end) return 0;
    return Math.max(0, (now - Date.parse(last ? last.end : s.clockIn)) / 60000);
  }
  // Scheduled streams and work sessions that sit on top of a personal block.
  function plannedOverlaps(data, from, to) {
    const planned = [...data.streams.map((s) => ({ ...s, kind: 'stream' })), ...(data.events || []).filter((e) => ['production', 'administration'].includes(e.type) && !['canceled', 'completed'].includes(e.status))];
    const out = [];
    for (const o of localOccurrences(planned, from, to)) {
      if (o.cancelled || o.date < from) continue;
      const mine = sliceOn(o, o.date);
      const hit = mine && blockedIntervals(data, o.date).find((b) => b.item.id !== o.item.id && b.from < mine[1] && b.to > mine[0]);
      if (hit) out.push({ date: o.date, level: hit.level, title: o.item.title });
    }
    return out;
  }

  // ---------- warnings ----------
  function streaks(data, today) {
    const rows = actual(data, addDays(today, -60), today);
    let n = 0;
    let i = rows.length - 1;
    if (i >= 0 && rows[i].total === 0) i -= 1; // today may not be logged yet
    for (; i >= 0 && rows[i].total > 0; i -= 1) n += 1;
    return n;
  }
  function warnings(data, today) {
    const out = [];
    const b = data.settings.burnout;
    const grade = (value, key, label, unit = 'h') => {
      const l = limit(data, key);
      if (!l.value) return;
      const pct = (value / l.value) * 100;
      if (pct <= b.yellow) return;
      const level = pct > b.red || (l.hard && value > l.value) ? 'red' : 'yellow';
      out.push({ level, title: label, why: `${round(value)}${unit} against your ${l.hard ? 'hard' : 'soft'} limit of ${l.value}${unit}.` });
    };
    const from = weekStart(today, data.settings.weekStartsMonday);
    const todayRow = actual(data, today, today)[0];
    grade(todayRow.total, 'dailyHours', "Today's working hours");
    grade(sum(actual(data, from, addDays(from, 6)).map((d) => d.total)), 'weeklyHours', 'This week');
    grade(sum(workEntries(data).filter((t) => t.date === today && t.stage === 'admin').map((t) => t.minutes)) / 60, 'adminHours', 'Administration today');
    const recent = workEntries(data).filter((t) => t.date >= addDays(today, -6) && t.date <= today);
    if (recent.length) grade(Math.max(...recent.map((t) => t.minutes)), 'sessionMinutes', 'Longest production session (7 days)', ' min');
    const open = (data.sessions || []).find((s) => !s.clockOut);
    if (open && !open.interrupted) grade(continuousMinutes(open, Date.now()), 'continuousMinutes', 'Current continuous session', ' min');
    const overlapping = plannedOverlaps(data, today, addDays(today, 6));
    if (overlapping.length) out.push({ level: overlapping.some((x) => x.level === 'hard') ? 'red' : 'yellow', title: 'Plans overlap a commitment', why: `Planned work overlaps a personal block on ${[...new Set(overlapping.map((x) => x.date))].join(', ')}.`, advice: 'Reschedule or reduce the plan. Nothing is moved for you.' });
    const tracking = data.settings.workTracking;
    if (tracking && tracking.employmentFatigue) {
      const other = sum(range(from, addDays(from, 6)).map((d) => coveredMinutes(blockedIntervals(data, d).filter((b) => b.item.type === 'employment' && !b.item.allDay), 0, 1440))) / 60;
      const creator = sum(actual(data, from, addDays(from, 6)).map((d) => d.total));
      const l = limit(data, 'weeklyHours').value;
      if (l && creator + other > l) out.push({ level: 'yellow', title: 'Combined week is heavy', why: `${round(creator)}h creator work plus ${round(other)}h other employment is over ${l}h.` });
    }
    grade(streaks(data, today), 'consecutiveDays', 'Consecutive workdays', ' days');

    const upcoming = occurrences(data.streams, today, addDays(today, 6)).filter((o) => !o.cancelled);
    const maxStream = limit(data, 'streamMinutes');
    const long = upcoming.filter((o) => maxStream.value && span(o.start, o.end) * 60 > maxStream.value);
    if (long.length) out.push({ level: maxStream.hard ? 'red' : 'yellow', title: 'Long livestream scheduled', why: `${long.length} stream(s) in the next 7 days exceed ${maxStream.value} minutes.` });
    const rest = limit(data, 'restHours');
    for (let i = 1; rest.value && i < upcoming.length; i += 1) {
      const a = upcoming[i - 1]; const c = upcoming[i];
      const aStart = mins(a.start); const aEnd = aStart + span(a.start, a.end) * 60;
      const gap = (diffDays(a.date, c.date) * 1440 + mins(c.start) - aEnd) / 60;
      if (gap < rest.value) { out.push({ level: rest.hard ? 'red' : 'yellow', title: 'Short rest between sessions', why: `${round(gap)}h between streams on ${a.date} and ${c.date}; you prefer ${rest.value}h.` }); break; }
    }
    const work = data.settings.work;
    const outside = upcoming.filter((o) => mins(o.start) < mins(work.start) || mins(o.start) + span(o.start, o.end) * 60 > mins(work.end));
    if (work.warnOutside && outside.length) out.push({ level: 'yellow', title: 'Outside preferred hours', why: `${outside.length} stream(s) fall outside ${work.start}–${work.end}.` });

    const interrupted = range(addDays(today, -6), today).filter((d) => protection(data, d).level && actual(data, d, d)[0].total > 0);
    if (interrupted.length) out.push({ level: 'yellow', title: 'Recovery interrupted', why: `Work was logged on ${interrupted.join(', ')}.` });
    const clash = upcoming.filter((o) => protection(data, o.date).level);
    if (clash.length) out.push({ level: clash.some((o) => protection(data, o.date).level === 'hard') ? 'red' : 'yellow', title: 'Stream during recovery time', why: `Scheduled on ${clash.map((o) => o.date).join(', ')}.` });
    const min = data.settings.recovery.minPerWeek;
    if (min) {
      const free = range(from, addDays(from, 6)).filter((d) => {
        const row = actual(data, d, d)[0];
        return row.total === 0 && (d < today || (protection(data, d).level !== '' || (!work.days.includes(weekday(d)) && !streamHoursOn(data, d))));
      }).length;
      if (free < min) out.push({ level: 'yellow', title: 'Fewer recovery days than you wanted', why: `${free} free day(s) this week; your minimum is ${min}.` });
    }
    for (const f of forecast(data, today)) {
      if (f.shortfall > 0) out.push({ level: 'red', title: `Not enough time for "${f.video.title}"`, why: `Estimated remaining production: ${f.needed}h (including earlier releases). Available capacity: ${f.available}h. Shortfall: ${f.shortfall}h.`, advice: 'Consider a later date, a smaller scope, or dropping a lower-priority task. Nothing changes unless you change it.' });
    }
    const c = data.settings.checkins;
    const latest = data.checkins[data.checkins.length - 1];
    if (latest && diffDays(latest.date, today) <= 14) {
      for (const [key, label, high] of [['energy', 'Energy', false], ['motivation', 'Motivation', false], ['sleep', 'Sleep quality', false], ['stress', 'Stress', true], ['recovery', 'Recovery', false]]) {
        const v = latest[key];
        if (v && (high ? v >= c.stressAt : v <= c.lowAt)) out.push({ level: 'yellow', title: `${label} check-in`, why: `You rated ${label.toLowerCase()} ${v}/5 on ${latest.date}.`, advice: 'A lighter task or extra recovery time may help.' });
      }
    }
    return out.sort((x, y) => (x.level === 'red' ? 0 : 1) - (y.level === 'red' ? 0 : 1));
  }
  const overall = (list) => (list.some((w) => w.level === 'red') ? 'red' : list.length ? 'yellow' : 'green');

  function checkinDue(data, today) {
    const c = data.settings.checkins;
    const every = { daily: 1, weekly: 7, biweekly: 14, custom: c.customDays }[c.frequency];
    if (!every) return false;
    const last = data.checkins[data.checkins.length - 1];
    return !last || diffDays(last.date, today) >= every;
  }

  // ---------- trends & recovery history ----------
  function weeks(data, from, to) {
    const map = new Map();
    for (const d of actual(data, from, to)) {
      const k = weekStart(d.date, data.settings.weekStartsMonday);
      const w = map.get(k) || { week: k, live: 0, production: 0, prep: 0, admin: 0, total: 0, workdays: 0, days: 0 };
      for (const key of ['live', 'production', 'prep', 'admin', 'total']) w[key] += d[key];
      w.workdays += d.total > 0 ? 1 : 0;
      w.days += 1;
      map.set(k, w);
    }
    return [...map.values()];
  }
  function trends(data, today) {
    const t = data.settings.trends;
    if (!t.enabled) return [];
    const out = [];
    const n = t.weeks;
    const end = addDays(weekStart(today, data.settings.weekStartsMonday), -1); // complete weeks only
    const all = weeks(data, addDays(end, -(n * 14) + 1), end);
    const prior = all.slice(0, n); const recent = all.slice(n);
    const avg = (list, k) => (list.length ? sum(list.map((x) => x[k])) / list.length : 0);
    const enough = prior.filter((w) => w.total > 0).length >= 2 && recent.filter((w) => w.total > 0).length >= 2;
    if (enough) {
      const change = ((avg(recent, 'total') - avg(prior, 'total')) / avg(prior, 'total')) * 100;
      if (change >= t.increasePct) out.push(`Weekly workload is up ${Math.round(change)}% compared with the previous ${n} weeks.`);
      if (avg(prior, 'workdays') + 1 <= avg(recent, 'workdays')) out.push('You are averaging at least one more workday per week than before.');
    }
    const weekly = limit(data, 'weeklyHours').value;
    const over = weekly ? recent.filter((w) => w.total > weekly).length : 0;
    if (over >= 2) out.push(`${over} of the last ${n} weeks went over your weekly hours.`);
    const session = limit(data, 'sessionMinutes').value;
    const longOnes = session ? workEntries(data).filter((x) => x.date > addDays(today, -n * 7) && x.minutes > session).length : 0;
    if (longOnes >= 3) out.push(`${longOnes} sessions were longer than your preferred maximum.`);
    const consec = limit(data, 'consecutiveDays').value;
    if (consec && streaks(data, today) > consec) out.push(`You are on ${streaks(data, today)} consecutive workdays.`);
    for (const [key, label] of [['energy', 'Energy'], ['stress', 'Stress'], ['sleep', 'Sleep']]) {
      const values = (a, b) => data.checkins.filter((c) => c.date > a && c.date <= b && c[key]).map((c) => c[key]);
      const before = values(addDays(today, -n * 14), addDays(today, -n * 7));
      const after = values(addDays(today, -n * 7), today);
      if (before.length >= 2 && after.length >= 2) {
        const delta = sum(after) / after.length - sum(before) / before.length;
        if (Math.abs(delta) >= t.ratingChange) out.push(`${label} ratings have gone ${delta > 0 ? 'up' : 'down'} by ${round(Math.abs(delta))} points on average.`);
      }
    }
    return out;
  }
  function recoveryHistory(data, from, to) {
    const out = { planned: 0, completed: 0, interrupted: 0, extra: 0, weeks: new Map() };
    for (const d of range(from, to)) {
      const planned = protection(data, d).level !== '';
      const worked = actual(data, d, d)[0].total > 0;
      const extra = data.recoveryExtra.includes(d);
      const k = weekStart(d, data.settings.weekStartsMonday);
      const w = out.weeks.get(k) || { week: k, planned: 0, completed: 0, interrupted: 0 };
      if (planned) { out.planned += 1; w.planned += 1; out[worked ? 'interrupted' : 'completed'] += 1; w[worked ? 'interrupted' : 'completed'] += 1; }
      if (extra) out.extra += 1;
      out.weeks.set(k, w);
    }
    return { ...out, weeks: [...out.weeks.values()], streak: streaks(data, to) };
  }

  // ---------- digital manager & flexible planning ----------
  const PRIORITY = { High: 0, Medium: 1, Low: 2 };
  function openTasks(data) {
    return data.videos.filter((v) => !v.publishedAt).map((v) => {
      const stage = v.stages.find((s) => s.tasks.some((t) => !t.done));
      return stage ? { video: v, stage, task: stage.tasks.find((t) => !t.done) } : null;
    }).filter(Boolean).sort((a, b) =>
      (a.video.publishDate || '9999').localeCompare(b.video.publishDate || '9999')
      || PRIORITY[a.video.priority] - PRIORITY[b.video.priority]);
  }
  function recommend(data, today, energy) {
    const p = protection(data, today);
    if (p.level) return { rest: `Today is recovery time (${p.reasons.join(', ')}). No work is suggested.`, items: [] };
    const done = spent(data, today);
    const left = round(Math.max(0, dayCapacity(data, today).hours - done));
    let items = openTasks(data).map((x) => {
      const due = x.video.publishDate;
      const why = [due ? (due < today ? 'overdue' : `due ${due}`) : 'no date', `${x.video.priority} priority`, x.stage.name];
      return { ...x, why: why.join(' · '), light: ['prepost', 'finalization'].includes(x.stage.id) };
    });
    // With low energy, lighter stages come first; the order is otherwise unchanged.
    if (energy && energy <= 2) items = [...items.filter((i) => i.light), ...items.filter((i) => !i.light)];
    return { rest: left <= 0 ? 'No working time is left today under your limits. Anything below is optional.' : '', left, items };
  }
  // Spreads remaining work over available time. It only proposes; it never edits.
  function adjustPlan(data, today, days = 14) {
    const cap = capacity(data, today, addDays(today, days - 1)).map((d) => ({ ...d, free: d.hours }));
    cap[0].free = round(Math.max(0, cap[0].free - spent(data, today)));
    const plan = []; const unplaced = [];
    const list = data.videos.filter((v) => !v.publishedAt).sort((a, b) =>
      (a.publishDate || '9999').localeCompare(b.publishDate || '9999') || PRIORITY[a.priority] - PRIORITY[b.priority]);
    for (const video of list) {
      let need = estimate(data, video).remaining;
      for (const day of cap) {
        if (need <= 0) break;
        const take = Math.min(day.free, need);
        if (take < 0.25) continue;
        plan.push({ date: day.date, videoId: video.id, title: video.title, hours: round(take), late: !!video.publishDate && day.date > video.publishDate });
        day.free -= take; need -= take;
      }
      if (need > 0.05) unplaced.push({ videoId: video.id, title: video.title, hours: round(need) });
    }
    return { plan: plan.sort((a, b) => a.date.localeCompare(b.date)), unplaced };
  }
  const BREAKDOWNS = {
    scripting: ['List the three main points', 'Draft the hook', 'Write a rough outline', 'Write one section', 'Read it aloud once'],
    recording: ['Clear the desk and check the mic', 'Record a 30-second test', 'Record the intro', 'Record the main section', 'Record the outro'],
    editing: ['Import and organise footage', 'Cut obvious mistakes', 'Edit the first two minutes', 'Add graphics and captions', 'Balance the audio'],
    finalization: ['Watch once without stopping', 'Note fixes with timestamps', 'Apply the fixes', 'Export'],
    prepost: ['Draft the description', 'Add links and chapters', 'Sketch the thumbnail', 'Check the thumbnail at small size']
  };

  // ---------- time tracking ----------
  const timerMinutes = (t, now) => (t.accumulatedMs + (t.startedAt ? now - t.startedAt : 0)) / 60000;

  // ---------- strategy ----------
  function cadenceProgress(data, today) {
    return data.cadence.map((c) => {
      let from; const d = fromIso(today);
      if (c.period === 'week') from = weekStart(today, data.settings.weekStartsMonday);
      else from = iso(new Date(d.getFullYear(), d.getMonth(), 1));
      let done;
      if (c.format === 'Livestream') done = data.streamLogs.filter((l) => l.date >= from && l.date <= today).length;
      else done = data.videos.filter((v) => v.publishedAt && iso(new Date(v.publishedAt)) >= from && (!c.format || v.category === c.format) && (!c.channelId || v.channelId === c.channelId)).length;
      return { ...c, done, from };
    });
  }
  function pipelineForecast(data, today) {
    const active = data.videos.filter((v) => !v.publishedAt);
    const ready = active.filter((v) => v.stages.every((s) => s.tasks.every((t) => t.done)));
    const scheduled = active.filter((v) => v.publishDate && v.publishDate >= today);
    const perWeek = sum(data.cadence.filter((c) => c.format !== 'Livestream').map((c) => (c.period === 'week' ? c.count : c.count / 4.35)));
    return {
      ready: ready.length, inProduction: active.length - ready.length, scheduled: scheduled.length, ideas: data.ideas.length,
      coverageWeeks: perWeek ? round(ready.length / perWeek) : null,
      remainingHours: round(sum(active.map((v) => estimate(data, v).remaining))),
      conflicts: scheduled.filter((v) => protection(data, v.publishDate).level).map((v) => `"${v.title}" releases on recovery day ${v.publishDate}`)
    };
  }

  // ---------- youtube ----------
  function youtubeId(input) {
    let url;
    try { url = new URL(String(input).trim()); } catch { return ''; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const host = url.hostname.replace(/^(www|m)\./, '');
    let id = '';
    if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com') {
      const m = /^\/(shorts|live|embed)\/([^/]+)/.exec(url.pathname);
      id = m ? m[2] : url.pathname === '/watch' ? url.searchParams.get('v') || '' : '';
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
  }
  // YouTube policy: API statistics are not kept beyond 30 days. Manual entries stay.
  const pruneSnapshots = (list, now) => list.filter((s) => s.source !== 'api' || now - Date.parse(s.at) < 30 * 86400000);

  return { toZone, relink, sharedTitle, editSeries, cancelSeries, agenda, localZone, zonedToMs, localOccurrences, availability, sliceOn, blockedIntervals, coveredMinutes, sessionSpans, sessionEntries, workEntries, continuousMinutes, plannedOverlaps,
    iso, fromIso, addDays, diffDays, weekday, weekStart, range, mins, span, round, occurrences, usHolidays, holidayOn, profile, limit,
    protection, dayCapacity, capacity, actual, spent, projected, streamHoursOn, streamSummary, contract, breakPlan, estimate, actualHours, forecast,
    streaks, warnings, overall, checkinDue, weeks, trends, recoveryHistory, openTasks, recommend, adjustPlan, BREAKDOWNS, timerMinutes,
    cadenceProgress, pipelineForecast, youtubeId, pruneSnapshots
  };
});
