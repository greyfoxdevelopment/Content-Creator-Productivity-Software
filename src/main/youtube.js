'use strict';
// Official YouTube Data API only. The key is encrypted by Windows and never leaves the main process.
const fs = require('fs');
const path = require('path');
const { app, safeStorage, net } = require('electron');

const file = () => path.join(app.getPath('userData'), 'credentials.bin');
const hasKey = () => fs.existsSync(file());
function setKey(key) {
  const k = String(key || '').trim();
  if (!k) { fs.rmSync(file(), { force: true }); return; }
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(k)) throw new Error('That does not look like a YouTube API key.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this PC, so the key was not saved.');
  fs.writeFileSync(file(), safeStorage.encryptString(k));
}

const cache = new Map();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchStats(ids, fetcher = (url) => net.fetch(url)) {
  if (!hasKey()) throw new Error('Add your YouTube API key in Settings > Analytics first.');
  const key = safeStorage.decryptString(fs.readFileSync(file()));
  const valid = [...new Set(ids)].filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id));
  const now = Date.now();
  const need = valid.filter((id) => !cache.has(id) || now - cache.get(id).time > 10 * 60000);
  for (let i = 0; i < need.length; i += 50) { // 50 ids cost one quota unit
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${need.slice(i, i + 50).join(',')}&key=${encodeURIComponent(key)}`;
    let res;
    for (let attempt = 0; ; attempt += 1) {
      try { res = await fetcher(url); } catch { res = null; }
      if (res && res.ok) break;
      const retry = !res || res.status === 429 || res.status >= 500;
      if (!retry || attempt >= 3) {
        if (!res) throw new Error('Could not reach YouTube. Are you online?');
        throw new Error(res.status === 403 ? 'YouTube refused the request (check the key, or the daily quota is used up).' : `YouTube error ${res.status}.`);
      }
      await wait(1000 * 2 ** attempt);
    }
    for (const item of (await res.json()).items || []) {
      const s = item.statistics || {};
      cache.set(item.id, { time: now, stats: { id: item.id, views: Number(s.viewCount) || 0, likes: Number(s.likeCount) || 0, comments: Number(s.commentCount) || 0, publishedAt: item.snippet?.publishedAt || '' } });
    }
  }
  return valid.filter((id) => cache.has(id)).map((id) => ({ ...cache.get(id).stats, at: new Date(cache.get(id).time).toISOString() }));
}
module.exports = { hasKey, setKey, fetchStats };
