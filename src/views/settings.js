'use strict';
const CATEGORIES = ['General', 'Appearance', 'Script Files', 'Production', 'Streaming', 'Work Tracking', 'Personal Obligations', 'Recovery', 'Burnout Protection', 'Focus', 'Content Strategy', 'Analytics', 'Backup and Restore'];
const LIMITS = [
  ['dailyHours', 'Preferred daily working hours'], ['weeklyHours', 'Preferred weekly hours'], ['sessionMinutes', 'Maximum production session (minutes)'],
  ['continuousMinutes', 'Maximum continuous working time (minutes)'], ['streamMinutes', 'Preferred livestream duration (minutes)'], ['consecutiveDays', 'Maximum consecutive workdays'],
  ['breakEveryMinutes', 'Take a break every (minutes)'], ['breakMinutes', 'Break length (minutes)'], ['restHours', 'Minimum rest between sessions (hours)'], ['adminHours', 'Administration per day (hours)']
];
// Suggestions only: daily, weekly, session, continuous, stream, consecutive, breakEvery, break, rest, admin
const TEMPLATES = {
  'Casual Creator': [3, 10, 90, 60, 120, 3, 60, 10, 12, 1],
  'Balanced Creator': [6, 30, 120, 90, 180, 5, 60, 10, 12, 1],
  'Full-Time Creator': [8, 40, 180, 90, 240, 5, 90, 15, 11, 2],
  'Contract Creator': [8, 40, 180, 90, 240, 6, 90, 15, 10, 2],
  'Custom Creator': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};
const limitsFrom = (values) => Object.fromEntries(LIMITS.map(([k], i) => [k, { value: values[i], hard: false }]));
function applyTheme() {
  const { theme, accent } = data.settings;
  document.body.dataset.theme = theme;
  document.documentElement.style.setProperty('--accent', accent);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  document.documentElement.style.setProperty('--on-accent', r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#111' : '#fff');
}
const list = (obj, key) => input('text', obj[key].join(', '), { onchange: (e) => { obj[key] = parseTags(e.target.value); commit(); } });
const note = (text) => el('p', { class: 'muted small' }, text);

function generalSection() {
  const c = data.settings.creator;
  return [panel('General', field('Creator or display name', txt(c, 'name')), field('Platforms (comma separated)', list(c, 'platforms')), field('Content categories', list(c, 'categories'), 'Suggested when you add ideas.'),
    check('Start the week on Monday', data.settings.weekStartsMonday, (e) => { data.settings.weekStartsMonday = e.target.checked; commit(); }),
    field('"Due Soon" when within (days)', num(data.settings, 'dueSoonDays', { min: 1, max: 60 })),
    el('div', {}, btn('Run setup wizard', () => onboarding(0))), note(`Version ${meta.version}`))];
}
function appearanceSection() {
  const s = data.settings;
  return [panel('Appearance', el('div', { class: 'row' },
    btn('Dark', () => { s.theme = 'dark'; applyTheme(); commit(); }, s.theme === 'dark' ? 'on' : ''), btn('Light', () => { s.theme = 'light'; applyTheme(); commit(); }, s.theme === 'light' ? 'on' : ''),
    el('span', { class: 'muted' }, 'Accent color'), input('color', s.accent, { 'aria-label': 'Accent color', oninput: (e) => { s.accent = e.target.value; applyTheme(); persistSoon(); } })))];
}
function scriptSection() {
  const s = data.settings;
  return [panel('Script folder', note('The file picker opens here.'), el('div', { class: 'row' },
    input('text', s.scriptFolder, { class: 'grow', placeholder: 'C:\\Users\\you\\Documents\\Scripts', 'aria-label': 'Scripts folder', onchange: (e) => { s.scriptFolder = e.target.value.trim().replace(/^"(.*)"$/, '$1'); persist(); } }),
    btn('Choose…', async () => { const f = await window.planner.pickFolder(); if (f) { s.scriptFolder = f; commit(); } }))),
  panel('Teleprompter', note('Text size, speed, mirroring and microphone are set inside the teleprompter window and remembered.'), el('div', {}, btn('Open teleprompter', () => openPrompter('', ''))))];
}
function editPreset(p) {
  const x = p || { method: 'fixed', stages: {} };
  formModal(p ? 'Edit preset' : 'New preset', [
    { key: 'name', label: 'Name', value: x.name, required: true },
    { key: 'method', label: 'How to estimate', type: 'select', value: x.method, options: [['fixed', 'Fixed project hours'], ['perMinute', 'Hours per finished minute'], ['stages', 'Stage by stage'], ['manual', 'Manual total per project'], ['historical', 'Average of my past projects']] },
    { key: 'hours', label: 'Fixed hours (starter values are illustrative)', type: 'number', value: x.hours },
    { key: 'perMinute', label: 'Hours per finished minute', type: 'number', value: x.perMinute },
    ...TIME_STAGES.slice(0, 6).map(([id, name]) => ({ key: `s_${id}`, label: `Stage hours: ${name}`, type: 'number', value: x.stages[id] || 0 }))
  ], (v) => {
    const stages = {};
    for (const [id] of TIME_STAGES.slice(0, 6)) { if (v[`s_${id}`]) stages[id] = v[`s_${id}`]; delete v[`s_${id}`]; }
    if (p) Object.assign(p, v, { stages }); else data.settings.production.presets.push({ ...v, stages, id: uid() });
    commit();
  });
}
function templatePanel() {
  const s = data.settings;
  return panel('Default checklist for future videos', note('Existing videos keep their checklists.'),
    s.template.map((stage, index) => {
      const box = input('text', '', { class: 'grow', id: `tpl-${stage.id}`, placeholder: 'Add a default task…' });
      const add = () => { if (!box.value.trim()) return; stage.tasks.push(box.value.trim()); commit(); $(`#tpl-${stage.id}`).focus(); };
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      return el('div', { class: 'stack' }, el('h3', {}, `Stage ${index + 1}: ${stage.name}`),
        stage.tasks.map((title, i) => el('div', { class: 'row' }, input('text', title, { class: 'grow', 'aria-label': 'Task name', onchange: (e) => { const v = e.target.value.trim(); if (v) { stage.tasks[i] = v; persist(); } else e.target.value = stage.tasks[i]; } }), removeBtn('Remove task', () => { stage.tasks.splice(i, 1); commit(); }))),
        el('div', { class: 'row' }, box, btn('Add', add, 'sm')));
    }),
    el('div', {}, btn('Restore original defaults', () => modal('Restore defaults', el('p', {}, 'Replace your default checklist with the original one?'), 'Restore', () => { s.template = structuredClone(meta.defaultTemplate); commit(); }))));
}
function workPanel() {
  const w = data.settings.work;
  return panel('When you work', note('Nothing is selected until you choose it. Capacity is zero on unselected days.'),
    el('div', { class: 'row' }, DAY_NAMES.map((d, i) => check(d.slice(0, 3), w.days.includes(i), (e) => { w.days = e.target.checked ? [...w.days, i].sort() : w.days.filter((x) => x !== i); commit(); }))),
    el('div', { class: 'row' }, field('Preferred start', clock(w, 'start')), field('Preferred end', clock(w, 'end'))), tick('Warn me about streams outside these hours', w, 'warnOutside'));
}
function productionSection() {
  const presets = data.settings.production.presets;
  return [workPanel(), panel('Production presets', presets.map((p) => el('div', { class: 'spread' }, el('span', {}, `${p.name} · ${p.method === 'fixed' ? `${p.hours}h (illustrative, editable)` : p.method === 'perMinute' ? `${p.perMinute}h per finished minute` : p.method}`),
    el('div', { class: 'row' }, btn('Edit', () => editPreset(p), 'sm'), removeBtn('Delete preset', () => confirmDelete(`Delete preset "${p.name}"?`, () => { data.settings.production.presets = presets.filter((x) => x !== p); commit(); }))))), el('div', {}, btn('+ Preset', () => editPreset(null), 'primary'))), templatePanel()];
}
function streamingSection() {
  const s = data.settings.streaming;
  const example = (label, rest, restLen, meal, mealLen) => btn(label, () => { Object.assign(s, { restEvery: rest, restMinutes: restLen, mealEvery: meal, mealMinutes: mealLen }); commit(); }, 'sm');
  return [panel('Streaming goals and requirements', field('Weekly live-hour goal (0 = none)', num(s, 'goalHours')), field('Contract hours (0 = no contract)', num(s, 'contractHours')),
    field('Contract period', pick(s, 'contractPeriod', [['month', 'Calendar month'], ['week', 'Week']])), tick('My contract counts live breaks toward hours', s, 'breaksCount')),
  panel('Breaks', note('Your personal preference, not legal advice.'), el('div', { class: 'row' }, example('Example: short & often', 60, 5, 240, 30), example('Example: longer blocks', 120, 15, 300, 45), example('Clear', 0, 0, 0, 0)),
    field('Rest break every (minutes)', num(s, 'restEvery')), field('Rest break length', num(s, 'restMinutes')), field('Meal break every (minutes)', num(s, 'mealEvery')), field('Meal break length', num(s, 'mealMinutes')),
    tick('Remind me about breaks while the app is open', s, 'reminders'))];
}
function recoverySection() {
  const r = data.settings.recovery; const h = data.settings.holidays;
  const t = today();
  const exceptions = () => input('text', h.exceptions.join(', '), { placeholder: '2027-07-05', onchange: (e) => { h.exceptions = parseTags(e.target.value); commit(); } });
  return [panel('Recovery days', note('Hard: the planner never schedules work. Soft: you get a warning.'),
    DAY_NAMES.map((d, i) => el('div', { class: 'spread' }, el('span', {}, d), select(r.weekdays[i] || '', [['', 'Normal'], ['soft', 'Soft recovery'], ['hard', 'Hard boundary']], { 'aria-label': d, onchange: (e) => { if (e.target.value) r.weekdays[i] = e.target.value; else delete r.weekdays[i]; commit(); } }))),
    field('Minimum recovery days per week', num(r, 'minPerWeek', { max: 7 })),
    el('div', {}, btn(data.overrides.includes(t) ? "Remove today's override" : 'Override protection for today…', () => {
      if (data.overrides.includes(t)) { data.overrides = data.overrides.filter((d) => d !== t); commit(); }
      else modal('Override recovery', el('p', {}, "Count today as available even though it is protected?"), 'Override', () => { data.overrides.push(t); commit(); });
    }))),
  panel('Holidays (optional)', tick('Block United States federal holidays (observed dates)', h, 'us'), tick('Block the whole week of each of those holidays', h, 'blockWeek'),
    field('Holiday protection', pick(h, 'level', [['soft', 'Soft'], ['hard', 'Hard']])),
    el('div', { class: 'row' }, btn('+ Custom holiday / blocked date', () => formModal('Blocked date', [{ key: 'date', label: 'Date', type: 'date', required: true }, { key: 'name', label: 'Name', value: 'Holiday' }], (v) => { h.custom.push(v); commit(); }))),
    h.custom.map((c) => el('div', { class: 'spread' }, el('span', {}, `${niceDate(c.date)} · ${c.name}`), removeBtn('Delete', () => { h.custom = h.custom.filter((x) => x !== c); commit(); }))),
    field('Special-event exceptions (dates you will work anyway)', exceptions()), note('Holidays never count toward streaming contracts; conflicts are flagged in the Stream Planner.'))];
}
function burnoutSection() {
  const b = data.settings.burnout;
  const p = Engine.profile(data);
  const add = (name, limits) => { const id = uid(); b.profiles.push({ id, name, limits }); b.activeId = id; commit(); };
  const c = data.settings.checkins; const tr = data.settings.trends;
  return [panel('Burnout profiles', note('Templates are only starting points. Every value is editable. 0 = no limit.'),
    el('div', { class: 'row' }, field('Active profile', select(b.activeId, b.profiles.map((x) => [x.id, x.name]), { onchange: (e) => { b.activeId = e.target.value; commit(); } })),
      field('New from template', select('', [['', 'Choose…'], ...Object.keys(TEMPLATES)], { onchange: (e) => { if (e.target.value) add(e.target.value, limitsFrom(TEMPLATES[e.target.value])); } }))),
    el('div', { class: 'row' }, btn('Duplicate', () => add(`${p.name} copy`, structuredClone(p.limits)), 'sm'), btn('Rename', () => formModal('Rename profile', [{ key: 'name', label: 'Name', value: p.name, required: true }], (v) => { p.name = v.name; commit(); }), 'sm'),
      b.profiles.length > 1 && btn('Delete', () => confirmDelete(`Delete profile "${p.name}"?`, () => { b.profiles = b.profiles.filter((x) => x !== p); b.activeId = b.profiles[0].id; commit(); }), 'sm danger')),
    LIMITS.map(([key, label]) => el('div', { class: 'spread' }, el('span', {}, label), el('div', { class: 'row' }, num(p.limits[key], 'value', { 'aria-label': label }), check('Hard', p.limits[key].hard, (e) => { p.limits[key].hard = e.target.checked; commit(); })))),
    field('Yellow above (% of a limit)', num(b, 'yellow', { min: 1 })), field('Red above (% of a limit)', num(b, 'red', { min: 1 }))),
  panel('Energy check-ins', field('How often', pick(c, 'frequency', [['off', 'Off'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['custom', 'Custom']])),
    c.frequency === 'custom' && field('Every N days', num(c, 'customDays', { min: 1 })), field('Flag ratings at or below', num(c, 'lowAt', { min: 1, max: 5 })), field('Flag stress at or above', num(c, 'stressAt', { min: 1, max: 5 }))),
  panel('Trend monitoring', tick('Show trend notifications', tr, 'enabled'), field('Weeks to compare', num(tr, 'weeks', { min: 2, max: 12 })), field('Flag workload increases over (%)', num(tr, 'increasePct', { min: 1 })), field('Flag rating changes of (points)', num(tr, 'ratingChange', { min: 0.5, max: 4 })))];
}
function focusSection() {
  return [panel('Focus', field('Default timer (minutes)', num(data.settings.focus, 'minutes', { min: 1, max: 600 })), tick('Open Focus in Light mode', data.settings.focus, 'light'), note('Focus Mode is optional and is a general productivity aid.'))];
}
function strategySection() {
  const s = data.settings.strategy;
  return [panel('Content strategy', field('Workflow statuses (comma separated, in order)', list(s, 'statuses'), 'Add your own.'), el('div', {}, btn('Open Content Strategy', () => { ui.view = 'strategy'; render(); })))];
}
function analyticsSection() {
  const a = data.settings.analytics;
  const key = input('password', '', { class: 'grow', placeholder: 'YouTube Data API v3 key', autocomplete: 'off', 'aria-label': 'API key' });
  const state = el('p', { class: 'muted small' }, 'Checking…');
  window.planner.hasApiKey().then((r) => { state.textContent = r.hasKey ? 'A key is saved (encrypted by Windows).' : 'No key saved.'; });
  return [panel('YouTube analytics (optional)', tick('Enable YouTube updates', a, 'enabled'),
    note('Create a key in Google Cloud Console with the YouTube Data API v3 enabled. Only public statistics are read. The key is never included in backups. Per YouTube policy, downloaded statistics are deleted after 30 days; figures you type are kept.'),
    el('div', { class: 'row' }, key, btn('Save key', async () => { const r = await window.planner.setApiKey(key.value); if (r.ok) { toast(key.value ? 'Key saved' : 'Key removed'); render(); } else toast(r.error, 'error'); })), state,
    field('Refresh automatically every (hours, 0 = manual only)', num(a, 'refreshHours', { max: 168 })))];
}
function backupSection() {
  return [panel('Backup and restore', el('div', { class: 'row' },
    btn('Export backup…', async () => { await persist(); const r = await window.planner.exportBackup(); if (r.ok) toast(`Backup saved to ${r.path}`); else if (!r.canceled) toast(r.error, 'error'); }, 'primary'),
    btn('Import backup…', async () => { await persist(); const r = await window.planner.importBackup(); if (r.ok) { data = r.data; applyTheme(); render(); toast('Backup imported'); } else if (!r.canceled) toast(r.error, 'error'); }),
    btn('Show data file', () => window.planner.revealData())), note(`Data file: ${meta.path}. Backups store script links, not script files, and never your API key.`))];
}
function workTrackingSection() {
  const w = data.settings.workTracking; const t = data.settings.tray; const r = data.settings.reminders; const c = data.settings.calendars;
  const timeOrBlank = (key) => input('time', r[key], { onchange: (e) => { r[key] = e.target.value; commit(); } });
  return [panel('Work tracking', tick('Enable the global work clock', w, 'enabled'),
    field('Default activity', pick(w, 'defaultActivity', [['', 'None'], ['streaming', 'Streaming'], ['content', 'Content Creation']])),
    tick('Always ask which activity when clocking in', w, 'requireSelection'), tick('Offer breaks', w, 'breaks'), tick('Count breaks as working time while streaming', w, 'streamBreaksCount'),
    tick('Ask what happened after an interrupted session', w, 'recovery'), note('If this is off, an interrupted session ends at the last time the app was running.')),
  panel('Tray', tick('Show Foxy Management in the system tray', t, 'enabled'), tick('Keep running in the tray when I close the window', t, 'closeToTray'), note('Quit from the tray closes the app completely. Downloaded updates install when the app quits.')),
  panel('Calendars', tick('Show streams as busy time on the production calendar', c, 'productionBusy'), tick('Show actual work on the dashboard calendar', c, 'actual')),
  panel('Reminders', tick('Enable reminders', r, 'enabled'), tick('Clock-out reminders', r, 'clockOut'),
    field('First reminder (minutes before the end, 0 = off)', num(r, 'first')), field('Second reminder (minutes before, 0 = off)', num(r, 'second')), tick('Remind me at the end of the day or session', r, 'atEnd'),
    field('Snooze length (minutes)', num(r, 'snooze', { min: 1 })), field('Minimum minutes between other reminders', num(r, 'cooldown', { min: 1 })),
    el('div', { class: 'row' }, field('Quiet hours from', timeOrBlank('quietStart')), field('to', timeOrBlank('quietEnd'))),
    tick('Continuous work (uses your burnout limit)', r, 'continuous'), tick('Break suggestions (uses your burnout profile)', r, 'breaks'), tick('Daily workload limit', r, 'daily'), tick('Weekly workload limit', r, 'weekly'), tick('Working on a recovery day', r, 'recovery'), tick('Notification sound', r, 'sound'),
    note('Your preferred workday is set under Settings > Production.'))];
}
function personalSection() {
  const p = data.settings.personal;
  return [panel('Personal obligations', field('Your own categories (comma separated)', list(p, 'categories')),
    field('New obligations affect availability as', pick(p, 'defaultAvailability', AVAILABILITY)), field('New obligations are', pick(p, 'defaultPrivacy', PRIVACY)),
    tick('Count other employment toward the combined workload warning', data.settings.workTracking, 'employmentFatigue'),
    el('div', {}, btn('Open Personal Obligations', () => { ui.view = 'personal'; render(); })))];
}
const SECTIONS = {
  General: generalSection, Appearance: appearanceSection, 'Script Files': scriptSection, Production: productionSection, Streaming: streamingSection,
  'Work Tracking': workTrackingSection, 'Personal Obligations': personalSection, Recovery: recoverySection, 'Burnout Protection': burnoutSection, Focus: focusSection,
  'Content Strategy': strategySection, Analytics: analyticsSection, 'Backup and Restore': backupSection
};
function settingsView() {
  return [pageHeader('Settings'), el('div', { class: 'stack settings' }, el('div', { class: 'row' }, CATEGORIES.map((c) => btn(c, () => { ui.section = c; render(); }, `sm ${ui.section === c ? 'on' : ''}`))), SECTIONS[ui.section]())];
}

// ---------- optional first-run setup ----------
function onboarding(step) {
  const s = data.settings;
  const done = () => { s.onboarded = true; $('#modal-root').replaceChildren(); commit(); };
  const steps = [
    ['About you', () => [field('Display name', txt(s.creator, 'name'), 'Optional. Stays on this PC.'), field('Platforms', list(s.creator, 'platforms'), 'Where you publish or stream.'), field('Content categories', list(s.creator, 'categories'), 'Used as suggestions for ideas.')]],
    ['Work schedule and recovery', () => [workPanel(), panel('Recovery days', DAY_NAMES.map((d, i) => check(`${d} is a recovery day`, !!s.recovery.weekdays[i], (e) => { if (e.target.checked) s.recovery.weekdays[i] = 'soft'; else delete s.recovery.weekdays[i]; persist(); })))]],
    ['Streaming and publishing', () => [field('Weekly live-hour goal (0 = none)', num(s.streaming, 'goalHours'), 'Add actual stream times later in the Stream Planner.'), el('div', {}, btn('+ Publishing goal', () => toast('Add goals later under Content Strategy > Cadence.'), 'sm'))]],
    ['Workload and focus', () => [field('Burnout warning template', select('', [['', 'Keep current'], ...Object.keys(TEMPLATES)], { onchange: (e) => { if (e.target.value) { const p = Engine.profile(data); p.name = e.target.value; p.limits = limitsFrom(TEMPLATES[e.target.value]); persist(); } } }), 'Sets editable warning thresholds.'), field('Focus timer minutes', num(s.focus, 'minutes', { min: 1 }), 'Default length of a focus session.'), field('Production estimates', note('Starter presets are illustrative. Edit them in Settings > Production.')), tick('Enable YouTube analytics', s.analytics, 'enabled')]]
  ];
  const [title, content] = steps[step];
  $('#modal-root').replaceChildren(el('div', { class: 'modal-bg' }, el('div', { class: 'modal wide-modal' }, el('h2', {}, `${title} (${step + 1}/${steps.length})`), content(),
    el('div', { class: 'actions' }, btn('Skip setup', done), step > 0 && btn('Back', () => onboarding(step - 1)), btn(step === steps.length - 1 ? 'Finish' : 'Next', () => (step === steps.length - 1 ? done() : onboarding(step + 1)), 'primary')))));
}
