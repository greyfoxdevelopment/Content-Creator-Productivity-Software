/* Script following: matches recently heard words against the script.
   Speech recognisers make mistakes, so matching is fuzzy and position-aware. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Follow = api;
})(this, () => {
  'use strict';
  const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function spell(n) {
    if (n < 20) return [ONES[n]];
    if (n < 100) return [TENS[Math.floor(n / 10)], ...(n % 10 ? [ONES[n % 10]] : [])];
    if (n < 1000) return [ONES[Math.floor(n / 100)], 'hundred', ...(n % 100 ? spell(n % 100) : [])];
    if (n >= 1900 && n < 2100 && n % 1000 >= 10) return [...spell(Math.floor(n / 100)), ...spell(n % 100)];
    if (n < 1000000) return [...spell(Math.floor(n / 1000)), 'thousand', ...(n % 1000 ? spell(n % 1000) : [])];
    return [String(n)];
  }
  function normalize(word) {
    const w = String(word).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '');
    return w.split(/[^\p{L}\p{N}]+/u).filter(Boolean).flatMap((p) => (/^\d{1,6}$/.test(p) ? spell(Number(p)) : [p]));
  }
  function distance(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const row = [i];
      for (let j = 1; j <= b.length; j += 1) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row;
    }
    return prev[b.length];
  }
  const COMMON = new Set('a an the and or but of to in on at is are was were it this that we you i so for with be as'.split(' '));
  function similarity(a, b) {
    let score = 0;
    if (a === b) score = 1;
    else if (a.length >= 4 && b.length >= 4) {
      const d = 1 - distance(a, b) / Math.max(a.length, b.length);
      if (d >= 0.6) score = d * 0.9;
      else if (a.startsWith(b.slice(0, 4))) score = 0.5;
    }
    return COMMON.has(a) ? score * 0.5 : score;
  }
  // Best alignment of the heard words that ENDS at each script index in [from, to).
  function align(script, heard, from, to) {
    const n = to - from;
    let prev = new Array(n + 1).fill(0);
    let hits = new Array(n + 1).fill(0);
    for (let i = 0; i < heard.length; i += 1) {
      const row = new Array(n + 1).fill(0);
      const count = new Array(n + 1).fill(0);
      for (let j = 1; j <= n; j += 1) {
        const s = similarity(heard[i], script[from + j - 1]);
        let best = prev[j - 1] + (s > 0 ? s : -0.5);
        let c = hits[j - 1] + (s > 0 ? 1 : 0);
        if (prev[j] - 0.4 > best) { best = prev[j] - 0.4; c = hits[j]; } // extra spoken word
        if (row[j - 1] - 0.4 > best) { best = row[j - 1] - 0.4; c = count[j - 1]; } // skipped script word
        if (best > 0) { row[j] = best; count[j] = c; }
      }
      prev = row; hits = count;
    }
    return prev.map((score, j) => ({ score, hits: hits[j], index: from + j - 1 })).slice(1);
  }
  /* position = index of the next script word expected. Returns the new position, or null
     when the evidence is too weak (silence, ad-libs), so the prompter holds still. */
  function locate(script, heardText, position) {
    const heard = normalize(heardText).slice(-8);
    if (!heard.length || !script.length) return null;
    const near = align(script, heard, Math.max(0, position - 12), Math.min(script.length, position + 40));
    let best = null;
    for (const c of near) {
      // The match must end on the latest words and not be a lone common word.
      if (similarity(heard[heard.length - 1], script[c.index]) === 0) continue;
      const gap = c.index - position;
      const adjusted = c.score - (gap >= 0 ? gap * 0.04 : -gap * 0.09);
      const enough = (c.hits >= 2 && c.score >= 1.2) || (c.score >= 0.9 && gap >= -1 && gap <= 2);
      if (enough && (!best || adjusted > best.adjusted)) best = { ...c, adjusted };
    }
    if (best) return best.index + 1;
    // Lost: look through the whole script, but demand much stronger evidence (skips and re-reads).
    if (heard.length < 4) return null;
    const far = align(script, heard, 0, script.length)
      .filter((c) => c.hits >= 4 && c.score >= 2.8 && similarity(heard[heard.length - 1], script[c.index]) > 0)
      .sort((a, b) => b.score - a.score || Math.abs(a.index - position) - Math.abs(b.index - position));
    return far.length ? far[0].index + 1 : null;
  }
  return { normalize, similarity, locate };
});
