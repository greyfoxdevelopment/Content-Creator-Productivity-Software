'use strict';
// "What's New" is read straight from CHANGELOG.md, so release notes are written once.

function parseChangelog(text) {
  return text.replace(/\r/g, '').split(/^## /m).slice(1).map((section) => {
    const [version, ...lines] = section.split('\n');
    const blocks = [];
    let open = null; // the block that wrapped lines continue
    for (const line of lines.map((l) => l.trim())) {
      if (!line) open = null;
      else if (line.startsWith('- ')) { open = { bullet: true, text: line.slice(2) }; blocks.push(open); }
      else if (open) open.text += ` ${line}`;
      else { open = { bullet: false, text: line }; blocks.push(open); }
    }
    return { version: version.trim(), blocks };
  });
}

function seenVersion() {
  try { return localStorage.getItem('seenVersion'); } catch { return null; }
}
const markSeen = () => { try { localStorage.setItem('seenVersion', meta.version); } catch { /* the dot just stays */ } };
// A dot on the tab after an update, until the notes have been opened.
const updateNewDot = () => $('nav [data-view="whatsnew"]').classList.toggle('unseen', seenVersion() !== meta.version);

function releaseBody({ blocks }) {
  const bullets = blocks.filter((b) => b.bullet);
  return el('div', { class: 'stack' },
    bullets.length > 0 && el('ul', { class: 'notes' }, bullets.map((b) => el('li', {}, b.text))),
    blocks.filter((b) => !b.bullet).map((b) => el('p', {}, b.text)));
}

function whatsNewView() {
  markSeen();
  const [latest, ...older] = parseChangelog(meta.changelog || '');
  return [
    el('header', {}, el('h1', {}, "What's New"), el('span', { class: 'tag' }, `You have ${meta.version}`)),
    latest
      ? el('div', { class: 'stack' },
        el('section', { class: 'panel stack' }, el('h2', {}, `Version ${latest.version}`), releaseBody(latest)),
        older.map((r) => el('details', { class: 'stage' }, el('summary', {}, `Version ${r.version}`), el('div', { class: 'body' }, releaseBody(r)))))
      : el('div', { class: 'empty' }, 'No release notes found.')
  ];
}
