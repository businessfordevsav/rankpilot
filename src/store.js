import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { domainOf, norm } from './text.js';
import { resolve, describe, FIELDS } from './providers.js';
import { cleanSource } from './custom.js';
import { volumeScore, opportunity, verdict, intentOf } from './score.js';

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
    config: () => { sync(); return resolve(db.settings); },
    sources: () => { sync(); return describe(db.settings); },
    /** Saves keys, model names and the source chosen for each job. An empty string removes a value. */
    setKeys (b) {
      sync(); for (const k of FIELDS) if (typeof b[k] === 'string') db.settings[k] = b[k].trim().slice(0, 500);
      if (b.use) { const u = db.settings.use ||= {}; for (const j of ['rank', 'volume', 'links']) if (typeof b.use[j] === 'string') u[j] = b.use[j]; if (Array.isArray(b.use.aiOff)) u.aiOff = b.use.aiOff.map(String); }
      save();
    },
    saveSource (b) {
      sync(); const l = db.settings.custom ||= []; const old = l.find((x) => x.id === b.id); const s = cleanSource(b, old);
      if (old) Object.assign(old, s); else { if (l.length >= 20) throw Object.assign(new Error('You can add up to 20 sources'), { status: 400 }); l.push({ id: randomUUID().slice(0, 8), ...s }); }
      save(); return old || l.at(-1);
    },
    dropSource (id) { sync(); db.settings.custom = (db.settings.custom || []).filter((x) => x.id !== id); save(); },
    /** Monthly searches from a file: updates known keywords, adds new ones, and is reused in later runs. */
    addVolumes (id, rows) {
      const p = get(id); p.volumes ||= {}; let added = 0;
      for (const r of rows) {
        p.volumes[r.term] = { volume: r.volume, cpc: r.cpc }; const demand = volumeScore(r.volume); let k = p.keywords.find((x) => x.term === r.term);
        if (!k) { if (p.keywords.length >= 3000) continue; k = { term: r.term, from: 'file', history: [], verdict: 'Not researched', difficulty: null, rank: null, tracked: false }; p.keywords.push(k); added++; }
        Object.assign(k, { volume: r.volume, cpc: r.cpc, demand }); k.intent ||= intentOf(k);
        if (k.verdict !== 'Not researched') { k.opportunity = opportunity(k); if (k.brand) k.opportunity = Math.round(k.opportunity * 0.4); k.verdict = verdict(k); }
      }
      save(); return { added, updated: rows.length - added };
    },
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
      if (b.markets) p.markets = b.markets;
      if (b.links) p.links = { ...p.links, ...b.links };
      if (b.ai) {
        p.ai ||= { prompts: [], runs: [] };
        if (typeof b.ai.brand === 'string') p.ai.brand = b.ai.brand.trim().slice(0, 80);
        if (Array.isArray(b.ai.prompts)) p.ai.prompts = [...new Set(b.ai.prompts.map((x) => String(x).trim().slice(0, 300)).filter(Boolean))].slice(0, 25);
        if (b.ai.runs) p.ai.runs = [...p.ai.runs, ...b.ai.runs].slice(-600);
      }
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
    /** Compares competitors' listings with the last saved copy and records what changed. */
    addSnapshots (id, pages, date) {
      const p = get(id); p.seen ||= {};
      for (const x of pages) {
        const old = p.seen[x.id]; const name = x.title || x.id;
        if (old) {
          const web = p.platform === 'web'; const said = (what, a, b) => event(p, { date, type: 'rival', id: x.id, text: `${name} changed its ${what}`, from: String(a).slice(0, 200), to: String(b).slice(0, 200) });
          if (old.title !== x.title) said(web ? 'home page title' : 'title', old.title, x.title);
          if (old.summary !== x.summary) said(web ? 'meta description' : 'short description', old.summary, x.summary);
          if (old.extra !== x.extra) said(web ? 'main heading' : 'number of screenshots', old.extra, x.extra);
          if (x.body != null && old.body != null && Math.abs(old.body - x.body) > Math.max(15, old.body * 0.1)) said('description', `${old.body} words`, `${x.body} words`);
        }
        p.seen[x.id] = x;
      }
      save();
    },
    /** Tasks keep the rank from the day they were finished, so the effect of a fix can be seen later. */
    task (id, b) {
      const p = get(id); p.tasks ||= []; const rank = (term) => p.keywords.find((k) => k.term === term)?.rank ?? null; const cut = (x, n) => String(x || '').slice(0, n);
      if (b.add) {
        const t = { id: randomUUID(), term: cut(b.add.term, 200), title: cut(b.add.title, 300), how: cut(b.add.how, 1000), impact: ['high', 'medium', 'low'].includes(b.add.impact) ? b.add.impact : 'medium', added: b.date, done: null };
        if (!t.title) throw Object.assign(new Error('Enter a task'), { status: 400 });
        if (!p.tasks.some((x) => !x.done && x.term === t.term && x.title === t.title)) p.tasks.unshift(t);
      } else if (b.remove) p.tasks = p.tasks.filter((x) => x.id !== b.id);
      else { const t = p.tasks.find((x) => x.id === b.id); if (t) { t.done = b.done ? b.date : null; t.rankBefore = b.done ? rank(t.term) : undefined; } }
      save(); return p;
    },
    removeKeywords (id, terms) { const p = get(id); const s = new Set(terms); p.keywords = p.keywords.filter((k) => !s.has(k.term)); save(); },
    addRanks (id, list) {
      const p = get(id);
      for (const r of list) {
        if (r.error) continue;
        const k = p.keywords.find((x) => x.term === r.term); if (!k) continue;
        for (const e of rankEvents(k, r)) event(p, e);
        addPoint(p, r.term, r); k.rank = r.rank; k.checked = r.checked; if (r.top?.length) k.top = r.top;
      }
      save();
    }
  };
}
function event (p, e) { p.events = [e, ...(p.events || [])].slice(0, 200); }
export function rankEvents (k, r) {
  const out = []; const last = k.history?.at(-1); if (!last) return out;
  const add = (type, text) => out.push({ date: r.date, type, term: k.term, text }); const a = last.rank; const b = r.rank;
  // A shallower check can miss a rank that a deeper one found, so it is not a drop.
  if (a && !b && r.checked >= Math.min(a, last.checked)) add('down', `Dropped out of the top ${r.checked}. It was #${a}.`);
  else if (!a && b) add('up', `Now ranks #${b}.`);
  else if (a && b && (Math.abs(a - b) >= 3 || (a > 3) !== (b > 3) || (a > 10) !== (b > 10))) add(b < a ? 'up' : 'down', `Moved from #${a} to #${b}.`);
  if (k.top?.length >= 3 && r.top?.length >= 3) for (const t of r.top.slice(0, 3)) if (t.id && t.title && !k.top.some((x) => x.id === t.id)) add('new', `${t.title} (${t.id}) is new in the top 3.`);
  return out;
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
