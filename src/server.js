import http from 'node:http';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as sources from './sources.js';
import { createEngine } from './engine.js';
import { createStore } from './store.js';
import { insights, parseGsc } from './insights.js';
import { today } from './engine.js';

const root = fileURLToPath(new URL('..', import.meta.url));

export function createServer ({ store, engine }) {
  const FILES = { '/': ['index.html', 'text/html'], '/app.css': ['app.css', 'text/css'], '/app.js': ['app.js', 'text/javascript'] };
  // Search Console rows and page lists stay on the server; the screens get the results.
  const view = (p) => { const { gsc, ...rest } = p; return { ...rest, insights: insights(p) }; };
  const flags = () => { const c = store.config(); return { hasSerper: !!c.serperKey, hasVolume: !!(c.dfsLogin && c.dfsPassword) }; };
  const json = (res, code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
  const body = async (req, max) => {
    let s = '';
    for await (const ch of req) { s += ch; if (s.length > max) throw Object.assign(new Error('Request too large'), { status: 413 }); }
    return s ? JSON.parse(s) : {};
  };
  const stream = async (res, job) => {
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    const emit = (x) => { if (!res.destroyed) res.write(JSON.stringify(x) + '\n'); };
    try { await job(emit); emit({ type: 'done' }); } catch (e) { emit({ type: 'error', message: e.message }); }
    res.end();
  };
  const busy = new Set();
  const exclusive = async (id, fn) => {
    if (busy.has(id)) throw new Error('This project already has a run in progress.');
    busy.add(id); try { await fn(); } finally { busy.delete(id); }
  };

  /** Daily rank check for projects that switched it on, while the app is open. */
  const runDue = async () => {
    for (const p of store.projects().filter((x) => x.auto && x.autoRun !== today())) {
      const terms = p.keywords.filter((k) => k.tracked).map((k) => k.term); if (!terms.length || busy.has(p.id)) continue;
      try { await exclusive(p.id, async () => { const r = await engine.checkRanks(p, store.config(), terms); store.addRanks(p.id, r); if (r.some((x) => !x.error)) store.update(p.id, { autoRun: today() }); }); } catch (e) { console.error(`${p.name}: ${e.message}`); }
    }
  };
  const server = http.createServer(async (req, res) => {
    try {
      // Only this computer's own page may call the API: blocks other websites and DNS rebinding.
      const host = (req.headers.host || '').replace(/:\d+$/, '');
      if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return json(res, 403, { error: 'Forbidden' });
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Forbidden' });
      const { pathname } = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && FILES[pathname]) {
        res.writeHead(200, { 'content-type': FILES[pathname][1] + '; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        return res.end(fs.readFileSync(`${root}public/${FILES[pathname][0]}`));
      }
      if (req.method === 'GET' && pathname === '/api/state') return json(res, 200, { projects: store.projects().map(view), ...flags() });
      if (req.method !== 'POST') return json(res, 404, { error: 'Not found' });
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'JSON only' });
      const b = await body(req, /\/gsc$/.test(pathname) ? 8e6 : 2e5);
      if (pathname === '/api/settings') { store.setKeys(b); return json(res, 200, flags()); }
      if (pathname === '/api/projects') return json(res, 200, view(store.create(b)));
      const m = pathname.match(/^\/api\/projects\/([\w-]+)\/(\w+)$/);
      if (!m) return json(res, 404, { error: 'Not found' });
      const [, id, action] = m; const p = store.get(id); const cfg = store.config();
      const term = String(b.term || '');
      switch (action) {
        case 'delete': store.remove(id); return json(res, 200, {});
        case 'track': store.track(id, b.terms || term, b.tracked); return json(res, 200, view(store.get(id)));
        case 'update': return json(res, 200, view(store.update(id, { competitors: b.competitors, draft: b.draft, auto: b.auto })));
        case 'gsc': {
          if (b.clear) return json(res, 200, view(store.update(id, { gsc: null })));
          const rows = parseGsc(b.csv); if (!rows.length) return json(res, 400, { error: 'No queries found. Choose Queries.csv from the Search Console export.' });
          return json(res, 200, view(store.update(id, { gsc: { rows, imported: today() } })));
        }
        case 'seeds': return json(res, 200, await engine.seeds(p, cfg));
        case 'reviews': return json(res, 200, await engine.reviews(p, cfg, String(b.id || p.target)));
        case 'crawl': return stream(res, (emit) => exclusive(id, async () => { store.update(id, { crawl: await engine.crawlSite(p, cfg, Math.min(Math.max(+b.max || 50, 5), 300), emit) }); }));
        case 'content': return stream(res, (emit) => exclusive(id, async () => { emit({ type: 'result', result: await engine.contentGap(p, cfg, String(b.domain || ''), emit) }); }));
        case 'remove': store.removeKeywords(id, b.terms || [term]); return json(res, 200, view(store.get(id)));
        case 'plan': return json(res, 200, await engine.plan(p, cfg, term));
        case 'audit': return json(res, 200, await engine.audit(p, cfg));
        case 'research': {
          const seeds = [b.seeds].flat().filter((s) => typeof s === 'string');
          if (!seeds.length) return json(res, 400, { error: 'Enter at least one keyword' });
          return stream(res, (emit) => exclusive(id, async () => {
            // Save as results arrive so a stopped run keeps what it found.
            await engine.research(p, cfg, { seeds, limit: Math.min(Math.max(+b.limit || 25, 5), 200), deep: !!b.deep, exact: !!b.exact },
              (x) => { if (x.type === 'keyword') store.mergeKeywords(id, [x.keyword]); emit(x); });
          }));
        }
        case 'ranks': {
          const terms = p.keywords.filter((k) => k.tracked).map((k) => k.term);
          if (!terms.length) return json(res, 400, { error: 'Star at least one keyword to track it' });
          return stream(res, (emit) => exclusive(id, async () => { store.addRanks(id, await engine.checkRanks(p, cfg, terms, emit)); }));
        }
        default: return json(res, 404, { error: 'Not found' });
      }
    } catch (e) {
      if (!res.headersSent) json(res, e.status && e.status >= 400 && e.status < 500 ? e.status : 502, { error: e.message }); else res.end();
    }
  });
  server.runDue = runDue;
  return server;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 4321;
  const server = createServer({ store: createStore(process.env.RANKPILOT_DATA || root + 'data'), engine: createEngine(sources) });
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: PORT=4400 npm start` : e.message); process.exit(1); });
  server.listen(port, '127.0.0.1', () => {
    console.log(`RankPilot is running. Open http://localhost:${port}`);
    server.runDue(); setInterval(server.runDue, 30 * 60 * 1000).unref();
  });
}
