import { norm, sameSite, words, coverage, hasPhrase, domainOf } from './text.js';
import * as S from './score.js';
import * as P from './plan.js';
import { phrases, reviewInsights, clusters } from './insights.js';
import * as AI from './ai.js';
import * as L from './links.js';

const WEB_MODS = ['how to', 'what is', 'best', 'free', 'alternative to'];
const TAIL_MODS = ['vs', 'for', 'without', 'online', 'near me'];
export const today = () => new Date().toLocaleDateString('en-CA');

async function pool (items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

export function createEngine (src) {
  const ctx = (p, cfg) => ({ country: p.country, lang: p.lang, ...cfg });
  const isApp = (p) => p.platform !== 'web';

  // Play has its own autocomplete. Apple's isn't public, so iOS demand uses Google's as a stand-in.
  async function suggest (p, c, term, warn) {
    if (p.platform !== 'play') return src.googleSuggest(term, c);
    try { return await src.playSuggest(term, c); } catch {
      warn('Google Play suggestions were not available, so Google Search suggestions were used instead.');
      return src.googleSuggest(term, c);
    }
  }
  const searchApps = (p, c, term) => (p.platform === 'ios' ? src.appleSearch(term, c) : src.playSearch(term, c));
  const getApp = (p, c, id) => (p.platform === 'ios' ? src.appleApp(id, c) : src.playApp(id, c));
  const target = (p, c) => (!p.target ? null : isApp(p) ? getApp(p, c, p.target) : src.fetchPage(p.target));
  const isMine = (p, x) => (isApp(p) ? x.id === p.target || x.bundleId === p.target : sameSite(x.url, p.target));

  async function demand (p, c, term, warn) {
    const k = norm(term); const chars = [...k];
    const seen = async (n) => (await suggest(p, c, chars.slice(0, n).join(''), warn)).some((s) => norm(s) === k);
    let hi = chars.length - 1;
    if (hi < 1 || !(await seen(hi))) {
      const ext = (await suggest(p, c, k, warn)).some((s) => norm(s).startsWith(k));
      return S.demandScore({ chars: null, extended: ext });
    }
    let lo = 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (await seen(mid)) hi = mid; else lo = mid + 1; }
    return S.demandScore({ chars: hi });
  }

  /** Finds where the project ranks. `depth` applies to web only: result pages to read, 1 credit each. */
  async function findRank (p, c, term, depth = 1) {
    if (isApp(p)) {
      const apps = await searchApps(p, c, term);
      const i = apps.findIndex((a) => isMine(p, a));
      return { apps, rank: i < 0 ? null : i + 1, checked: apps.length };
    }
    const out = { results: [], questions: [], related: [], rank: null, checked: 0, url: null };
    for (let page = 1; page <= depth; page++) {
      const r = await src.webSearch(term, { ...c, page });
      if (r.end) break;
      out.results.push(...r.results); out.checked = page * (r.per || 10);
      if (page === 1) { out.questions = r.questions; out.related = r.related; }
      const hit = p.target && r.results.find((x) => isMine(p, x));
      if (hit) { out.rank = hit.rank; out.url = hit.url; break; }
      if (!r.results.length) break;
    }
    return out;
  }
  async function enrich (p, c, apps, n) {
    if (p.platform === 'ios') return apps;
    const head = await Promise.all(apps.slice(0, n).map(async (a) => {
      try { return { ...a, ...(await src.playApp(a.id, c)) }; } catch { return a; }
    }));
    return [...head, ...apps.slice(n)];
  }

  const hits = (p, r) => (isApp(p) ? r.slice(0, 10).map((a) => ({ id: a.id, title: a.title, icon: a.icon }))
    : r.slice(0, 10).map((x) => ({ id: x.domain, title: x.title, url: x.url, home: (() => { try { return new URL(x.url).pathname === '/'; } catch { return false; } })() })));

  /** Relevance mixes your own wording with "do the same rivals show up here?", then the final scores are set. */
  function finish (p, list, mine, seeds) {
    const seen = new Map(); const withTop = list.filter((k) => k.top?.length);
    for (const k of withTop) for (const id of new Set(k.top.map((t) => t.id))) seen.set(id, (seen.get(id) || 0) + 1);
    const niche = new Set([...seen].filter(([id, n]) => n >= Math.max(2, withTop.length * 0.2) && !S.isGiant(id)).map(([id]) => id));
    for (const k of list) {
      if (mine) {
        const near = k.top?.length && niche.size ? k.top.filter((t) => niche.has(t.id)).length / k.top.length : null;
        k.relevance = near == null ? k.fit : Math.max(k.fit, Math.round(0.55 * k.fit + 45 * Math.min(1, near * 1.5)));
        // Words you typed yourself are relevant by definition, even if your page doesn't use them yet.
        k.relevance = Math.max(k.relevance, Math.round(60 * coverage(seeds.join(' '), k.term)));
      } else k.relevance = null;
      if (k.volume != null) k.demand = S.volumeScore(k.volume);
      k.opportunity = S.opportunity(k); if (k.brand && k.opportunity != null) k.opportunity = Math.round(k.opportunity * 0.4);
      k.intent = S.intentOf(k); if (!isApp(p)) k.aiRisk = AI.aiRisk(k);
      k.verdict = k.demand == null ? 'Incomplete' : S.verdict(k); k.updated = today();
    }
    return list;
  }

  async function research (p, cfg, { seeds, limit = 25, deep = false, exact = false }, emit = () => {}) {
    const c = ctx(p, cfg); const warnings = new Set();
    const warn = (m) => { if (!warnings.has(m)) { warnings.add(m); emit({ type: 'warning', message: m }); } };
    const useSerp = isApp(p) || !!c.rank;
    if (!useSerp) warn('Rankings and difficulty are off because no source for Google rankings is connected. Demand, intent and topics still work.');
    let mine = null;
    try { mine = await target(p, c); } catch (e) { warn(`Your ${isApp(p) ? 'app' : 'page'} could not be read: ${e.message}. Relevance was not scored.`); }

    const found = new Map();
    const add = (t, weight, from) => {
      const k = norm(t);
      if (k.length < 2 || words(k).length > 8) return;
      const x = found.get(k) || { term: k, weight: 0, from };
      x.weight += weight; found.set(k, x);
    };
    seeds = [...new Set(seeds.map(norm).filter(Boolean))].slice(0, exact ? 200 : 10);
    seeds.forEach((s) => add(s, 1000, 'you'));
    let done = 0;
    if (!exact) {
      const queries = seeds.flatMap((s) => [s,
        ...(p.platform === 'web' ? [...WEB_MODS.map((m) => `${m} ${s}`), ...TAIL_MODS.map((m) => `${s} ${m}`)] : [`${s} app`, `${s} for`, `free ${s}`]),
        ...(deep ? [...'abcdefghijklmnopqrstuvwxyz'].map((l) => `${s} ${l}`) : [])]);
      let failed = 0; let lastErr = '';
      await pool(queries, 3, async (q) => {
        try { (await suggest(p, c, q, warn)).forEach((t, i) => add(t, 10 - Math.min(i, 9) + (seeds.includes(q) ? 10 : 0), 'autocomplete')); } catch (e) { failed++; lastErr = e.message; }
        emit({ type: 'progress', stage: 'Finding keywords', done: ++done, total: queries.length });
      });
      if (failed) warn(`${failed} of ${queries.length} suggestion lookups failed (${lastErr}), so some keywords may be missing.`);
      if (isApp(p)) {
        // Phrases that several ranking apps put in their titles are proven store keywords.
        for (const s of seeds.slice(0, 3)) {
          try { phrases((await searchApps(p, c, s)).slice(0, 25).map((a) => a.title), 2, 12).forEach((x) => add(x.term, 6 + x.count, 'competitor titles')); } catch { /* reported when the seed is scored */ }
        }
      }
    }
    const picks = [...found.values()].sort((a, b) => b.weight - a.weight).slice(0, limit);

    let vol = null;
    const own = p.volumes || {}; const left = picks.map((x) => x.term).filter((t) => own[t] == null);
    if (Object.keys(own).length) vol = new Map(Object.entries(own));
    if (c.volume && left.length) {
      emit({ type: 'progress', stage: 'Getting search volumes', done: 0, total: 1 });
      try { vol = new Map([...(vol || []), ...(await src.searchVolume(left, c))]); } catch (e) { warn(`Search volume was not available: ${e.message}`); }
      if (vol && isApp(p) && picks.some((x) => vol.has(x.term))) warn('Volumes are Google Search numbers. Use them to compare app keywords, not as store search counts.');
    }
    const out = []; done = 0;
    await pool(picks, 4, async ({ term, from }) => {
      const k = { term, from, demand: null, difficulty: null, chance: null, fit: S.fitScore(mine, term), rank: null, checked: null, url: null, brand: false, error: null, top: [], volume: null, cpc: null, trend: null };
      const v = vol?.get(term); if (v?.volume != null) Object.assign(k, v);
      if (k.volume == null) { try { k.demand = await demand(p, c, term, warn); } catch (e) { k.error = `Demand: ${e.message}`; } } else k.demand = S.volumeScore(k.volume);
      if (useSerp) {
        try {
          const r = await findRank(p, c, term);
          k.rank = r.rank; k.checked = r.checked; k.url = r.url || null;
          if (isApp(p)) {
            const apps = await enrich(p, c, r.apps, 10);
            k.difficulty = S.asoDifficulty(apps, term, p.platform); k.chance = S.chanceScore(mine, apps, term, p.platform, r.rank);
            k.brand = S.looksLikeBrand(term, apps.map((a) => a.title), mine?.title); k.top = hits(p, apps);
          } else {
            k.difficulty = S.seoDifficulty(r.results, term);
            k.brand = S.looksLikeBrand(term, r.results.map((x) => x.title), mine?.title); k.top = hits(p, r.results);
          }
        } catch (e) { k.error = e.message; }
      }
      out.push(k); finish(p, [k], mine, seeds);
      emit({ type: 'keyword', keyword: k });
      emit({ type: 'progress', stage: 'Scoring keywords', done: ++done, total: picks.length });
    });
    finish(p, out, mine, seeds).forEach((keyword) => emit({ type: 'keyword', keyword }));
    const errs = out.filter((k) => k.error);
    if (errs.length) warn(`${errs.length} of ${out.length} keywords have missing data: ${errs[0].error}`);
    return { keywords: out, warnings: [...warnings] };
  }

  /** Starting keywords read from the site or listing itself. */
  async function seeds (p, cfg) {
    const t = await target(p, ctx(p, cfg)); if (!t) return { seeds: [], title: '' };
    const brand = norm(P.brandOf(t.title)); const own = isApp(p) ? brand : domainOf(p.target).split('.')[0];
    const heads = [t.title, t.summary, ...(t.h1 || []), ...(t.headings || []).slice(0, 20)];
    const body = norm(t.description);
    const list = phrases(heads, 1, 60).filter((x) => !hasPhrase(x.term, own) && x.term !== brand)
      .map((x) => ({ term: x.term, s: x.count * 2 + (hasPhrase(t.title, x.term) ? 4 : 0) + Math.min(4, body.split(x.term).length - 1) })).sort((a, b) => b.s - a.s);
    const out = []; for (const x of list) if (!out.some((y) => hasPhrase(y, x.term) || hasPhrase(x.term, y))) out.push(x.term);
    return { seeds: out.slice(0, 8), title: t.title, summary: t.summary, description: isApp(p) ? t.description : (t.h1 || [])[0] || '' };
  }

  async function crawlSite (p, cfg, max, emit = () => {}) {
    if (!p.target) throw new Error('Add your site to this project first.');
    const r = await src.crawl(p.target, max, (done, total) => emit({ type: 'progress', stage: 'Reading pages', done, total }));
    return { ...P.crawlAudit(r), more: r.more, date: today() };
  }

  /** Reads a rival's pages and lists the topics you have no page for. Needs no key. */
  async function contentGap (p, cfg, domain, emit = () => {}) {
    if (!p.target) throw new Error('Add your site to this project first.');
    const tick = (who) => (done, total) => emit({ type: 'progress', stage: `Reading ${who}`, done, total });
    const me = await src.crawl(p.target, 30, tick('your site')); const them = await src.crawl(domain, 40, tick(domainOf(domain)));
    const mine = me.pages.map((x) => `${x.title} ${x.h1.join(' ')} ${x.headings.join(' ')}`).join(' ');
    const brand = domainOf(domain).split('.')[0];
    const clean = (x) => (x.h1[0] && words(x.h1[0]).length >= 2 ? x.h1[0] : x.title.split(/\s[|–—-]\s/)[0]).slice(0, 120);
    const rows = them.pages.filter((x) => new URL(x.url).pathname !== '/').map((x) => ({ url: x.url, topic: clean(x), words: x.wordCount })).filter((x) => x.topic && !/privacy|terms|cookie|login|sign in|contact|about/i.test(x.topic) && coverage(mine, x.topic) < 0.6);
    const seen = new Set();
    return { domain: domainOf(domain), read: them.pages.length, mine: me.pages.length, topics: rows.filter((x) => !seen.has(norm(x.topic)) && seen.add(norm(x.topic))),
      phrases: phrases(them.pages.map((x) => `${x.title}. ${x.h1.join('. ')}. ${x.headings.join('. ')}`), 2, 60).filter((x) => !hasPhrase(mine, x.term) && !norm(x.term).replace(/ /g, '').includes(brand)).slice(0, 20) };
  }

  const brands = (p) => AI.trackedNames(p).own;
  /** A small picture of each followed competitor's listing or home page, to spot changes later. */
  async function watch (p, cfg) {
    const c = ctx(p, cfg); const pages = []; const failed = [];
    await pool(p.competitors || [], 2, async (id) => {
      try { const t = isApp(p) ? await getApp(p, c, id) : await src.fetchPage(id); pages.push({ id, title: t.title, summary: t.summary || '', extra: isApp(p) ? String(t.screenshots ?? '') : (t.h1[0] || ''), body: isApp(p) ? words(t.description).length : null }); } catch { failed.push(id); }
    });
    return { pages, failed };
  }

  async function askAll (p, cfg, engines = cfg.engines, emit = () => {}) {
    const prompts = p.ai?.prompts || []; if (!prompts.length) throw new Error('Add at least one question first.');
    const jobs = engines.flatMap((engine) => prompts.map((prompt) => ({ engine, prompt }))); const out = []; let done = 0; const bad = new Map();
    await pool(jobs, 4, async ({ engine, prompt }) => {
      if (!bad.has(engine.id)) {
        try { const r = { date: today(), engine: engine.id, name: engine.name, prompt, ...AI.readAnswer(p, await src.ask(engine.id, prompt, ctx(p, cfg))) }; out.push(r); emit({ type: 'answer', run: r }); } catch (e) { emit({ type: 'warning', message: `${prompt} (${engine.name}): ${e.message}` }); if (/rejected|limit|status 4|could not be reached/.test(e.message)) bad.set(engine.id, 1); }
      }
      emit({ type: 'progress', stage: 'Asking assistants', done: ++done, total: jobs.length });
    });
    return out;
  }
  async function readiness (p, cfg) {
    if (!p.target) throw new Error('Add your site or app to this project first.');
    if (isApp(p)) return AI.appReadiness(await target(p, ctx(p, cfg)));
    const r = await src.crawl(p.target, 12); return AI.siteReadiness(r.pages, r.files.robots.text);
  }

  /** Compares the same keywords across countries, to find where the project can grow. */
  async function markets (p, cfg, countries, terms, emit = () => {}) {
    if (!isApp(p) && !cfg.rank) throw new Error('Comparing Google by country needs a source for Google rankings. Add one in Data sources.');
    const c = ctx(p, cfg); let mine = null; try { mine = await target(p, c); } catch { /* chance is left empty */ }
    const cells = []; let done = 0; const jobs = countries.flatMap((country) => terms.map((term) => ({ country, term })));
    await pool(jobs, 3, async ({ country, term }) => {
      const cell = { country, term, rank: null, difficulty: null, chance: null };
      try {
        const r = await findRank(p, { ...c, country }, term); cell.rank = r.rank; cell.checked = r.checked;
        // Install counts are worldwide, so details already read for the home market are reused.
        if (isApp(p)) { const apps = await enrich(p, c, r.apps, 10); cell.difficulty = S.asoDifficulty(apps, term, p.platform); cell.chance = S.chanceScore(mine, apps, term, p.platform, r.rank); cell.top = r.apps[0]?.title; } else { cell.difficulty = S.seoDifficulty(r.results, term); cell.top = r.results[0]?.domain; }
      } catch (e) { cell.error = e.message; }
      cells.push(cell); emit({ type: 'progress', stage: 'Comparing countries', done: ++done, total: jobs.length });
    });
    const rows = countries.map((country) => {
      const l = cells.filter((x) => x.country === country); const ok = l.filter((x) => !x.error); const win = ok.map((x) => x.chance ?? (x.difficulty == null ? null : 100 - x.difficulty)).filter((x) => x != null);
      return { country, score: win.length ? Math.round(win.reduce((a, b) => a + b, 0) / win.length) : null, ranked: ok.filter((x) => x.rank).length, top10: ok.filter((x) => x.rank && x.rank <= 10).length, cells: l };
    }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    return { date: today(), terms, rows, errors: [...new Set(cells.map((x) => x.error).filter(Boolean))].slice(0, 3) };
  }

  /** A writing brief for one page. Built from what ranks and what people ask, with no AI writing. */
  async function brief (p, cfg, term) {
    if (isApp(p)) throw new Error('Briefs are for website projects.');
    const c = ctx(p, cfg); const notes = []; let r = { results: [], questions: [], related: [] };
    if (c.rank) { try { r = await findRank(p, c, term); } catch (e) { notes.push(e.message); } } else notes.push('Made without Google results. Connect a source for Google rankings to add competing pages and their topics.');
    const rivals = r.results.filter((x) => !isMine(p, x) && !S.isGiant(x.domain)).slice(0, 5);
    const pages = (await Promise.allSettled(rivals.map((x) => src.fetchPage(x.url)))).filter((x) => x.status === 'fulfilled' && x.value.wordCount > 150).map((x) => x.value);
    const asked = new Set(r.questions);
    for (const q of ['how', 'what', 'is', 'can', 'why']) { try { (await src.googleSuggest(`${q} ${term}`, c)).filter((s) => coverage(s, term) >= 0.99 && words(s).length >= 4).slice(0, 2).forEach((s) => asked.add(s[0].toUpperCase() + s.slice(1) + '?')); } catch { /* optional */ } }
    const k = p.keywords.find((x) => x.term === term) || { term, top: [] }; const cl = clusters(p).find((x) => x.terms.includes(term));
    const also = (cl?.terms || []).filter((t) => t !== term).slice(0, 10);
    const heads = phrases(pages.map((x) => `${x.h1.join('. ')}. ${x.headings.join('. ')}`), 2, 25).filter((x) => !hasPhrase(term, x.term)).slice(0, 12);
    const counts = pages.map((x) => x.wordCount).sort((a, b) => a - b); const mid = counts[Math.floor(counts.length / 2)];
    const links = (p.crawl?.pages || []).filter((x) => x.title && coverage(x.title, term) >= 0.5 && x.url !== r.url).slice(0, 5);
    const type = cl?.page || 'Landing page'; const T = P.titleCase(term); const li = (l) => l.map((x) => `- ${x}`).join('\n');
    const md = [`# Content brief: ${term}`, `**Page type:** ${type}  \n**Address:** /${term.replace(/ /g, '-')}  \n**Market:** ${p.country.toUpperCase()}, ${p.lang}${r.rank ? `  \n**You rank:** #${r.rank} with ${r.url}. Improve that page instead of making a new one.` : ''}`,
      `## Title and description\n- Title, under 60 characters: ${T} | ${P.brandOf((await target(p, c).catch(() => null))?.title) || domainOf(p.target || '') || p.name}\n- H1: ${T}\n- Description, 120–155 characters: the keyword, one clear benefit, one reason to click`,
      `## Start with the answer\nAnswer “${term}” in the first 40–60 words, before any introduction. Readers get it faster, and assistants can quote it.`,
      also.length && `## Also cover these searches\n${li(also)}`, asked.size && `## Questions to answer\nUse the relevant ones as H2 or H3 headings.\n\n${li([...asked].slice(0, 10))}`,
      heads.length && `## Topics the ranking pages share\n${li(heads.map((x) => `${x.term} (${x.count} of ${pages.length} pages)`))}`,
      `## Add something they don't have\nChoose at least one: your own data, a real example or screenshot, a tested comparison, a quote from someone who does this work, or a free tool. Without it, this page only repeats what already ranks.`,
      mid && `## Length\nThe ranking pages that could be read have about ${mid.toLocaleString('en-US')} words. Use that as a guide, not a target.`,
      links.length && `## Link to it from these pages\n${li(links.map((x) => `${x.title}: ${x.url}`))}`, rivals.length && `## Pages to beat\n${li(rivals.map((x) => `[${x.title}](${x.url})`))}`,
      `## Before you publish\n- [ ] The author is named and knows the subject\n- [ ] Facts have sources and an honest updated date\n- [ ] Two or more of your pages link here\n- [ ] The text is in the HTML without JavaScript`].filter(Boolean).join('\n\n');
    return { markdown: md + '\n', notes, kw: k.term };
  }

  async function checkLinks (p, urls, emit = () => {}) {
    if (!p.target) throw new Error('Add your site to this project first.');
    const out = []; let done = 0;
    await pool(urls, 3, async (url) => {
      let r; try { r = { url, ...L.checkLink(await src.fetchPage(url), p.target, brands(p)) }; } catch (e) { r = { url, state: 'error', error: e.message }; }
      out.push({ ...r, date: today() }); emit({ type: 'progress', stage: 'Checking links', done: ++done, total: urls.length });
    });
    return out;
  }
  /** Finds pages that could link to you: lists and comparisons in your topic. */
  async function prospects (p, cfg, emit = () => {}) {
    const c = ctx(p, cfg); if (!c.rank) throw new Error('Finding link opportunities needs a source for Google rankings. Add one in Data sources.');
    if (!p.target) throw new Error('Add your site to this project first.');
    const rivals = p.competitors || []; const top = clusters(p).slice(0, 3).map((x) => x.name);
    const qs = [...rivals.slice(0, 3).map((r) => `${r.split('.')[0]} alternatives`), ...top.flatMap((t) => [`best ${t.replace(/^best /, '')}`, `${t} list`]), `"${brands(p)[0]}" -site:${domainOf(p.target)}`].slice(0, 8);
    if (qs.length < 2) throw new Error('Research some keywords or follow a competitor first, so there is something to search for.');
    const seen = new Map(); let done = 0;
    await pool(qs, 2, async (q) => { try { (await src.webSearch(q, c)).results.forEach((x) => { if (!sameSite(x.url, p.target) && !seen.has(x.url)) seen.set(x.url, x); }); } catch (e) { emit({ type: 'warning', message: e.message }); } emit({ type: 'progress', stage: 'Searching for pages', done: ++done, total: qs.length }); });
    const list = [...seen.values()].filter((x) => !/youtube|reddit|quora|facebook|instagram|tiktok|x\.com|twitter|play\.google|apps\.apple/.test(x.domain)).slice(0, 50); const out = []; done = 0;
    await pool(list, 4, async (x) => { try { const r = L.prospect(await src.fetchPage(x.url), x, p, brands(p), rivals); if (r) out.push(r); } catch { /* unreadable pages are skipped */ } emit({ type: 'progress', stage: 'Reading pages', done: ++done, total: list.length }); });
    return { date: today(), read: list.length, rows: out.sort((a, b) => b.score - a.score).slice(0, 60) };
  }
  async function backlinkGap (p, cfg, emit = () => {}) {
    if (!cfg.links) throw new Error('The link gap needs a DataForSEO login. Add one in Data sources.');
    if (!p.target) throw new Error('Add your site to this project first.');
    const rivals = (p.competitors || []).slice(0, 3); if (!rivals.length) throw new Error('Follow at least one competitor first.');
    const got = []; let done = 0;
    for (const d of [domainOf(p.target), ...rivals]) { got.push({ id: d, ...(await src.referringDomains(d, cfg)) }); emit({ type: 'progress', stage: 'Reading link data', done: ++done, total: rivals.length + 1 }); }
    const [me, ...them] = got;
    return { date: today(), totals: got.map((x) => ({ id: x.id, total: x.total })), mine: me.rows.slice(0, 200), rows: L.linkGap(me.rows, them) };
  }

  /** A small live request that proves a built-in source works. */
  async function tryProvider (job, c, id) {
    if (job === 'rank') { const r = await src.webSearch('habit tracker', c); if (!r.results.length) throw new Error('It answered, but with no results.'); return `Works. First result: ${r.results[0].title} (${r.results[0].domain})`; }
    if (job === 'volume') { const v = (await src.searchVolume(['habit tracker'], c)).get('habit tracker'); if (!v) throw new Error('It answered, but with no volume.'); return `Works. “habit tracker” has ${v.volume?.toLocaleString('en-US') ?? 'no recorded'} searches a month.`; }
    if (job === 'links') return `Works. ${(await src.referringDomains('example.com', c)).total.toLocaleString('en-US')} sites link to example.com.`;
    const a = await src.ask(id, 'Name one habit tracker app in one short sentence.', c); return `Works. It answered: ${a.text.slice(0, 160)}`;
  }
  async function reviews (p, cfg, id) {
    if (!id) throw new Error('Add your app to this project first.');
    const c = ctx(p, cfg);
    const [list, app] = await Promise.all([p.platform === 'ios' ? src.appleReviews(id, c) : src.playReviews(id, c), getApp(p, c, id)]);
    return { id, title: app.title, rating: app.rating, ratings: app.ratings, ...reviewInsights(list) };
  }

  async function checkRanks (p, cfg, terms, emit = () => {}) {
    const c = ctx(p, cfg); const out = []; let done = 0;
    if (!p.target) throw new Error('Add your site or app to this project first.');
    if (!isApp(p) && !c.rank) throw new Error('Google rank tracking needs a source for Google rankings. Add one in Data sources.');
    await pool(terms, 2, async (term) => {
      let r;
      try { const x = await findRank(p, c, term, 3); r = { term, date: today(), rank: x.rank, checked: x.checked, top: hits(p, x.apps || x.results) }; } catch (e) { r = { term, error: e.message }; }
      out.push(r); emit({ type: 'rank', ...r });
      emit({ type: 'progress', stage: 'Checking ranks', done: ++done, total: terms.length });
    });
    return out;
  }

  async function plan (p, cfg, term) {
    const c = ctx(p, cfg); const warnings = [];
    let mine = null;
    try { mine = await target(p, c); } catch (e) { warnings.push(`Your ${isApp(p) ? 'app' : 'page'} could not be read: ${e.message}`); }
    if (!p.target) warnings.push('Add your site or app to this project to get actions written for it.');
    if (isApp(p)) {
      const r = await findRank(p, c, term);
      const top = await enrich(p, c, r.apps, 10);
      return { ...P.asoPlan({ keyword: term, target: mine, top, rank: r.rank, checked: r.checked, platform: p.platform }), warnings };
    }
    let r = { results: [], questions: [], rank: null, checked: 0 }; let pages = [];
    if (c.rank) {
      try { r = await findRank(p, c, term); } catch (e) { warnings.push(e.message); }
      if (r.url && mine) { try { mine = await src.fetchPage(r.url); } catch { /* keep the main page */ } }
      const rivals = r.results.filter((x) => !isMine(p, x) && !S.isGiant(x.domain)).slice(0, 4);
      const got = await Promise.allSettled(rivals.map((x) => src.fetchPage(x.url)));
      pages = got.filter((g) => g.status === 'fulfilled' && g.value.wordCount > 80).map((g) => g.value);
      if (rivals.length && pages.length < 2) warnings.push('Fewer than two competing pages could be read, so missing topics are not shown.');
    } else warnings.push('Connect a source for Google rankings to compare your page with the pages that rank now.');
    return { ...P.seoPlan({ keyword: term, target: mine, results: r.results, pages, questions: r.questions, rank: r.rank, checked: r.checked, ownDomain: p.target, rankingUrl: r.url, hasSerp: !!c.rank }), page: mine?.url, warnings };
  }

  async function audit (p, cfg) {
    if (!p.target) throw new Error('Add your site or app to this project first.');
    const c = ctx(p, cfg); const t = await target(p, c);
    const best = (p.keywords || []).filter((k) => !k.brand && k.opportunity != null).sort((a, b) => b.opportunity - a.opportunity).map((k) => k.term);
    if (isApp(p)) return { ...P.appAudit(t, p.platform, best), title: t.title, url: t.url };
    return { ...P.siteAudit(t, await src.fetchSiteFiles(p.target)), title: t.title, url: t.url };
  }
  return { research, checkRanks, plan, audit, seeds, crawlSite, contentGap, reviews, watch, askAll, readiness, markets, brief, checkLinks, prospects, backlinkGap, tryProvider, target: (p, cfg) => target(p, ctx(p, cfg)) };
}
