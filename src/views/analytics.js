'use strict';
/* Optional YouTube statistics. Public data through the official API; nothing is scraped. */
let refreshing = false;
async function refreshStats(silent) {
  if (refreshing || !data.settings.analytics.enabled) return;
  const linked = data.videos.map((v) => [v, Engine.youtubeId(v.youtubeUrl)]).filter((x) => x[1]);
  if (!linked.length) { if (!silent) toast('Link a YouTube video inside a project first.'); return; }
  refreshing = true;
  const res = await window.planner.fetchStats(linked.map((x) => x[1]));
  refreshing = false;
  if (!res.ok) { if (!silent) toast(res.error, 'error'); return; }
  for (const item of res.items) {
    for (const [v, id] of linked) {
      if (id !== item.id || data.snapshots.some((s) => s.videoId === v.id && s.at === item.at)) continue;
      // One stored API reading per video per day.
      data.snapshots = data.snapshots.filter((s) => !(s.videoId === v.id && s.source === 'api' && s.at.slice(0, 10) === item.at.slice(0, 10)));
      data.snapshots.push({ videoId: v.id, at: item.at, views: item.views, likes: item.likes, comments: item.comments, publishedAt: item.publishedAt, source: 'api' });
    }
  }
  data.settings.analytics.lastSuccess = new Date().toISOString();
  await persist();
  const busy = document.activeElement?.matches('input, textarea, select') || $('#modal-root').firstChild;
  if (!busy) render();
  if (!silent) toast(`Updated ${res.items.length} video(s).`);
}
setInterval(() => {
  const a = data?.settings.analytics;
  if (a && a.enabled && a.refreshHours && Date.now() - (Date.parse(a.lastSuccess) || 0) >= a.refreshHours * 3600000) refreshStats(true);
}, 5 * 60000);

const readings = (videoId) => data.snapshots.filter((s) => s.videoId === videoId).sort((a, b) => a.at.localeCompare(b.at));
const latest = (videoId) => readings(videoId).pop();
function manualReading(v) {
  formModal(`Enter figures: ${v.title}`, [{ key: 'views', label: 'Views', type: 'number', required: true }, { key: 'likes', label: 'Likes', type: 'number' }, { key: 'comments', label: 'Comments', type: 'number' }],
    (x) => { data.snapshots.push({ ...x, videoId: v.id, at: new Date().toISOString(), source: 'manual', publishedAt: '' }); commit(); });
}
function categoryGoal() {
  formModal('Category view goal', [{ key: 'category', label: 'Category / format', required: true }, { key: 'views', label: 'Total views', type: 'number', required: true }, { key: 'date', label: 'By date (optional)', type: 'date' }],
    (v) => { data.categoryGoals.push({ ...v, id: uid() }); commit(); });
}
const goalRow = (label, views, goal, date, onRemove) => el('div', { class: 'spread' },
  el('span', {}, `${label}: ${views.toLocaleString()} of ${goal.toLocaleString()} views${date ? ` by ${niceDate(date)}` : ''}`),
  el('div', { class: 'row' }, el('progress', { class: 'short', max: goal, value: Math.min(views, goal) }), removeBtn('Remove goal', onRemove)));
function goalList() {
  const total = (filter) => data.videos.filter(filter).reduce((a, v) => a + (latest(v.id)?.views || 0), 0);
  const rows = [
    ...data.videos.filter((v) => v.goal.views).map((v) => goalRow(v.title, latest(v.id)?.views || 0, v.goal.views, v.goal.date, () => { v.goal = { views: 0, date: '' }; commit(); })),
    ...data.categoryGoals.filter((g) => g.views).map((g) => goalRow(`Category "${g.category}"`, total((v) => v.category === g.category), g.views, g.date, () => { data.categoryGoals = data.categoryGoals.filter((x) => x !== g); commit(); })),
    ...data.channels.filter((c) => c.goalViews).map((c) => goalRow(`Channel "${c.name}"`, total((v) => v.channelId === c.id), c.goalViews, '', () => { c.goalViews = 0; commit(); }))
  ];
  return rows.length ? rows : empty('No view goals. They are entirely optional.');
}
const isShort = (v) => /short/i.test(`${v.category} ${data.settings.production.presets.find((p) => p.id === v.presetId)?.name || ''}`) || /\/shorts\//.test(v.youtubeUrl);
function analyticsView() {
  const a = data.settings.analytics;
  const f = ui.filter;
  const tracked = data.videos.filter((v) => (Engine.youtubeId(v.youtubeUrl) || readings(v.id).length)
    && (!f.format || (f.format === 'short') === isShort(v)) && (!f.niche || v.nicheId === f.niche) && (!f.channel || v.channelId === f.channel)
    && (!f.status || (f.status === 'published') === !!v.publishedAt) && (!f.since || (v.publishedAt || v.createdAt).slice(0, 10) >= f.since));
  const flt = (key, list) => select(f[key], list, { 'aria-label': key, onchange: (e) => { f[key] = e.target.value; render(); } });
  const growth = (v) => { const r = readings(v.id); return r.length > 1 ? r[r.length - 1].views - r[r.length - 2].views : null; };
  const group = (label, list) => {
    const rows = list.map((v) => ({ v, s: latest(v.id) }));
    return panel(`${label} (${list.length})`, rows.length ? rows.map(({ v, s }) => el('div', { class: 'spread' },
      el('span', {}, s ? `${v.title} · ${s.views.toLocaleString()} views · ${s.likes.toLocaleString()} likes · ${s.comments.toLocaleString()} comments${growth(v) === null ? '' : ` · ${growth(v) >= 0 ? '+' : ''}${growth(v).toLocaleString()} since previous`} · ${s.source === 'api' ? 'YouTube' : 'entered by you'}, ${new Date(s.at).toLocaleString()}` : `${v.title} · no figures yet`),
      el('div', { class: 'row' }, btn('History', () => modal(v.title, chart(readings(v.id).map((r) => ({ label: r.at.slice(5, 10), values: r })), [['views', 'Views', 'c1']], { kind: 'line', unit: '' }), 'Close', () => true), 'sm'), btn('Enter figures', () => manualReading(v), 'sm'), btn('Open', () => openVideo(v.id), 'sm')))) : empty('Nothing tracked.'));
  };
  const categories = [...new Set(tracked.map((v) => v.category).filter(Boolean))].map((c) => ({ label: c.slice(0, 12), values: { views: tracked.filter((v) => v.category === c).reduce((s, v) => s + (latest(v.id)?.views || 0), 0) } }));
  return [pageHeader('Analytics', a.enabled && btn('Refresh from YouTube', () => refreshStats(false), 'primary'), btn('+ Category goal', categoryGoal)),
    el('div', { class: 'stack' },
      el('p', { class: 'muted small' }, a.enabled ? (a.lastSuccess ? `Last successful update: ${new Date(a.lastSuccess).toLocaleString()}. Figures are only as current as that.` : 'Not updated yet.') : 'YouTube updates are off (Settings > Analytics). You can still enter figures by hand.'),
      el('div', { class: 'row' }, flt('format', [['', 'All formats'], ['long', 'Long-form'], ['short', 'Shorts']]), flt('niche', [['', 'All niches'], ...data.niches.map((n) => [n.id, n.name])]), flt('channel', [['', 'All channels'], ...data.channels.map((c) => [c.id, c.name])]), flt('status', [['', 'All statuses'], ['published', 'Published'], ['active', 'In progress']]),
        field('From date', input('date', f.since, { onchange: (e) => { f.since = e.target.value; render(); } }))),
      group('Long-form and other', tracked.filter((v) => !isShort(v))), group('Shorts', tracked.filter(isShort)),
      categories.length > 0 && panel('Views by category', chart(categories, [['views', 'Views', 'c2']], { unit: '' })),
      panel('Goals', goalList()))];
}
