'use strict';
/* Small form and chart helpers shared by the 2.0 screens. */
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIME_STAGES = [['research', 'Research'], ['script', 'Scriptwriting'], ['recording', 'Recording'], ['editing', 'Editing'], ['finalization', 'Finalization'], ['shorts', 'Shorts'], ['prep', 'Stream preparation'], ['admin', 'Administration']];
const stageName = (id) => (TIME_STAGES.find((s) => s[0] === id) || [id, id])[1];
const today = () => iso(new Date());
const hours = (n) => `${Engine.round(n)}h`;
const videoById = (id) => data.videos.find((v) => v.id === id);
const videoTitle = (id) => (videoById(id) ? videoById(id).title : '—');

const field = (label, node, help) => el('label', { class: 'field', title: help || false }, label, node, help && el('span', { class: 'small muted' }, help));
const panel = (title, ...children) => el('section', { class: 'panel stack' }, title && el('h2', {}, title), children);
const empty = (text) => el('div', { class: 'empty' }, text);
const pageHeader = (title, ...actions) => el('header', {}, el('h1', {}, title), el('div', { class: 'row' }, actions));
const tabs = (key, list) => el('div', { class: 'row' }, list.map(([id, label]) => btn(label, () => { ui[key] = id; render(); }, ui[key] === id ? 'on' : '')));
const options = (list) => list.map((x) => (Array.isArray(x) ? el('option', { value: x[0] }, x[1]) : el('option', { value: x }, x)));
const input = (type, value, extra = {}) => el('input', { type, value, ...extra });
const select = (value, list, extra = {}) => el('select', { value, ...extra }, options(list));
const check = (label, checked, onchange) => el('label', { class: 'row' }, el('input', { type: 'checkbox', checked, onchange }), label);
const removeBtn = (label, onclick) => el('button', { type: 'button', class: 'x', 'aria-label': label, title: label, onclick }, '✕');

// Inputs that write straight into an object and save.
const num = (obj, key, extra = {}) => input('number', obj[key] || 0, { min: 0, step: 'any', ...extra, onchange: (e) => { obj[key] = Math.max(0, Number(e.target.value) || 0); commit(); } });
const txt = (obj, key, extra = {}) => input('text', obj[key] || '', { ...extra, onchange: (e) => { obj[key] = e.target.value.trim(); commit(); } });
const clock = (obj, key) => input('time', obj[key], { onchange: (e) => { if (e.target.value) { obj[key] = e.target.value; commit(); } } });
const pick = (obj, key, list, after) => select(obj[key], list, { onchange: (e) => { obj[key] = e.target.value; if (after) after(); commit(); } });
const tick = (label, obj, key) => check(label, !!obj[key], (e) => { obj[key] = e.target.checked; commit(); });

// A modal form described by a list of fields. Returns values through onSave.
function formModal(title, spec, onSave, confirm = 'Save') {
  const nodes = {};
  const body = el('div', { class: 'stack' }, spec.map((f) => {
    if (f.type === 'select') nodes[f.key] = select(f.value ?? '', f.options);
    else if (f.type === 'textarea') nodes[f.key] = el('textarea', { value: f.value || '' });
    else if (f.type === 'checkbox') { nodes[f.key] = input('checkbox', 'on', { checked: !!f.value }); return el('label', { class: 'row' }, nodes[f.key], f.label); }
    else if (f.type === 'days') {
      const boxes = DAY_NAMES.map((d, i) => input('checkbox', String(i), { checked: (f.value || []).includes(i) }));
      nodes[f.key] = boxes;
      return el('div', { class: 'field' }, f.label, el('div', { class: 'row' }, boxes.map((b, i) => el('label', { class: 'row' }, b, DAY_NAMES[i].slice(0, 3)))));
    } else nodes[f.key] = input(f.type || 'text', f.value ?? '', { min: f.type === 'number' ? 0 : false, step: f.type === 'number' ? 'any' : false });
    return field(f.label, nodes[f.key], f.help);
  }));
  modal(title, body, confirm, () => {
    const out = {};
    for (const f of spec) {
      const n = nodes[f.key];
      if (f.type === 'checkbox') out[f.key] = n.checked;
      else if (f.type === 'days') out[f.key] = n.flatMap((b, i) => (b.checked ? [i] : []));
      else if (f.type === 'number') out[f.key] = Math.max(0, Number(n.value) || 0);
      else out[f.key] = n.value.trim();
      if (f.required && !out[f.key]) { toast(`${f.label} is required.`, 'error'); return false; }
    }
    return onSave(out);
  });
}

// ---------- charts ----------
function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}
const SERIES = [['live', 'Livestream', 'c1'], ['production', 'Production', 'c2'], ['prep', 'Stream prep', 'c3'], ['admin', 'Administration', 'c4']];
// rows: [{label, values: {key: number}}]; kind: 'bar' (stacked) or 'line'.
function chart(rows, series, { kind = 'bar', limit = 0, unit = 'h' } = {}) {
  if (!rows.length) return empty('No data for this range.');
  const W = 800; const H = 240; const L = 44; const B = 24;
  const totals = rows.map((r) => (kind === 'bar' ? series.reduce((a, s) => a + (r.values[s[0]] || 0), 0) : Math.max(0, ...series.map((s) => r.values[s[0]] || 0))));
  const max = Math.max(1, limit, ...totals) * 1.1;
  const y = (v) => H - B - (v / max) * (H - B - 8);
  const step = (W - L) / rows.length;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Chart' });
  for (let i = 0; i <= 4; i += 1) {
    const v = (max / 4) * i;
    root.append(svg('line', { x1: L, x2: W, y1: y(v), y2: y(v), class: 'axis' }), svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, `${v >= 1000 ? `${Math.round(v / 1000)}k` : Math.round(v)}${unit}`));
  }
  const every = Math.ceil(rows.length / 10);
  rows.forEach((r, i) => { if (i % every === 0) root.append(svg('text', { x: L + step * i + step / 2, y: H - 6, 'text-anchor': 'middle' }, r.label)); });
  if (kind === 'bar') {
    rows.forEach((r, i) => {
      let base = 0;
      for (const [key, name, cls] of series) {
        const v = r.values[key] || 0;
        if (!v) continue;
        root.append(svg('rect', { x: L + step * i + step * 0.15, width: step * 0.7, y: y(base + v), height: Math.max(0, y(base) - y(base + v)), class: cls }, svg('title', {}, `${r.label} · ${name}: ${Engine.round(v)}${unit}`)));
        base += v;
      }
    });
  } else {
    for (const [key, name, cls] of series) {
      const pts = rows.map((r, i) => [L + step * i + step / 2, y(r.values[key] || 0), r]);
      root.append(svg('polyline', { points: pts.map((p) => `${p[0]},${p[1]}`).join(' '), class: `line ${cls}` }));
      for (const [px, py, r] of pts) root.append(svg('circle', { cx: px, cy: py, r: 3, class: cls }, svg('title', {}, `${r.label} · ${name}: ${Engine.round(r.values[key] || 0)}${unit}`)));
    }
  }
  if (limit) root.append(svg('line', { x1: L, x2: W, y1: y(limit), y2: y(limit), class: 'limit' }));
  return el('div', {}, root, el('div', { class: 'row small muted' }, series.map(([, name, cls]) => el('span', { class: 'row' }, el('i', { class: `key ${cls}` }), name)), limit ? el('span', {}, `- - your limit: ${limit}${unit}`) : null));
}
