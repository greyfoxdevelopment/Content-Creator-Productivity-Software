'use strict';
function taskLine(x) {
  return el('div', { class: 'task' },
    el('input', { type: 'checkbox', checked: x.task.done, 'aria-label': `Done: ${x.task.title}`, onchange: (e) => { x.task.done = e.target.checked; commit(); } }),
    el('div', { class: 'grow' }, el('div', {}, x.task.title), el('div', { class: 'small muted' }, `${x.video.title}${x.why ? ` · ${x.why}` : ''}`)));
}
function top3() {
  if (data.top3.date !== today()) return [];
  return data.top3.ids.map((id) => {
    for (const v of data.videos) for (const s of v.stages) for (const t of s.tasks) if (t.id === id) return { video: v, stage: s, task: t };
    return null;
  }).filter(Boolean);
}
function toggleTop(id) {
  const ids = data.top3.date === today() ? data.top3.ids : [];
  if (ids.includes(id)) data.top3 = { date: today(), ids: ids.filter((x) => x !== id) };
  else if (ids.length >= 3) { toast('Three is the limit. Remove one first.'); return; }
  else data.top3 = { date: today(), ids: [...ids, id] };
  commit();
}
function topPanel() {
  const list = top3();
  return panel("Today's Top Three",
    list.length ? list.map((x) => el('div', { class: 'row' }, el('div', { class: 'grow' }, taskLine(x)), removeBtn('Remove', () => toggleTop(x.task.id)))) : el('p', { class: 'muted' }, 'Pick up to three tasks from the suggestions, or leave this empty.'));
}
const stageToTime = { scripting: 'script', recording: 'recording', editing: 'editing', finalization: 'finalization', prepost: 'admin' };

function breakDown(video, stageId) {
  const stageObj = video.stages.find((s) => s.id === stageId);
  const boxes = Engine.BREAKDOWNS[stageId].map((title) => ({ box: input('checkbox', 'on', { checked: true }), text: input('text', title, { class: 'grow' }) }));
  modal(`Break down: ${stageObj.name}`, el('div', { class: 'stack' }, el('p', { class: 'muted small' }, 'Edit or untick anything, then add.'), boxes.map((b) => el('div', { class: 'row' }, b.box, b.text))), 'Add selected', () => {
    for (const b of boxes) {
      const title = b.text.value.trim();
      if (b.box.checked && title && !stageObj.tasks.some((t) => t.title === title)) stageObj.tasks.push({ id: uid(), title, done: false });
    }
    commit();
  });
}

function adjustPlan() {
  const { plan, unplaced } = Engine.adjustPlan(data, today());
  const body = el('div', { class: 'stack' },
    el('p', { class: 'muted small' }, 'A proposal for the next 14 days using only your free time. Recovery days and limits are respected. Publishing dates are never changed.'),
    plan.length ? plan.map((p) => el('div', { class: 'spread' }, el('span', {}, `${niceDate(p.date)} · ${p.title}`), el('span', { class: p.late ? 'badge s-soon' : 'muted' }, `${p.hours}h${p.late ? ' · after release date' : ''}`))) : empty('Nothing to place. Add production estimates to your projects.'),
    unplaced.map((u) => el('p', { class: 'badge s-overdue' }, `${u.hours}h of "${u.title}" does not fit`)),
    unplaced.length > 0 && el('p', { class: 'small' }, 'Options: move a release date, shrink the scope, or pause a lower-priority project. Your call.'));
  modal('Adjust My Plan', body, plan.length ? 'Add as milestones' : 'Close', () => {
    for (const p of plan) {
      const v = videoById(p.videoId);
      const title = `Planned: ${p.hours}h`;
      v.milestones = v.milestones.filter((m) => !(m.date === p.date && m.title.startsWith('Planned: ') && !m.done));
      v.milestones.push({ id: uid(), title, date: p.date, done: false });
    }
    if (plan.length) { commit(); toast('Plan added to your calendar as milestones.'); }
  });
}

function focusView() {
  const t = today();
  const latest = data.checkins.find((c) => c.date === t);
  const energy = latest ? latest.energy : 0;
  const rec = Engine.recommend(data, t, energy);
  const skipped = ui.skipped;
  const items = rec.items.filter((x) => !skipped.has(x.task.id));
  const resume = videoById(data.lastVideoId);
  const current = items.find((x) => x.task.id === ui.focusTask) || items[0];
  const light = data.settings.focus.light;
  const timer = panel('Focus timer',
    focusTimer ? focusControls() : [
      el('div', { class: 'row' }, [15, 25, 45, 60].map((m) => btn(`${m} min`, () => { data.settings.focus.minutes = m; commit(); }, data.settings.focus.minutes === m ? 'on' : '')), field('Custom minutes', num(data.settings.focus, 'minutes', { min: 1, max: 600 }))),
      items.length > 0 && field('Project and task', select(current.task.id, items.map((x) => [x.task.id, `${x.video.title}: ${x.task.title}`]), { onchange: (e) => { ui.focusTask = e.target.value; render(); } })),
      el('div', {}, btn('Start', () => beginFocus(data.settings.focus.minutes || 25, current ? { activity: 'content', projectId: current.video.id, taskId: current.task.id, stage: stageToTime[current.stage.id] } : { activity: 'content' }), 'primary'))
    ]);
  const now = panel('Next task',
    current ? [el('h3', {}, current.video.title), taskLine(current),
      el('div', { class: 'row' }, btn('Add to Top Three', () => toggleTop(current.task.id), 'sm'), btn('Skip for now', () => { skipped.add(current.task.id); render(); }, 'sm'),
        btn('Break down task', () => breakDown(current.video, current.stage.id), 'sm'), btn('Open project', () => openVideo(current.video.id), 'sm'))] : empty(rec.rest || 'No open tasks.'));
  const head = pageHeader('Focus', btn(light ? 'Show everything' : 'Light Focus', () => { data.settings.focus.light = !light; commit(); }),
    btn(ui.clean ? 'Exit distraction-free' : 'Distraction-free view', () => { ui.clean = !ui.clean; render(); }), btn('Adjust My Plan', adjustPlan, 'primary'));
  if (light || ui.clean) return [head, el('div', { class: 'stack narrow' }, rec.rest && el('p', {}, rec.rest), now, timer)];
  return [head, el('div', { class: 'stack' },
    rec.rest && el('div', { class: 'panel' }, rec.rest),
    el('div', { class: 'stats' },
      el('div', { class: 'panel stat' }, el('b', {}, hours(rec.left || 0)), el('span', { class: 'muted small' }, 'Available today')),
      el('div', { class: 'panel stat' }, el('b', {}, energy ? `${energy}/5` : '—'), el('span', { class: 'muted small' }, 'Energy today (optional)'), el('div', {}, btn('Check in', checkinModal, 'sm'))),
      el('div', { class: 'panel stat' }, el('b', {}, String(rec.items.length)), el('span', { class: 'muted small' }, 'Projects with open tasks')),
      el('div', { class: 'panel stat' }, resume ? [el('span', {}, resume.title), el('div', {}, btn('Resume where you left off', () => openVideo(resume.id), 'sm'))] : el('span', { class: 'muted small' }, 'Nothing to resume yet'))),
    topPanel(), now, timer,
    panel('Other suggestions (Digital Manager)', el('p', { class: 'muted small' }, 'Ordered by deadline, priority and energy. Take or leave them.'),
      items.slice(1, 8).map((x) => el('div', { class: 'row' }, el('div', { class: 'grow' }, taskLine(x)), btn('Top Three', () => toggleTop(x.task.id), 'sm'), btn('Skip', () => { skipped.add(x.task.id); render(); }, 'sm'))),
      skipped.size > 0 && el('div', {}, btn('Show skipped again', () => { skipped.clear(); render(); }, 'sm'))))];
}
