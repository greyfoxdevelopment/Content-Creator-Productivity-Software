'use strict';
const PERIODS = [['week', 'per week'], ['month', 'per month']];
function editNiche(n) {
  const x = n || {};
  formModal(n ? 'Edit niche' : 'New niche', [
    { key: 'name', label: 'Name', value: x.name, required: true }, { key: 'description', label: 'Description', type: 'textarea', value: x.description },
    { key: 'audience', label: 'Audience', value: x.audience }, { key: 'formats', label: 'Content formats it applies to', value: x.formats },
    { key: 'priority', label: 'Priority', type: 'select', options: ['High', 'Medium', 'Low'], value: x.priority || 'Medium' },
    { key: 'status', label: 'Status', type: 'select', options: ['Active', 'Testing', 'Paused'], value: x.status || 'Active' }
  ], (v) => { if (n) Object.assign(n, v); else data.niches.push({ ...v, id: uid() }); commit(); });
}
function editChannel(c) {
  const x = c || {};
  formModal(c ? 'Edit channel' : 'New channel strategy', [
    { key: 'name', label: 'Channel name', value: x.name, required: true }, { key: 'notes', label: 'Strategy notes', type: 'textarea', value: x.notes },
    { key: 'goalViews', label: 'Total views goal (optional)', type: 'number', value: x.goalViews }
  ], (v) => { if (c) Object.assign(c, v); else data.channels.push({ ...v, id: uid() }); commit(); });
}
function editCadence(c) {
  const x = c || {};
  formModal('Publishing goal', [
    { key: 'format', label: 'Category / format (blank = any; "Livestream" counts broadcasts)', value: x.format },
    { key: 'count', label: 'How many', type: 'number', value: x.count || 1, required: true },
    { key: 'period', label: 'Period', type: 'select', options: PERIODS, value: x.period || 'week' },
    { key: 'kind', label: 'Kind', type: 'select', options: ['Preferred', 'Contractual', 'Optional'], value: x.kind || 'Preferred' },
    { key: 'channelId', label: 'Channel', type: 'select', options: [['', 'Any'], ...data.channels.map((y) => [y.id, y.name])], value: x.channelId }
  ], (v) => { if (c) Object.assign(c, v); else data.cadence.push({ ...v, id: uid() }); commit(); });
}
function statusOf(v) {
  if (v.status) return v.status;
  if (v.publishedAt) return 'Published';
  const stage = v.stages.find((s) => s.tasks.some((t) => !t.done));
  if (!stage) return 'Scheduled';
  const started = v.stages[0].tasks.some((t) => t.done);
  return { scripting: started ? 'Script In Progress' : 'Research Candidate', recording: 'Recording', editing: 'Editing', finalization: 'Finalization', prepost: 'Finalization' }[stage.id];
}
function reviewModal() {
  const f = Engine.pipelineForecast(data, today());
  const goals = Engine.cadenceProgress(data, today()).map((c) => `${c.format || 'Any'}: ${c.done}/${c.count}`).join(', ') || 'none set';
  const note = el('textarea', { placeholder: 'Publishing goals, capacity, workload, recovery, estimates, strategy…' });
  const joy = select('', [['', 'Skip'], '1', '2', '3', '4', '5']);
  modal('Strategy review', el('div', { class: 'stack' },
    el('p', { class: 'small muted' }, `Goals: ${goals}. Ready: ${f.ready}. In production: ${f.inProduction}. Remaining work: ${f.remainingHours}h.`),
    field('Creative enjoyment (1–5)', joy), field('Notes', note)), 'Save review', () => {
    data.reviews.push({ id: uid(), date: today(), skipped: false, enjoyment: Number(joy.value) || 0, notes: note.value.trim() });
    commit();
  });
}
function reviewDue() {
  const s = data.settings.strategy;
  const every = { weekly: 7, biweekly: 14, monthly: 30, custom: s.reviewDays }[s.reviewFrequency];
  if (!every) return false;
  const last = data.reviews[data.reviews.length - 1];
  return !last || Engine.diffDays(last.date, today()) >= every;
}
function strategyView() {
  const t = today();
  const head = pageHeader('Content Strategy', tabs('stratTab', [['dashboard', 'Dashboard'], ['niches', 'Niches & channels'], ['cadence', 'Cadence'], ['backlog', 'Backlog'], ['repurpose', 'Repurposing'], ['reviews', 'Reviews']]));
  const progress = Engine.cadenceProgress(data, t);
  const goalList = () => (progress.length ? progress.map((c) => el('div', { class: 'spread' },
    el('span', {}, `${c.format || 'Any format'}: ${c.done} of ${c.count} ${c.period === 'week' ? 'this week' : 'this month'} · ${c.kind}`),
    el('div', { class: 'row' }, el('progress', { class: 'short', max: c.count || 1, value: Math.min(c.done, c.count) }), btn('Edit', () => editCadence(data.cadence.find((x) => x.id === c.id)), 'sm'), removeBtn('Delete', () => { data.cadence = data.cadence.filter((x) => x.id !== c.id); commit(); })))) : empty('No publishing goals set. That is fine.'));
  let body;
  if (ui.stratTab === 'niches') {
    body = [panel('Niches', data.niches.map((n) => el('div', { class: 'spread' }, el('span', {}, `${n.name} · ${n.priority} · ${n.status}${n.audience ? ` · for ${n.audience}` : ''}${n.formats ? ` · ${n.formats}` : ''}`), el('div', { class: 'row' }, btn('Edit', () => editNiche(n), 'sm'), removeBtn('Delete', () => confirmDelete(`Delete niche "${n.name}"?`, () => { data.niches = data.niches.filter((x) => x !== n); commit(); }))))), el('div', {}, btn('+ Niche', () => editNiche(null), 'primary'))),
      panel('Channel strategies', data.channels.map((c) => el('div', { class: 'spread' }, el('span', {}, `${c.name}${c.notes ? ` · ${c.notes}` : ''}`), el('div', { class: 'row' }, btn('Edit', () => editChannel(c), 'sm'), removeBtn('Delete', () => confirmDelete(`Delete channel "${c.name}"?`, () => { data.channels = data.channels.filter((x) => x !== c); commit(); }))))), el('div', {}, btn('+ Channel', () => editChannel(null), 'primary')))];
  } else if (ui.stratTab === 'cadence') {
    body = [panel('Publishing goals', goalList(), el('div', {}, btn('+ Goal', () => editCadence(null), 'primary')), el('p', { class: 'small muted' }, 'Missed goals are never carried forward.'))];
  } else if (ui.stratTab === 'backlog') {
    const statuses = data.settings.strategy.statuses;
    const rows = [...data.ideas.map((x) => ({ x, status: x.status || 'Idea', idea: true })), ...data.videos.map((x) => ({ x, status: statusOf(x) }))];
    body = [panel('Content backlog', el('p', { class: 'small muted' }, 'Status follows the checklist unless you choose one. A finished script is not a finished video.'),
      statuses.map((status) => {
        const inIt = rows.filter((r) => r.status === status);
        return inIt.length > 0 && el('div', { class: 'stack' }, el('h3', {}, `${status} (${inIt.length})`), inIt.map((r) => el('div', { class: 'spread' },
          el('span', {}, `${r.x.title}${r.idea ? ' · idea' : ''}`),
          el('div', { class: 'row' }, select(r.x.status, [['', 'Automatic'], ...statuses], { 'aria-label': 'Status', onchange: (e) => { r.x.status = e.target.value; commit(); } }), !r.idea && btn('Open', () => openVideo(r.x.id), 'sm')))));
      }), !rows.length && empty('No content yet.'))];
  } else if (ui.stratTab === 'repurpose') {
    const list = data.videos.filter((v) => v.sourceType);
    body = [panel('Clips, Shorts and highlights', list.length ? list.map((v) => { const e = Engine.estimate(data, v); return el('div', { class: 'spread' },
      el('span', {}, `${v.title} ← ${v.sourceId ? videoTitle(v.sourceId) : v.sourceType}${v.clips ? ` @ ${v.clips}` : ''} · ${statusOf(v)} · editing ${e.editing}h of ${e.total}h estimated${v.publishDate ? ` · ${niceDate(v.publishDate)}` : ''}`), btn('Open', () => openVideo(v.id), 'sm')); }) : empty('Set "Repurposed from" inside a project to track it here.'),
      el('p', { class: 'small muted' }, 'Clip time is logged on the clip only, so source time is never counted twice.'))];
  } else if (ui.stratTab === 'reviews') {
    body = [panel('Strategy reviews', field('How often', pick(data.settings.strategy, 'reviewFrequency', [['off', 'Off'], ['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly'], ['custom', 'Custom']])),
      data.settings.strategy.reviewFrequency === 'custom' && field('Days between reviews', num(data.settings.strategy, 'reviewDays', { min: 1 })),
      el('div', { class: 'row' }, btn('Start review', reviewModal, 'primary'), reviewDue() && btn('Skip this one', () => { data.reviews.push({ id: uid(), date: t, skipped: true, enjoyment: 0, notes: '' }); commit(); })),
      [...data.reviews].reverse().map((r) => el('div', { class: 'card' }, el('b', {}, `${niceDate(r.date)}${r.skipped ? ' · skipped' : ''}`), r.enjoyment > 0 && el('span', {}, `Enjoyment ${r.enjoyment}/5`), r.notes && el('span', { class: 'clamp' }, r.notes))))];
  } else {
    const f = Engine.pipelineForecast(data, t);
    const risks = Engine.forecast(data, t);
    body = [el('div', { class: 'stats' }, [['Ready to publish', f.ready], ['In production', f.inProduction], ['Scheduled releases', f.scheduled], ['Raw ideas', f.ideas]].map(([l, v]) => el('div', { class: 'panel stat' }, el('b', {}, String(v)), el('span', { class: 'muted small' }, l)))),
      reviewDue() && el('div', { class: 'panel' }, 'A strategy review is due. ', btn('Review now', reviewModal, 'sm')),
      panel('Strategy health', goalList()),
      panel('Pipeline forecast',
        el('p', {}, f.coverageWeeks === null ? 'Add publishing goals to estimate coverage.' : `Finished content covers about ${f.coverageWeeks} week(s). Ideas are not counted as coverage.`),
        el('p', {}, `Estimated production work outstanding: ${f.remainingHours}h.`),
        f.conflicts.map((c) => el('p', { class: 'badge s-soon' }, c)),
        risks.map((r) => el('div', { class: 'spread' }, el('span', {}, `${r.video.title} · ${niceDate(r.video.publishDate)} · ${r.needed}h needed, ${r.available}h available`), el('span', { class: `badge ${{ green: 's-ontrack', yellow: 's-soon', red: 's-overdue', unknown: 's-none' }[r.risk]}` }, r.risk === 'unknown' ? 'No estimate' : r.risk))))];
  }
  return [head, el('div', { class: 'stack' }, body)];
}
