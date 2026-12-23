'use strict';
const WIDGET_NAMES = {
  stats: 'Status counts', calendar: 'Calendar', deadlines: 'Upcoming deadlines', burnout: 'Burnout status', top3: "Today's Top Three", productions: 'Active productions',
  releases: 'Upcoming releases', streaming: 'Streaming hours', capacity: 'Production capacity', checkin: 'Energy check-in', timer: 'Focus timer',
  backlog: 'Content backlog', goals: 'Viewership goals', history: 'Workload history', recovery: 'Recovery days'
};
const WIDE = ['stats', 'calendar', 'history'];
function events() {
  return data.videos.flatMap((v) => [
    ...(v.publishDate ? [{ date: v.publishDate, video: v, label: `▶ ${v.title}`, status: dateStatus(v.publishDate, !!v.publishedAt) }] : []),
    ...v.milestones.filter((m) => m.date).map((m) => ({ date: m.date, video: v, label: `◆ ${m.title}: ${v.title}`, status: dateStatus(m.date, m.done || !!v.publishedAt) }))
  ]);
}
function widget(id) {
  const t = today();
  const active = data.videos.filter((v) => !v.publishedAt);
  switch (id) {
    case 'stats': {
      const count = (s) => active.filter((v) => videoStatus(v) === s).length;
      const stat = (value, status) => el('div', { class: `panel stat s-${status}` }, el('b', {}, String(value)), badge(status), el('span', { class: 'muted small' }, ' videos'));
      return el('div', { class: 'stats' }, stat(count('ontrack'), 'ontrack'), stat(count('soon'), 'soon'), stat(count('overdue'), 'overdue'), stat(data.videos.length - active.length, 'published'));
    }
    case 'calendar': return calendar((a, b) => events().filter((e) => e.date >= a && e.date <= b).map((e) => ({ ...e, onclick: () => openVideo(e.video.id) })));
    case 'deadlines': {
      const list = events().filter((e) => e.status !== 'published').sort((a, b) => a.date.localeCompare(b.date));
      return panel('Upcoming deadlines', list.length ? list.slice(0, 20).map((e) => el('div', { class: 'card click', onclick: () => openVideo(e.video.id) },
        el('div', { class: 'spread' }, badge(e.status), el('span', { class: 'small muted' }, relative(daysUntil(e.date)))), el('b', {}, e.label), el('span', { class: 'small muted' }, niceDate(e.date)))) : empty('No deadlines yet. Open a video and set a publish date.'));
    }
    case 'burnout': return warningPanel('Burnout status');
    case 'top3': return topPanel();
    case 'productions': return panel('Active productions', active.length ? active.slice(0, 6).map(videoCard) : empty('Nothing in production.'));
    case 'releases': {
      const list = active.filter((v) => v.publishDate >= t).sort((a, b) => a.publishDate.localeCompare(b.publishDate)).slice(0, 8);
      return panel('Upcoming releases', list.length ? list.map((v) => el('div', { class: 'spread' }, el('span', {}, v.title), el('span', { class: 'muted small' }, niceDate(v.publishDate)))) : empty('No releases scheduled.'));
    }
    case 'streaming': {
      const from = Engine.weekStart(t, data.settings.weekStartsMonday);
      const s = Engine.streamSummary(data, from, Engine.addDays(from, 6));
      return panel('Streaming hours this week', el('p', {}, `${s.live}h live · ${s.planned}h planned · ${s.breaks}h on-air breaks`));
    }
    case 'capacity': {
      const total = Engine.capacity(data, t, Engine.addDays(t, 6)).reduce((a, d) => a + d.hours, 0);
      return panel('Production capacity', el('p', {}, `${Engine.round(total)}h free over the next 7 days.`), !data.settings.work.days.length && el('p', { class: 'muted small' }, 'Choose your work days in Settings > Production.'));
    }
    case 'checkin': return panel('Energy check-in', el('p', { class: 'muted' }, Engine.checkinDue(data, t) ? 'A check-in is due.' : 'No check-in due.'), el('div', {}, btn('Check in', checkinModal, 'sm')));
    case 'timer': return panel('Focus timer', data.timer ? timerControls() : el('div', {}, btn('Open Focus', () => { ui.view = 'focus'; render(); }, 'sm')));
    case 'backlog': return panel('Content backlog', el('p', {}, `${data.ideas.length} ideas · ${active.length} in production`));
    case 'goals': return panel('Viewership goals', goalList());
    case 'history': {
      const rows = Engine.weeks(data, Engine.addDays(t, -55), t).map((w) => ({ label: w.week.slice(5), values: w }));
      return panel('Workload history (8 weeks)', chart(rows, SERIES, { limit: Engine.limit(data, 'weeklyHours').value }));
    }
    case 'recovery': {
      const next = Engine.range(t, Engine.addDays(t, 13)).filter((d) => Engine.protection(data, d).level);
      return panel('Recovery days (next 2 weeks)', next.length ? next.map((d) => el('p', {}, `${niceDate(d)} · ${Engine.protection(data, d).reasons.join(', ')}`)) : empty('None set.'));
    }
    default: return null;
  }
}
function customizeDashboard() {
  const list = data.settings.dashboard.widgets;
  const body = el('div', { class: 'stack' });
  const draw = () => body.replaceChildren(...list.map((w, i) => el('div', { class: 'row' },
    el('label', { class: 'row grow' }, el('input', { type: 'checkbox', checked: w.visible, onchange: (e) => { w.visible = e.target.checked; persist(); render(); } }), WIDGET_NAMES[w.id]),
    btn('↑', () => { if (i) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; persist(); draw(); render(); } }, 'sm', { 'aria-label': 'Move up' }),
    btn('↓', () => { if (i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; persist(); draw(); render(); } }, 'sm', { 'aria-label': 'Move down' }))),
  el('div', {}, btn('Reset to default', () => {
    const shown = ['stats', 'calendar', 'deadlines', 'burnout'];
    list.splice(0, list.length, ...Object.keys(WIDGET_NAMES).map((id) => ({ id, visible: shown.includes(id) })));
    persist(); draw(); render();
  }, 'sm')));
  draw();
  modal('Customize dashboard', body, 'Done', () => true);
}
function dashboardView() {
  const shown = data.settings.dashboard.widgets.filter((w) => w.visible);
  return [pageHeader('Dashboard / Schedule', btn('Customize', customizeDashboard), btn('+ New video', newVideo, 'primary')),
    Engine.checkinDue(data, today()) && el('div', { class: 'panel spaced' }, 'Time for your optional check-in. ', btn('Check in', checkinModal, 'sm')),
    el('div', { class: 'widgets' }, shown.map((w) => el('div', { class: `widget ${WIDE.includes(w.id) ? 'wide' : ''} w-${w.id}` }, widget(w.id))))];
}
