'use strict';
/* All user text is inserted with textContent / .value, never innerHTML. */

const $ = (sel) => document.querySelector(sel);
const STATUS = { ontrack: 'On Track', soon: 'Due Soon', overdue: 'Overdue', none: 'No date', published: 'Published' };
const PRIORITIES = ['High', 'Medium', 'Low'];
const FORMATS = ['Long-form', 'Short', 'Tutorial', 'Vlog', 'Review', 'Livestream', 'Devlog'];

let data;
let meta;
const ui = {
  view: 'dashboard', mode: 'board', calMode: 'month', cursor: new Date(),
  openId: null, closedStages: new Set(), search: '', priority: '', pipeSearch: '',
  streamTab: 'calendar', workTab: 'history', stratTab: 'dashboard', range: '28', from: '', to: '',
  section: 'General', skipped: new Set(), clean: false, filter: { format: '', niche: '', channel: '', status: '', since: '' }
};

// ---------- helpers ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (key === 'value' || key === 'checked' || key === 'open') continue;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  // Set after children so <select> values apply.
  for (const key of ['value', 'checked', 'open']) if (key in props) node[key] = props[key];
  return node;
}
const btn = (label, onclick, cls = '', extra = {}) => el('button', { type: 'button', class: `btn ${cls}`, onclick, ...extra }, label);
const uid = () => crypto.randomUUID();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysUntil = (s) => Math.round((fromIso(s) - fromIso(iso(new Date()))) / 86400000);
const niceDate = (s) => fromIso(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const relative = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`);
const baseName = (p) => p.replace(/^"|"$/g, '').split(/[\\/]/).filter(Boolean).pop() || p;
const parseTags = (s) => [...new Set(s.split(',').map((t) => t.trim()).filter(Boolean))];

function toast(message, type = '') {
  const t = el('div', { class: `toast ${type}` }, message);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), type === 'error' ? 7000 : 3000);
}

// ---------- saving ----------
let saveTimer = null;
async function persist() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const res = await window.planner.save(data);
  if (!res.ok) toast(`Could not save: ${res.error}`, 'error');
}
const persistSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(persist, 300); };
window.addEventListener('beforeunload', () => { if (saveTimer) window.planner.flush(data); });
const commit = () => { persist(); render(); };

// ---------- status & progress ----------
function dateStatus(date, done) {
  if (done) return 'published';
  if (!date) return 'none';
  const n = daysUntil(date);
  return n < 0 ? 'overdue' : n <= data.settings.dueSoonDays ? 'soon' : 'ontrack';
}
// A video is as urgent as its most urgent open date (publish or milestone).
function videoStatus(v) {
  if (v.publishedAt) return 'published';
  const open = [v.publishDate, ...v.milestones.filter((m) => !m.done).map((m) => m.date)].filter(Boolean);
  if (!open.length) return 'none';
  return dateStatus(open.sort()[0], false);
}
const badge = (status) => el('span', { class: `badge s-${status}` }, STATUS[status]);
function progress(v) {
  const tasks = v.stages.flatMap((s) => s.tasks);
  const done = tasks.filter((t) => t.done).length;
  return { done, total: tasks.length, pct: tasks.length ? Math.round((done / tasks.length) * 100) : 0 };
}
const currentStage = (v) => (v.publishedAt ? 'published' : (v.stages.find((s) => s.tasks.some((t) => !t.done)) || { id: 'ready' }).id);
const bar = (v) => {
  const p = progress(v);
  return el('div', {},
    el('div', { class: 'spread small muted' }, el('span', {}, `${p.done}/${p.total} tasks`), el('span', {}, `${p.pct}%`)),
    el('progress', { max: 100, value: p.pct }));
};

// ---------- modals ----------
function modal(title, content, confirmLabel, onConfirm, danger = false) {
  const close = () => { $('#modal-root').replaceChildren(); };
  const form = el('form', {
    class: 'modal',
    onsubmit: (e) => { e.preventDefault(); if (onConfirm() !== false) close(); }
  },
  el('h2', {}, title), content,
  el('div', { class: 'actions' }, btn('Cancel', close), el('button', { type: 'submit', class: `btn ${danger ? 'danger' : 'primary'}` }, confirmLabel)));
  $('#modal-root').replaceChildren(el('div', { class: 'modal-bg' }, form));
  (form.querySelector('input, textarea') || form.querySelector('[type=submit]')).focus();
}
const confirmDelete = (what, action) => modal('Please confirm', el('p', {}, what), 'Delete', action, true);

function ideaForm(title, initial, onSave) {
  const f = {
    title: el('input', { type: 'text', required: true, maxlength: 300, value: initial.title || '' }),
    concept: el('textarea', { value: initial.concept || '' }),
    category: el('input', { type: 'text', list: 'formats', value: initial.category || '' }),
    priority: el('select', { value: initial.priority || 'Medium' }, PRIORITIES.map((p) => el('option', {}, p))),
    tags: el('input', { type: 'text', value: (initial.tags || []).join(', ') })
  };
  const field = (label, node) => el('label', { class: 'field' }, label, node);
  modal(title, el('div', { class: 'stack' },
    field('Title', f.title), field('Core concept / hook', f.concept), field('Category / format', f.category),
    field('Priority', f.priority), field('Tags (comma separated)', f.tags),
    el('datalist', { id: 'formats' }, [...new Set([...data.settings.creator.categories, ...FORMATS])].map((x) => el('option', { value: x })))),
  'Save', () => {
    if (!f.title.value.trim()) return false;
    onSave({
      title: f.title.value.trim(), concept: f.concept.value.trim(), category: f.category.value.trim(),
      priority: f.priority.value, tags: parseTags(f.tags.value)
    });
  });
}

// ---------- videos ----------
function createVideo(fields) {
  const video = {
    ...fields, id: uid(), createdAt: new Date().toISOString(),
    publishDate: '', publishedAt: '', notes: '', milestones: [], scripts: [],
    presetId: '', finishedMinutes: 0, estimate: { method: '', hours: 0, perMinute: 0, stages: {} },
    sourceType: '', sourceId: '', clips: '', youtubeUrl: '', goal: { views: 0, date: '' },
    nicheId: fields.nicheId || '', channelId: fields.channelId || '', status: fields.status || '',
    stages: data.settings.template.map((s) => ({
      id: s.id, name: s.name, tasks: s.tasks.map((title) => ({ id: uid(), title, done: false }))
    }))
  };
  data.videos.push(video);
  return video;
}
function promote(idea) {
  const { id: _old, createdAt: _created, ...fields } = idea;
  createVideo(fields);
  data.ideas = data.ideas.filter((i) => i.id !== idea.id);
  commit();
  toast(`"${idea.title}" moved to the Production Pipeline`);
}
const openVideo = (videoId) => { ui.openId = videoId; data.lastVideoId = videoId; persistSoon(); ui.closedStages.clear(); renderDrawer(); };
async function openPrompter(videoId, scriptId) {
  await persist();
  const res = await window.planner.openPrompter(videoId, scriptId);
  if (!res.ok) toast(res.error, 'error');
}
const closeDrawer = () => { ui.openId = null; render(); };

// ---------- scripts ----------
function addScript(video, raw, label = '') {
  const target = raw.trim().replace(/^"(.*)"$/, '$1'); // Windows "Copy as path" adds quotes
  if (!target) return;
  const isUrl = /^https?:\/\//i.test(target);
  if (!isUrl && !/^([a-z]:[\\/]|\\\\|\/|file:\/\/)/i.test(target)) {
    toast('Enter a full file path or an http(s) link.', 'error');
    return;
  }
  video.scripts.push({
    id: uid(), type: isUrl ? 'url' : 'file', target,
    label: label || (isUrl ? target : baseName(target)), addedAt: new Date().toISOString()
  });
  commit();
}
async function pickScript(video) {
  const file = await window.planner.pickScript();
  if (file) addScript(video, file);
}
async function openScript(script) {
  const res = await window.planner.openScript(script.target);
  if (!res.ok) toast(res.error, 'error');
}
function scriptRow(video, script, showVideo) {
  return el('div', { class: 'task' },
    el('span', {}, script.type === 'url' ? '🔗' : '📄'),
    el('div', { class: 'grow' },
      el('button', { type: 'button', class: 'link', title: 'Open in default program', onclick: () => openScript(script) }, script.label),
      el('div', { class: 'small muted' }, showVideo ? `${video.title} · ${script.target}` : script.target)),
    script.type === 'file' && btn('Teleprompter', () => openPrompter(video.id, script.id), 'sm primary'),
    script.type === 'file' && btn('Folder', async () => {
      const res = await window.planner.revealScript(script.target);
      if (!res.ok) toast(res.error, 'error');
    }, 'sm'),
    btn('Unlink', () => { video.scripts = video.scripts.filter((s) => s.id !== script.id); commit(); }, 'sm danger'));
}
function scriptAdder(getVideo) {
  const input = el('input', { type: 'text', class: 'grow', placeholder: 'Or paste a file path / URL' });
  const add = () => { const v = getVideo(); if (v) addScript(v, input.value); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  return el('div', { class: 'row' },
    btn('Browse…', () => { const v = getVideo(); if (v) pickScript(v); }, 'primary'), input, btn('Link', add));
}

// ---------- calendar (shared by the dashboard and Stream Planner) ----------
function calendar(getEvents, onAdd) {
  const month = ui.calMode === 'month';
  const single = ui.calMode === 'day';
  const offset = data.settings.weekStartsMonday ? 1 : 0;
  const anchor = month ? new Date(ui.cursor.getFullYear(), ui.cursor.getMonth(), 1) : ui.cursor;
  const lead = single ? 0 : (anchor.getDay() - offset + 7) % 7;
  const start = addDays(anchor, -lead);
  const days = month ? Math.ceil((lead + new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate()) / 7) * 7 : single ? 1 : 7;
  const title = month
    ? anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : single ? niceDate(iso(start)) : `${niceDate(iso(start))} – ${niceDate(iso(addDays(start, 6)))}`;
  const step = (dir) => {
    ui.cursor = month ? new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1) : addDays(anchor, dir * (single ? 1 : 7));
    render();
  };
  const all = getEvents(iso(start), iso(addDays(start, days - 1)));
  const grid = el('div', { class: `cal ${ui.calMode}` },
    Array.from({ length: single ? 1 : 7 }, (_, i) => el('div', { class: 'dow' }, addDays(start, i).toLocaleDateString(undefined, { weekday: 'short' }))),
    Array.from({ length: days }, (_, i) => {
      const d = addDays(start, i);
      const key = iso(d);
      const prot = Engine.protection(data, key);
      const cls = ['cell', month && d.getMonth() !== anchor.getMonth() && 'other', key === iso(new Date()) && 'today', prot.level && 'rest'].filter(Boolean).join(' ');
      return el('div', { class: cls, title: prot.level ? prot.reasons.join(', ') : false },
        el('div', { class: 'num spread' }, el('span', {}, String(d.getDate()), prot.level && ' · rest'),
          onAdd && el('button', { type: 'button', class: 'x add', 'aria-label': `Add on ${key}`, onclick: () => onAdd(key) }, '+')),
        all.filter((e) => e.date === key).map((e) => el('button', {
          type: 'button', class: `event s-${e.status}`, title: e.label, onclick: e.onclick
        }, e.label)));
    }));
  const setMode = (m) => { ui.calMode = m; render(); };
  return el('section', { class: 'panel' },
    el('div', { class: 'spread' },
      el('h2', {}, title),
      el('div', { class: 'row' },
        btn('Month', () => setMode('month'), `sm ${month ? 'on' : ''}`),
        btn('Week', () => setMode('week'), `sm ${ui.calMode === 'week' ? 'on' : ''}`),
        btn('Day', () => setMode('day'), `sm ${single ? 'on' : ''}`),
        btn('‹', () => step(-1), 'sm', { 'aria-label': 'Previous' }),
        btn('Today', () => { ui.cursor = new Date(); render(); }, 'sm'),
        btn('›', () => step(1), 'sm', { 'aria-label': 'Next' }))),
    grid);
}

// ---------- ideas ----------
function ideaCards() {
  const q = ui.search.toLowerCase();
  const list = data.ideas
    .filter((i) => !ui.priority || i.priority === ui.priority)
    .filter((i) => [i.title, i.concept, i.category, ...i.tags].join(' ').toLowerCase().includes(q))
    .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || b.createdAt.localeCompare(a.createdAt));
  if (!list.length) return el('div', { class: 'empty' }, data.ideas.length ? 'No ideas match.' : 'Your vault is empty. Type an idea above and press Enter.');
  return el('div', { class: 'grid' }, list.map((i) => el('article', { class: 'card' },
    el('div', { class: 'spread' }, el('span', { class: `badge p-${i.priority}` }, i.priority), el('span', { class: 'small muted' }, i.category)),
    el('h3', {}, i.title),
    el('p', { class: 'muted clamp grow' }, i.concept),
    el('div', { class: 'row' }, i.tags.map((t) => el('span', { class: 'tag' }, `#${t}`))),
    el('div', { class: 'row' },
      btn('Promote to Production', () => promote(i), 'primary sm'),
      btn('Edit', () => ideaForm('Edit idea', i, (f) => { Object.assign(i, f); commit(); }), 'sm'),
      btn('Delete', () => confirmDelete(`Delete the idea "${i.title}"?`, () => { data.ideas = data.ideas.filter((x) => x.id !== i.id); commit(); }), 'sm danger')))));
}
const addIdea = (fields) => {
  data.ideas.push({ concept: '', category: '', priority: 'Medium', tags: [], ...fields, id: uid(), createdAt: new Date().toISOString() });
  commit();
};
function ideasView() {
  const results = el('div', {}, ideaCards());
  const refresh = () => results.replaceChildren(ideaCards());
  const quick = el('input', {
    type: 'text', class: 'grow', id: 'quick', placeholder: 'Quick dump: type an idea and press Enter',
    onkeydown: (e) => {
      if (e.key === 'Enter' && e.target.value.trim()) { addIdea({ title: e.target.value.trim() }); $('#quick').focus(); }
    }
  });
  return [
    el('header', {}, el('h1', {}, 'Video Ideas'), btn('+ Detailed idea', () => ideaForm('New idea', {}, addIdea), 'primary')),
    el('div', { class: 'stack' },
      el('div', { class: 'row' }, quick),
      el('div', { class: 'row' },
        el('input', { type: 'search', class: 'grow', placeholder: 'Search title, concept, tags…', value: ui.search, oninput: (e) => { ui.search = e.target.value; refresh(); } }),
        el('select', { value: ui.priority, 'aria-label': 'Priority filter', onchange: (e) => { ui.priority = e.target.value; refresh(); } },
          el('option', { value: '' }, 'All priorities'), PRIORITIES.map((p) => el('option', {}, p)))),
      results)
  ];
}

// ---------- pipeline ----------
function videoCard(v) {
  return el('div', { class: 'card click', tabindex: 0, onclick: () => openVideo(v.id), onkeydown: (e) => { if (e.key === 'Enter') openVideo(v.id); } },
    el('div', { class: 'spread' }, badge(videoStatus(v)), el('span', { class: `badge p-${v.priority}` }, v.priority)),
    el('h3', {}, v.title),
    el('span', { class: 'small muted' }, v.publishDate ? `Publish ${niceDate(v.publishDate)}` : 'No publish date'),
    bar(v),
    v.scripts.length > 0 && el('button', {
      type: 'button', class: 'link small',
      onclick: (e) => { e.stopPropagation(); openScript(v.scripts[0]); }
    }, `📄 ${v.scripts[0].label}`));
}
function pipelineBody() {
  if (ui.mode === 'calendar') return productionCalendar();
  const videos = data.videos.filter((v) => v.title.toLowerCase().includes(ui.pipeSearch.toLowerCase()));
  if (ui.mode === 'scripts') {
    const rows = videos.flatMap((v) => v.scripts.map((s) => scriptRow(v, s, true)));
    const select = el('select', { 'aria-label': 'Video' }, data.videos.map((v) => el('option', { value: v.id }, v.title)));
    return el('div', { class: 'stack' },
      el('section', { class: 'panel stack' },
        el('h2', {}, 'Link a script'),
        data.videos.length
          ? [el('label', { class: 'field' }, 'To video', select), scriptAdder(() => data.videos.find((v) => v.id === select.value))]
          : el('p', { class: 'muted' }, 'Add a video to the pipeline first.')),
      el('section', { class: 'panel stack' }, el('h2', {}, 'Linked scripts'),
        rows.length ? rows : el('div', { class: 'empty' }, 'No scripts linked yet.')));
  }
  if (!videos.length) return el('div', { class: 'empty' }, data.videos.length ? 'No videos match.' : 'Nothing in production. Promote an idea or add a new video.');
  if (ui.mode === 'list') return el('div', { class: 'grid' }, videos.map(videoCard));
  const columns = [...data.settings.template.map((s) => [s.id, s.name]), ['ready', 'Ready to Publish'], ['published', 'Published']];
  return el('div', { class: 'board' }, columns.map(([key, name]) => {
    const inColumn = videos.filter((v) => currentStage(v) === key);
    return el('section', { class: 'column' },
      el('div', { class: 'spread' }, el('h3', {}, name), el('span', { class: 'tag' }, String(inColumn.length))),
      inColumn.map(videoCard));
  }));
}
const newVideo = () => ideaForm('New video', {}, (f) => { const v = createVideo(f); commit(); openVideo(v.id); });
function pipelineView() {
  const body = el('div', {}, pipelineBody());
  const mode = (key, label) => btn(label, () => { ui.mode = key; render(); }, ui.mode === key ? 'on' : '');
  return [
    el('header', {}, el('h1', {}, 'Production Pipeline'),
      el('div', { class: 'row' }, mode('board', 'Board'), mode('list', 'Cards'), mode('scripts', 'Scripts Manager'), mode('calendar', 'Calendar'), btn('+ New video', newVideo, 'primary'))),
    el('div', { class: 'stack' },
      el('input', { type: 'search', placeholder: 'Search videos…', value: ui.pipeSearch, oninput: (e) => { ui.pipeSearch = e.target.value; body.replaceChildren(pipelineBody()); } }),
      body)
  ];
}

// ---------- video drawer ----------
function productionSection_(v) {
  const e = Engine.estimate(data, v);
  const f = Engine.forecast(data, today()).find((x) => x.video.id === v.id);
  const presets = data.settings.production.presets;
  const e_ = v.estimate;
  const method = e.method;
  return el('section', { class: 'stack' }, el('h2', {}, 'Production estimate and time'),
    el('div', { class: 'row' },
      field('Format preset', select(v.presetId, [['', 'None'], ...presets.map((p) => [p.id, p.name])], { onchange: (x) => { v.presetId = x.target.value; commit(); } })),
      field('Method', select(e_.method, [['', 'From preset'], ['fixed', 'Fixed hours'], ['perMinute', 'Per finished minute'], ['stages', 'By stage'], ['manual', 'Manual total'], ['historical', 'My past average']], { onchange: (x) => { e_.method = x.target.value; commit(); } })),
      field('Finished length (min)', num(v, 'finishedMinutes')),
      (method === 'manual' || method === 'fixed') && field('Hours (0 = preset)', num(e_, 'hours')),
      method === 'perMinute' && field('Hours per minute (0 = preset)', num(e_, 'perMinute'))),
    method === 'stages' && el('div', { class: 'row' }, TIME_STAGES.slice(0, 6).map(([id, name]) => field(`${name} h`, num(e_.stages, id)))),
    el('p', {}, `Estimated ${e.total}h · worked ${e.actual}h (editing ${e.editing}h) · remaining ${e.remaining}h${e.over ? ' · over the estimate' : ''}`),
    f && el('p', { class: `badge ${{ green: 's-ontrack', yellow: 's-soon', red: 's-overdue', unknown: 's-none' }[f.risk]}` },
      f.risk === 'unknown' ? 'Add an estimate to see workload risk' : `${f.available}h available before release · ${f.shortfall ? `shortfall ${f.shortfall}h` : 'fits'}`),
    el('p', { class: 'small muted' }, `${v.publishDate ? `Release ${niceDate(v.publishDate)}` : 'No release date'}${f ? ` · ${f.available}h capacity before then` : ''}`),
    el('label', { class: 'row small' }, 'Remaining hours (0 = work it out)', num(v, 'remainingOverride', { class: 'mini' })),
    el('div', { class: 'row' },
      (() => { const stage = select('editing', TIME_STAGES, { 'aria-label': 'Stage' }); return [stage, tracking() && btn('Start Work', () => startWork({ activity: 'content', projectId: v.id, stage: stage.value }), 'sm primary')]; })(),
      btn('Plan a session', () => editEvent(null, { type: 'production', projectId: v.id, title: v.title }), 'sm'),
      btn('Add time manually', () => editTimeLog(null, v.id), 'sm')));
}
function linkSection(v) {
  const g = v.goal;
  return el('section', { class: 'stack' }, el('h2', {}, 'Strategy and publishing links'),
    el('div', { class: 'row' },
      field('Niche', pick(v, 'nicheId', [['', 'None'], ...data.niches.map((n) => [n.id, n.name])])),
      field('Channel', pick(v, 'channelId', [['', 'None'], ...data.channels.map((c) => [c.id, c.name])])),
      field('Workflow status', pick(v, 'status', [['', 'Automatic'], ...data.settings.strategy.statuses]))),
    el('div', { class: 'row' },
      field('Repurposed from', pick(v, 'sourceType', [['', 'Original'], ['Livestream', 'Livestream'], ['Long-form video', 'Long-form video'], ['Existing footage', 'Existing footage']])),
      v.sourceType && field('Source project', pick(v, 'sourceId', [['', 'None'], ...data.videos.filter((x) => x.id !== v.id).map((x) => [x.id, x.title])])),
      v.sourceType && field('Clip timestamps', txt(v, 'clips', { placeholder: '1:02:10-1:03:00' }))),
    field('YouTube link', input('text', v.youtubeUrl, { placeholder: 'https://youtu.be/…', onchange: (x) => { const url = x.target.value.trim(); if (url && !Engine.youtubeId(url)) { toast('That is not a YouTube video link.', 'error'); x.target.value = v.youtubeUrl; return; } v.youtubeUrl = url; commit(); } })),
    el('div', { class: 'row' }, field('View goal (optional)', num(g, 'views')), field('Goal date', input('date', g.date, { onchange: (x) => { g.date = x.target.value; commit(); } }))));
}
function taskRow(v, stage, t) {
  return el('div', {}, el('div', { class: `task ${stage.id === 'prepost' ? 'nested' : ''} ${t.done ? 'done' : ''}` },
    el('input', { type: 'checkbox', checked: t.done, id: `c-${t.id}`, onchange: (e) => { t.done = e.target.checked; commit(); $(`#c-${CSS.escape(t.id)}`)?.focus(); } }),
    el('label', { class: 'grow', for: `c-${t.id}` }, el('span', {}, t.title)),
    el('button', { type: 'button', class: 'x', 'aria-label': `Remove ${t.title}`, onclick: () => { stage.tasks = stage.tasks.filter((x) => x.id !== t.id); commit(); } }, '✕')), taskTime(v, stage, t));
}
function stageBlock(v, stage, index) {
  const done = stage.tasks.filter((t) => t.done).length;
  const inputId = `add-${stage.id}`;
  const add = () => {
    const title = $(`#${inputId}`).value.trim();
    if (!title) return;
    stage.tasks.push({ id: uid(), title, done: false });
    commit();
    $(`#${inputId}`).focus();
  };
  const details = el('details', { class: 'stage', open: !ui.closedStages.has(stage.id) },
    el('summary', {}, `Stage ${index + 1}: ${stage.name} (${done}/${stage.tasks.length})`),
    el('div', { class: 'body' },
      stage.tasks.map((t) => taskRow(v, stage, t)),
      el('div', { class: 'row' },
        el('input', { type: 'text', class: 'grow', id: inputId, placeholder: 'Add a sub-task…', onkeydown: (e) => { if (e.key === 'Enter') add(); } }),
        btn('Add', add, 'sm'), btn('Break down', () => breakDown(v, stage.id), 'sm'))));
  details.addEventListener('toggle', () => ui.closedStages[details.open ? 'delete' : 'add'](stage.id));
  return details;
}
function drawerContent(v) {
  const mTitle = el('input', { type: 'text', class: 'grow', placeholder: 'Milestone (e.g. Script locked)' });
  const mDate = el('input', { type: 'date', 'aria-label': 'Milestone date' });
  const field = (label, node) => el('label', { class: 'field grow' }, label, node);
  const set = (key) => (e) => { v[key] = e.target.value; persistSoon(); };
  return [
    el('div', { class: 'spread' }, el('div', { class: 'row' }, badge(videoStatus(v)), v.category && el('span', { class: 'tag' }, v.category)), btn('Close', closeDrawer, 'sm')),
    el('input', { type: 'text', class: 'title', 'aria-label': 'Title', value: v.title, maxlength: 300, oninput: set('title') }),
    el('textarea', { 'aria-label': 'Concept', placeholder: 'Core concept / hook', value: v.concept, oninput: set('concept') }),
    bar(v),
    el('div', { class: 'row' },
      field('Publish date', el('input', { type: 'date', value: v.publishDate, onchange: (e) => { v.publishDate = e.target.value; commit(); } })),
      field('Priority', el('select', { value: v.priority, onchange: (e) => { v.priority = e.target.value; commit(); } }, PRIORITIES.map((p) => el('option', {}, p)))),
      field('Category / format', el('input', { type: 'text', value: v.category, oninput: set('category') }))),
    field('Tags (comma separated)', el('input', { type: 'text', value: v.tags.join(', '), onchange: (e) => { v.tags = parseTags(e.target.value); commit(); } })),
    productionSection_(v),
    el('section', { class: 'stack' },
      el('h2', {}, 'Milestones'),
      v.milestones.map((m) => el('div', { class: `task ${m.done ? 'done' : ''}` },
        el('input', { type: 'checkbox', checked: m.done, 'aria-label': 'Done', onchange: (e) => { m.done = e.target.checked; commit(); } }),
        el('span', { class: 'grow' }, m.title),
        badge(dateStatus(m.date, m.done)),
        el('input', { type: 'date', value: m.date, 'aria-label': 'Date', onchange: (e) => { m.date = e.target.value; commit(); } }),
        el('button', { type: 'button', class: 'x', 'aria-label': 'Remove milestone', onclick: () => { v.milestones = v.milestones.filter((x) => x.id !== m.id); commit(); } }, '✕'))),
      el('div', { class: 'row' }, mTitle, mDate, btn('Add', () => {
        if (!mTitle.value.trim() || !mDate.value) { toast('A milestone needs a name and a date.', 'error'); return; }
        v.milestones.push({ id: uid(), title: mTitle.value.trim(), date: mDate.value, done: false });
        commit();
      }, 'sm'))),
    el('section', { class: 'stack' }, el('h2', {}, 'Checklist'), v.stages.map((s, i) => stageBlock(v, s, i))),
    linkSection(v),
    el('section', { class: 'stack' }, el('h2', {}, 'Script attachment'),
      v.scripts.map((s) => scriptRow(v, s, false)), scriptAdder(() => v)),
    el('section', { class: 'stack' }, el('h2', {}, 'Production notes'),
      el('textarea', { placeholder: 'Quick notes…', 'aria-label': 'Production notes', value: v.notes, oninput: set('notes') })),
    el('div', { class: 'spread' },
      v.publishedAt
        ? btn('Unmark as published', () => { v.publishedAt = ''; commit(); })
        : btn('Mark as published', () => { v.publishedAt = new Date().toISOString(); commit(); }, 'primary'),
      btn('Delete video', () => confirmDelete(`Delete "${v.title}" and its checklist? Linked script files stay on your PC.`, () => {
        data.videos = data.videos.filter((x) => x.id !== v.id);
        ui.openId = null;
        commit();
      }), 'danger'))
  ];
}
function renderDrawer() {
  const root = $('#drawer-root');
  const v = data.videos.find((x) => x.id === ui.openId);
  if (!v) { root.replaceChildren(); return; }
  const scroll = root.querySelector('.drawer')?.scrollTop || 0;
  const drawer = el('div', { class: 'drawer', role: 'dialog', 'aria-label': 'Video details' }, drawerContent(v));
  root.replaceChildren(el('div', { class: 'overlay', onmousedown: (e) => { if (e.target === e.currentTarget) closeDrawer(); } }, drawer));
  drawer.scrollTop = scroll;
}

// ---------- shell ----------
function render() {
  const views = { dashboard: dashboardView, ideas: ideasView, pipeline: pipelineView, streams: streamsView, personal: personalView, focus: focusView, strategy: strategyView, analytics: analyticsView, history: historyView, whatsnew: whatsNewView, settings: settingsView };
  document.body.classList.toggle('clean', ui.clean && ui.view === 'focus');
  const main = $('#view');
  const scroll = main.dataset.view === ui.view ? main.scrollTop : 0;
  const boardScroll = main.querySelector('.board')?.scrollLeft || 0;
  main.dataset.view = ui.view;
  main.replaceChildren(...views[ui.view]().filter(Boolean));
  main.scrollTop = scroll;
  const board = main.querySelector('.board');
  if (board) board.scrollLeft = boardScroll;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === ui.view));
  updateNewDot();
  renderDrawer();
  renderWorkBar();
}

document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
  ui.view = b.dataset.view;
  ui.openId = null;
  ui.clean = false;
  render();
}));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('#modal-root').firstChild) $('#modal-root').replaceChildren();
  else if (ui.openId) closeDrawer();
});
// Refresh statuses after midnight or when returning to the app.
window.addEventListener('focus', () => {
  const busy = document.activeElement?.matches('input, textarea, select') || $('#modal-root').firstChild;
  if (data && !busy) render();
});

(async function start() {
  meta = await window.planner.load();
  data = meta.data;
  applyTheme();
  render();
  if (meta.warning) toast(meta.warning, /upgraded/.test(meta.warning) ? '' : 'error');
  if (!data.settings.onboarded && !data.videos.length && !data.ideas.length) onboarding(0);
  window.planner.onTeleprompterSettings((v) => { data.settings.teleprompter = v; });
  window.planner.onWorkChanged((sessions) => {
    applySessions(sessions);
    if (!document.activeElement?.matches('input, textarea, select') && !$('#modal-root').firstChild) render(); else renderWorkBar();
    if (activeSession()?.interrupted && !$('#modal-root').firstChild) recoveryModal();
  });
  window.planner.onReminder((text) => toast(text));
  window.planner.onControls(reminderModal);
  if (activeSession()?.interrupted && !$('#modal-root').firstChild) recoveryModal();
  refreshStats(true);
  // Break reminders for scheduled streams while the app is open.
  setInterval(() => {
    const s = data.settings.streaming;
    if (!s.reminders) return;
    const now = new Date();
    const minute = now.getHours() * 60 + now.getMinutes();
    for (const o of Engine.localOccurrences(data.streams, today(), today()).filter((x) => !x.cancelled && x.date === today())) {
      for (const b of Engine.breakPlan(data, o.start, o.end)) {
        if (Engine.mins(o.start) + b.at === minute) toast(`${b.type}: ${b.minutes} minutes (${o.item.title})`);
      }
    }
  }, 60000);
})();
