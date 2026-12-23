'use strict';
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const state = { words: [], tokens: [], tokenWord: [], position: 0, playing: false, voice: false, settings: null, scroll: 0, last: 0, committed: '' };
let audio = null;

const status = (text) => { $('status').textContent = text; };
const readingLine = () => window.innerHeight * 0.38;

// ---------- script ----------
function load(job) {
  state.words = []; state.tokens = []; state.tokenWord = []; state.position = 0; state.committed = '';
  const root = $('script');
  root.replaceChildren();
  for (const block of (job.text || '').split(/\n\s*\n/)) {
    const p = document.createElement('p');
    // [Bracketed stage directions] are shown but never expected to be spoken.
    for (const part of block.split(/(\[[^\]]*\])/)) {
      if (!part) continue;
      if (part.startsWith('[')) {
        const cue = document.createElement('span');
        cue.className = 'cue';
        cue.textContent = `${part} `;
        p.append(cue);
        continue;
      }
      for (const word of part.split(/\s+/).filter(Boolean)) {
        const span = document.createElement('span');
        span.textContent = word;
        const index = state.words.push(span) - 1;
        for (const t of Follow.normalize(word)) { state.tokens.push(t); state.tokenWord.push(index); }
        span.addEventListener('click', () => jump(index));
        p.append(span, ' ');
      }
    }
    root.append(p);
  }
  if (!state.words.length) root.textContent = 'Load a script from a project, open a file, or paste text.';
  document.title = `Teleprompter – ${job.title}`;
  stage.scrollTop = 0; state.scroll = 0;
  mark(0);
}

const wordAt = (tokenIndex) => (tokenIndex < state.tokenWord.length ? state.tokenWord[tokenIndex] : state.words.length);
function mark(tokenPosition) {
  state.position = tokenPosition;
  const now = wordAt(tokenPosition);
  state.words.forEach((s, i) => {
    s.classList.toggle('read', state.voice && i < now);
    s.classList.toggle('now', state.voice && i === now);
  });
}
function jump(index) {
  const token = state.tokenWord.indexOf(index);
  state.committed = '';
  mark(token < 0 ? 0 : token);
  target(true);
}
function targetTop() {
  const span = state.words[Math.min(wordAt(state.position), state.words.length - 1)];
  return span ? Math.max(0, stage.scrollTop + span.getBoundingClientRect().top - readingLine()) : 0;
}
function target(now) { if (now) { stage.scrollTop = targetTop(); state.scroll = stage.scrollTop; } }

// ---------- animation ----------
function frame(time) {
  const dt = Math.min(0.1, (time - state.last) / 1000 || 0);
  state.last = time;
  if (Math.abs(stage.scrollTop - state.scroll) > 2) state.scroll = stage.scrollTop; // manual scrolling wins
  if (state.voice) {
    // Glide toward the spoken word. Nothing moves unless the position moved.
    const gap = targetTop() - state.scroll;
    if (Math.abs(gap) > 1 && performance.now() - state.touched > 2500) state.scroll += Math.sign(gap) * Math.min(Math.abs(gap), Math.max(20, Math.abs(gap) * 2.2) * dt);
    stage.scrollTop = state.scroll;
  } else if (state.playing) {
    state.scroll += state.settings.speed * dt;
    stage.scrollTop = state.scroll;
    if (stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 1) setPlaying(false);
  }
  requestAnimationFrame(frame);
}

function setPlaying(on) {
  state.playing = on;
  $('play').textContent = on ? '⏸ Pause' : state.scroll > 0 ? '▶ Resume' : '▶ Play';
  document.body.classList.toggle('playing', on);
}
function restart() {
  setPlaying(false);
  state.committed = '';
  stage.scrollTop = 0; state.scroll = 0;
  mark(0);
  $('play').textContent = '▶ Play';
}
// When the reader scrolls by hand, voice following continues from what is on screen.
state.touched = 0;
function userScrolled() {
  state.touched = performance.now();
  if (!state.voice) return;
  setTimeout(() => {
    const line = readingLine() - 10;
    const index = state.words.findIndex((s) => s.getBoundingClientRect().top >= line);
    if (index >= 0) { const token = state.tokenWord.indexOf(index); state.committed = ''; mark(Math.max(0, token)); }
    state.touched = 0;
  }, 250);
}
stage.addEventListener('wheel', userScrolled, { passive: true });
stage.addEventListener('touchmove', userScrolled, { passive: true });

// ---------- microphone ----------
function heard({ text, final }) {
  if (!state.voice) return;
  const combined = `${state.committed} ${text}`.trim().split(/\s+/).slice(-8).join(' ');
  const next = Follow.locate(state.tokens, combined, state.position);
  if (next !== null && next !== state.position) mark(next);
  if (final) state.committed = combined.split(/\s+/).slice(-3).join(' ');
  status(`Heard: ${text.toLowerCase()}`);
}
async function stopMic(message = 'Voice follow off.') {
  state.voice = false;
  $('mic').classList.remove('on');
  document.body.classList.remove('playing');
  $('level').value = 0;
  if (audio) {
    audio.stream.getTracks().forEach((t) => t.stop());
    await audio.context.close();
    audio = null;
  }
  await window.prompter.speechStop();
  mark(state.position);
  status(message);
}
async function startMic() {
  setPlaying(false);
  status('Starting microphone and offline speech recognition…');
  try {
    const id = state.settings.micId;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { ideal: id } : undefined, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const context = new AudioContext({ sampleRate: 16000 });
    audio = { stream, context };
    const engine = await window.prompter.speechStart();
    if (!engine.ok) throw new Error(engine.error);
    await context.audioWorklet.addModule('mic-worklet.js');
    const node = new AudioWorkletNode(context, 'mic');
    node.port.onmessage = ({ data }) => {
      let energy = 0;
      for (const s of data) energy += s * s;
      $('level').value = Math.sqrt(energy / data.length);
      window.prompter.audio(data.buffer);
    };
    context.createMediaStreamSource(stream).connect(node);
    stream.getAudioTracks()[0].addEventListener('ended', () => stopMic('The microphone was disconnected.'));
    state.voice = true;
    state.committed = '';
    $('mic').classList.add('on');
    document.body.classList.add('playing');
    mark(state.position);
    status('Listening. Read aloud and the script follows you. Audio stays on this PC.');
    listDevices();
  } catch (err) {
    const why = err.name === 'NotAllowedError' ? 'Microphone permission was refused. In Windows, open Settings > Privacy & security > Microphone and allow desktop apps.'
      : err.name === 'NotFoundError' ? 'No microphone was found.' : err.message;
    await stopMic(why);
  }
}
async function listDevices() {
  const mics = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default');
  $('device').replaceChildren(new Option('Default microphone', ''), ...mics.map((d, i) => new Option(d.label || `Microphone ${i + 1}`, d.deviceId)));
  $('device').value = state.settings.micId;
  if ($('device').selectedIndex < 0) $('device').value = '';
}

// ---------- settings ----------
let saveTimer;
function apply() {
  const s = state.settings;
  const root = $('script');
  root.style.fontSize = `${s.fontSize}px`;
  root.style.lineHeight = String(s.lineHeight);
  root.style.wordSpacing = `${s.wordGap}em`;
  root.style.paddingLeft = root.style.paddingRight = `${s.margin}%`;
  let rule = document.getElementById('gapRule');
  if (!rule) { rule = [...document.styleSheets][0]; rule.insertRule('#script p { margin-bottom: 0; }', rule.cssRules.length); state.gap = rule.cssRules[rule.cssRules.length - 1]; }
  state.gap.style.marginBottom = `${s.paragraphGap}em`;
  $('mirror').classList.toggle('on', s.mirror);
  $('mirrorBtn').classList.toggle('on', s.mirror);
}
function change(key, value) {
  state.settings[key] = value;
  $(key)?.setAttribute('value', value);
  if ($(key)) $(key).value = value;
  apply();
  if (state.voice) target(true);
  state.scroll = stage.scrollTop;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => window.prompter.saveSettings(state.settings), 300);
}
let full = false;
function fullscreen(on) { full = on; window.prompter.fullscreen(on); $('full').classList.toggle('on', on); }

for (const key of ['speed', 'fontSize', 'lineHeight', 'wordGap', 'paragraphGap', 'margin']) $(key).addEventListener('input', (e) => change(key, Number(e.target.value)));
$('play').addEventListener('click', () => { if (state.voice) stopMic(); setPlaying(!state.playing); });
$('restart').addEventListener('click', restart);
$('mic').addEventListener('click', () => (state.voice ? stopMic() : startMic()));
$('device').addEventListener('change', async (e) => { change('micId', e.target.value); if (state.voice) { await stopMic(); startMic(); } });
$('mirrorBtn').addEventListener('click', () => change('mirror', !state.settings.mirror));
$('full').addEventListener('click', () => fullscreen(!full));
$('source').addEventListener('change', async (e) => {
  if (!e.target.value) return;
  const [videoId, scriptId] = e.target.value.split('|');
  const res = await window.prompter.open(videoId, scriptId);
  if (!res.ok) status(res.error);
});
$('file').addEventListener('click', async () => {
  const res = await window.prompter.pickFile();
  if (res.ok) { restart(); load(res.job); } else if (!res.canceled) status(res.error);
});
$('paste').addEventListener('click', () => { $('pasteBox').hidden = false; $('pasteText').focus(); });
$('pasteCancel').addEventListener('click', () => { $('pasteBox').hidden = true; });
$('pasteBox').addEventListener('submit', (e) => { e.preventDefault(); restart(); load({ title: 'Pasted text', text: $('pasteText').value }); $('pasteBox').hidden = true; });
document.addEventListener('keydown', (e) => {
  if (!$('pasteBox').hidden || e.ctrlKey || e.altKey || ['SELECT', 'INPUT'].includes(document.activeElement.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === ' ') $('play').click();
  else if (k === 'r') restart();
  else if (k === 'm') $('mirrorBtn').click();
  else if (k === 'f') fullscreen(!full);
  else if (k === 'escape') fullscreen(false);
  else if (k === 'v') $('mic').click();
  else if (k === 'arrowup') change('speed', Math.min(400, state.settings.speed + 5));
  else if (k === 'arrowdown') change('speed', Math.max(5, state.settings.speed - 5));
  else if (k === '+' || k === '=') change('fontSize', Math.min(160, state.settings.fontSize + 4));
  else if (k === '-') change('fontSize', Math.max(18, state.settings.fontSize - 4));
  else if (k === 'pagedown' || k === 'pageup') { stage.scrollTop += (k === 'pagedown' ? 0.4 : -0.4) * stage.clientHeight; userScrolled(); }
  else return;
  e.preventDefault();
});
// Keyboard shortcuts should work straight after clicking a button.
document.addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') e.target.blur(); });

window.prompter.onResult(heard);
window.prompter.onError((message) => { if (state.voice) stopMic(message); });
window.prompter.onJob((job) => { restart(); load(job); });
(async function start() {
  const info = await window.prompter.job();
  state.settings = info.settings;
  document.body.style.setProperty('--accent', info.accent);
  for (const key of ['speed', 'fontSize', 'lineHeight', 'wordGap', 'paragraphGap', 'margin']) $(key).value = state.settings[key];
  $('source').replaceChildren(new Option('Load from a project…', ''), ...info.videos.flatMap((v) => v.scripts.map((s) => new Option(`${v.title} – ${s.label}`, `${v.id}|${s.id}`))));
  apply();
  load(info.job);
  listDevices();
  requestAnimationFrame(frame);
})();
