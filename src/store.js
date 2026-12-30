import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { domainOf, norm } from './text.js';

export function createStore (dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'rankpilot.json');
  let db = { projects: [], settings: {} };
  let seen = '';
  // Every save makes a new file, so the inode changes even when two saves share a timestamp.
  const stamp = () => { const t = fs.statSync(file, { throwIfNoEntry: false }); return t ? `${t.ino}:${t.mtimeMs}:${t.size}` : ''; };
  // Re-read when the scheduled rank check (cli.js) changed the file. A damaged file must raise an error, never be overwritten.
  const sync = () => {
    const at = stamp();
    if (at && at !== seen) { db = JSON.parse(fs.readFileSync(file, 'utf8')); seen = at; }
  };
  sync();
  const save = () => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(db, null, 1), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file); seen = stamp();
  };
  const get = (id) => {
    sync();
    const p = db.projects.find((x) => x.id === id);
    if (!p) throw Object.assign(new Error('Project not found'), { status: 404 });
    return p;
  };
  return {
    projects: () => { sync(); return db.projects; }, get, save,
    config: () => ({ serperKey: db.settings.serperKey || process.env.SERPER_API_KEY || '', dfsLogin: db.settings.dfsLogin || '', dfsPassword: db.settings.dfsPassword || '' }),
    setKeys (b) { sync(); for (const k of ['serperKey', 'dfsLogin', 'dfsPassword']) if (typeof b[k] === 'string') db.settings[k] = b[k].trim(); save(); },
    update (id, b) {
      const p = get(id);
      if (Array.isArray(b.competitors)) {
        const l = b.competitors.map((x) => (p.platform === 'web' ? domainOf(String(x).trim()) : parseTarget(p.platform, String(x).trim())));
        if (l.some((x) => !x || (p.platform === 'web' && !x.includes('.')))) throw Object.assign(new Error('That competitor address is not valid'), { status: 400 });
        p.competitors = [...new Set(l)].slice(0, 10);
      }
      if (b.draft) p.draft = Object.fromEntries(['title', 'summary', 'description', 'keywords'].map((k) => [k, String(b.draft[k] || '').slice(0, 5000)]));
      if (typeof b.auto === 'boolean') p.auto = b.auto;
      if (b.gsc !== undefined) p.gsc = b.gsc;
      if (b.crawl) p.crawl = b.crawl;
      if (b.autoRun) p.autoRun = b.autoRun;
      save(); return p;
    },
    create (b) {
      const bad = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
      const platform = ['web', 'play', 'ios'].includes(b.platform) ? b.platform : bad('Choose a platform');
      const country = String(b.country || 'us').toLowerCase(); const lang = String(b.lang || 'en').toLowerCase();
      if (!/^[a-z]{2}$/.test(country) || !/^[a-z]{2,3}$/.test(lang)) bad('Country and language must be codes such as in and en');
      const target = parseTarget(platform, String(b.target || '').trim());
      if (target === null) bad({ web: 'Enter a web address, such as example.com', play: 'Enter a Play Store link or package name, such as com.example.app', ios: 'Enter an App Store link, app ID or bundle ID' }[platform]);
      const p = { id: randomUUID(), name: String(b.name || '').trim() || target || 'Untitled', platform, target, country, lang, keywords: [], created: Date.now() };
      sync(); db.projects.push(p); save(); return p;
    },
    remove (id) { get(id); db.projects = db.projects.filter((x) => x.id !== id); save(); },
    mergeKeywords (id, list) {
      const p = get(id);
      for (const k of list) {
        const old = p.keywords.find((x) => x.term === k.term);
        if (old) Object.assign(old, k); else p.keywords.push({ tracked: false, history: [], ...k });
        if (k.checked) addPoint(p, k.term, { date: k.updated, rank: k.rank, checked: k.checked });
      }
      save();
    },
    track (id, terms, tracked) {
      const p = get(id);
      for (const term of [terms].flat()) {
      const t = norm(term); let k = p.keywords.find((x) => x.term === t);
      if (!k && t) { k = { term: t, from: 'you', history: [], verdict: 'Not researched' }; p.keywords.push(k); }
      if (k) k.tracked = !!tracked;
      }
      save();
    },
    removeKeywords (id, terms) { const p = get(id); const s = new Set(terms); p.keywords = p.keywords.filter((k) => !s.has(k.term)); save(); },
    addRanks (id, list) {
      const p = get(id);
      for (const r of list) if (!r.error) { addPoint(p, r.term, r); const k = p.keywords.find((x) => x.term === r.term); if (k) { k.rank = r.rank; k.checked = r.checked; } }
      save();
    }
  };
}
function addPoint (p, term, { date, rank, checked }) {
  const k = p.keywords.find((x) => x.term === term); if (!k) return;
  const same = (k.history ||= []).find((h) => h.date === date);
  // Keep the deeper of two checks made on one day.
  if (same) { if (checked >= same.checked || rank) Object.assign(same, { rank, checked }); } else k.history.push({ date, rank, checked });
  k.history = k.history.slice(-400);
}
/** '' = none given, null = not valid. */
export function parseTarget (platform, v) {
  if (!v) return '';
  if (platform === 'web') return domainOf(v).includes('.') || /^(https?:\/\/)?localhost/.test(v) ? v : null;
  if (platform === 'play') { const id = v.match(/[?&]id=([\w.]+)/)?.[1] || v; return /^[a-z]\w*(\.\w+)+$/i.test(id) ? id : null; }
  const id = v.match(/\/id(\d+)/)?.[1] || v.replace(/^id(?=\d+$)/, '');
  return /^\d+$/.test(id) || /^[\w-]+(\.[\w-]+)+$/.test(id) ? id : null;
}
