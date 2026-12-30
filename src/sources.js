// All network access lives here. Each host has its own queue so we stay polite and avoid blocks.
import gplay from 'google-play-scraper';
import * as cheerio from 'cheerio';
import { domainOf, sameSite } from './text.js';
import { blocksEverything } from './robots.js';
import { callCustom, parseCustom, canPage } from './custom.js';

const GAP = { google: 120, play: 220, apple: 3100, serper: 60, site: 120, volume: 5000, backlinks: 300, gemini: 4500, perplexity: 1300, openai: 1000, claude: 1000, custom: 300 }; // Apple allows about 20 calls a minute
const TTL = 60 * 60 * 1000;
const cache = new Map();
const tails = {};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function queued (host, fn) {
  const run = (tails[host] || Promise.resolve()).then(fn);
  tails[host] = run.catch(() => {}).then(() => sleep(GAP[host]));
  return run;
}
function cached (key, host, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  if (cache.size > 5000) cache.clear();
  const value = queued(host, fn);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}
export const clearCache = () => cache.clear();

async function get (url, opts = {}) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(15000), ...opts });
  } catch (e) {
    throw new Error(`${domainOf(url)} could not be reached (${e.cause?.code || e.name})`);
  }
  if (!res.ok) throw Object.assign(new Error(`${domainOf(url)} answered with status ${res.status}`), { status: res.status });
  return res;
}
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; RankPilot/1.0; local SEO audit)' };

export function googleSuggest (q, { country, lang }) {
  return cached(`gs|${country}|${lang}|${q}`, 'google', async () => {
    const u = `https://suggestqueries.google.com/complete/search?client=chrome&ie=utf-8&oe=utf-8&hl=${lang}&gl=${country}&q=${encodeURIComponent(q)}`;
    const data = JSON.parse(await (await get(u)).text());
    const types = data[4]?.['google:suggesttype'] || [];
    return data[1].filter((_, i) => !types[i] || types[i] === 'QUERY');
  });
}

const playOpts = { requestOptions: { timeout: { request: 15000 }, retry: { limit: 1 } } };
export function playSuggest (term, { country, lang }) {
  return cached(`ps|${country}|${lang}|${term}`, 'play', async () => (await gplay.suggest({ term, country, lang, ...playOpts })).filter(Boolean));
}
const playShape = (a) => ({
  id: a.appId, title: a.title, summary: a.summary || '', description: a.description || '', developer: a.developer,
  icon: a.icon, url: a.url, rating: a.score || null, ratings: a.ratings ?? null,
  installs: a.maxInstalls ?? a.minInstalls ?? null, updated: a.updated || null,
  screenshots: a.screenshots?.length ?? null, video: a.video ? true : null, category: a.genre || null
});
export function playSearch (term, { country, lang }) {
  return cached(`pq|${country}|${lang}|${term}`, 'play', async () => {
    const list = await gplay.search({ term, country, lang, num: 50, ...playOpts });
    if (!list.length) throw new Error('Google Play returned no results (either none exist or the page layout changed)');
    return list.map(playShape);
  });
}
export function playApp (id, { country, lang }) {
  return cached(`pa|${country}|${lang}|${id}`, 'play', async () => playShape(await gplay.app({ appId: id, country, lang, ...playOpts })));
}

const appleShape = (a) => ({
  id: String(a.trackId), bundleId: a.bundleId, title: a.trackName, summary: '', description: a.description || '',
  developer: a.sellerName, icon: a.artworkUrl100, url: a.trackViewUrl, rating: a.averageUserRating || null,
  ratings: a.userRatingCount ?? 0, installs: null, updated: Date.parse(a.currentVersionReleaseDate) || null,
  screenshots: a.screenshotUrls?.length ?? null, video: null, category: a.primaryGenreName || null
});
export function appleSearch (term, { country }) {
  return cached(`aq|${country}|${term}`, 'apple', async () => {
    const u = `https://itunes.apple.com/search?entity=software&limit=200&country=${country}&term=${encodeURIComponent(term)}`;
    return (await (await get(u)).json()).results.map(appleShape);
  });
}
export function appleApp (id, { country }) {
  return cached(`aa|${country}|${id}`, 'apple', async () => {
    const key = /^\d+$/.test(id) ? 'id' : 'bundleId';
    const d = await (await get(`https://itunes.apple.com/lookup?country=${country}&${key}=${encodeURIComponent(id)}`)).json();
    if (!d.results.length) throw new Error('App not found in this country\'s App Store');
    return appleShape(d.results[0]);
  });
}

const refuse = (name) => (e) => {
  if (e.status === 401 || e.status === 403) throw new Error(`${name} rejected the key. Check it in Data sources.`);
  if (e.status === 400 || e.status === 402 || e.status === 429) throw new Error(`${name} refused the search. Your credits may be used up, or you hit its rate limit.`);
  throw e;
};
const shape = (rows, page) => rows.filter((r) => r.url).map((r, i) => ({ title: r.title || '', url: r.url, domain: domainOf(r.url), snippet: r.snippet || '', rank: (page - 1) * 10 + i + 1 }));
const RANK = {
  async serper (term, c, page) {
    const d = await (await get('https://google.serper.dev/search', { method: 'POST', headers: { 'X-API-KEY': c.serperKey, 'content-type': 'application/json' }, body: JSON.stringify({ q: term, gl: c.country, hl: c.lang, page }) }).catch(refuse('Serper'))).json();
    return { results: shape((d.organic || []).map((r) => ({ title: r.title, url: r.link, snippet: r.snippet })), page), questions: (d.peopleAlsoAsk || []).map((x) => x.question), related: (d.relatedSearches || []).map((x) => x.query) };
  },
  async serpapi (term, c, page) {
    const u = new URL('https://serpapi.com/search.json'); for (const [k, v] of Object.entries({ engine: 'google', q: term, gl: c.country, hl: c.lang, start: (page - 1) * 10, api_key: c.serpapiKey })) u.searchParams.set(k, v);
    const d = await (await get(u.href).catch(refuse('SerpApi'))).json();
    if (d.error && !/hasn't returned any results/i.test(d.error)) throw new Error(`SerpApi: ${d.error}`);
    return { results: shape((d.organic_results || []).map((r) => ({ title: r.title, url: r.link, snippet: r.snippet })), page), questions: (d.related_questions || []).map((x) => x.question).filter(Boolean), related: (d.related_searches || []).map((x) => x.query).filter(Boolean) };
  },
  async dataforseo (term, c, page) {
    // DataForSEO counts depth from the top, so later pages are cut out of a deeper answer.
    const r = await dfs('serp/google/organic/live/regular', { keyword: term, location_name: regionName(c.country), language_code: c.lang, depth: page * 10 }, c);
    const all = (r.items || []).filter((x) => x.type === 'organic').sort((a, b) => a.rank_group - b.rank_group);
    return { results: shape(all.slice((page - 1) * 10, page * 10).map((x) => ({ title: x.title, url: x.url, snippet: x.description })), page), questions: [], related: [] };
  }
};
const regionName = (c) => new Intl.DisplayNames(['en'], { type: 'region' }).of(c.toUpperCase());
const custom = (c, id) => { const s = (c.custom || []).find((x) => `custom:${x.id}` === id); if (!s) throw new Error('That custom source was removed. Choose another in Data sources.'); return s; };
/** One page of search results (usually 10) from the source chosen for rankings. */
export function webSearch (term, { page = 1, ...c }) {
  const id = c.rank?.id; if (!id) return Promise.reject(new Error('No source for Google rankings is connected. Add one in Data sources.'));
  return cached(`ws|${id}|${c.country}|${c.lang}|${page}|${term}`, id.startsWith('custom') ? 'custom' : 'serper', async () => {
    if (!id.startsWith('custom')) return RANK[id](term, c, page);
    const s = custom(c, id); if (page > 1 && !canPage(s)) return { results: [], questions: [], related: [], per: s.perPage, end: true };
    const v = { keyword: term, country: c.country, lang: c.lang, page }; return parseCustom(s, await callCustom(s, v), v);
  });
}

export const cleanUrl = (u) => { const x = new URL(u); x.hash = ''; for (const k of [...x.searchParams.keys()]) if (/^(utm_|gclid|fbclid|ref$)/.test(k)) x.searchParams.delete(k); return x.href.replace(/\/$/, ''); };

export function parsePage (html, url, status = 200) {
  const $ = cheerio.load(html); const host = domainOf(url);
  const attr = (sel, a) => $(sel).first().attr(a)?.trim() || '';
  const title = $('head title').first().text().trim();
  const summary = attr('meta[name="description" i]', 'content');
  const schema = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const j = JSON.parse($(el).text());
      for (const x of [j].flat().flatMap((o) => o?.['@graph'] || [o])) if (x?.['@type']) schema.push(...[x['@type']].flat());
    } catch { schema.push('INVALID'); }
  });
  const robotsMeta = attr('meta[name="robots" i]', 'content');
  const canonical = attr('link[rel="canonical"]', 'href');
  const lang = attr('html', 'lang'); const viewport = !!$('meta[name="viewport"]').length;
  const og = !!$('meta[property="og:title"]').length && !!$('meta[property="og:image"]').length;
  const ld = $('script[type="application/ld+json"]').text();
  const dated = /"date(Modified|Published)"/.test(ld) || !!$('meta[property="article:modified_time"],meta[property="article:published_time"],time[datetime]').length;
  const about = /"(Organization|SoftwareApplication|MobileApplication|WebApplication|Product|LocalBusiness|Corporation|OnlineBusiness)"/.test(ld);
  const out = $('a[href]').map((_, el) => { try { const u = new URL($(el).attr('href'), url); return /^https?:$/.test(u.protocol) && domainOf(u.href) !== host ? { url: u.href, rel: $(el).attr('rel') || '', text: $(el).text().replace(/\s+/g, ' ').trim() || $(el).find('img').attr('alt') || '' } : null; } catch { return null; } }).get().slice(0, 1500);
  $('script,style,noscript,template,svg').remove();
  // Separate block elements so words in neighbouring tags don't fuse together.
  $('h1,h2,h3,h4,p,li,div,section,td,br,a,button').append(' ');
  const text = (sel) => $(sel).map((_, el) => $(el).text().replace(/\s+/g, ' ').trim()).get().filter(Boolean);
  const imgs = $('img');
  const links = [...new Set($('a[href]').map((_, el) => {
    try { const u = new URL($(el).attr('href'), url); return /^https?:$/.test(u.protocol) && domainOf(u.href) === host ? cleanUrl(u.href) : null; } catch { return null; }
  }).get().filter(Boolean))];
  const body = $('body').text().replace(/\s+/g, ' ').trim();
  return {
    url, status, title, summary, h1: text('h1'), headings: text('h2,h3'), description: body,
    wordCount: body ? body.split(' ').length : 0, canonical, noindex: /noindex/i.test(robotsMeta), lang, viewport, og,
    schema: [...new Set(schema)], images: imgs.length, imagesNoAlt: imgs.filter((_, el) => $(el).attr('alt') === undefined).length,
    internalLinks: links.length, links, out, dated, about, snippetBlocked: /nosnippet|max-snippet:\s*0\b/i.test(robotsMeta),
    questions: text('h2,h3,h4,summary,dt').filter((h) => /\?\s*$/.test(h) || /^(how|what|why|when|where|who|which|can|does|is|are|do)\b/i.test(h)).length
  };
}
export function fetchPage (url) {
  const u = /^https?:/i.test(url) ? url : `https://${url}`;
  return cached(`pg|${u}`, 'site', async () => {
    const started = Date.now();
    const res = await get(u, { headers: UA });
    if (!/html/i.test(res.headers.get('content-type') || 'html')) throw new Error('That address is not a web page');
    const ms = Date.now() - started;
    const html = (await res.text()).slice(0, 3_000_000);
    const page = parsePage(html, res.url || u, res.status);
    if (/noindex/i.test(res.headers.get('x-robots-tag') || '')) page.noindex = true;
    return { ...page, ms, bytes: html.length, redirected: cleanUrl(page.url) !== cleanUrl(u) };
  });
}
export async function fetchSiteFiles (url) {
  const origin = new URL(/^https?:/i.test(url) ? url : `https://${url}`).origin;
  const read = async (p) => {
    try { return { ok: true, text: await (await get(origin + p, { headers: UA })).text() }; } catch (e) { return { ok: false, missing: e.status === 404 || e.status === 410, text: '' }; }
  };
  const robots = await read('/robots.txt');
  const listed = robots.text.match(/^\s*sitemap:\s*(\S+)/im)?.[1];
  const readAbs = async (u) => { try { return await (await get(u, { headers: UA })).text(); } catch { return ''; } };
  const first = listed && sameSite(listed, origin) ? { ok: true, text: await readAbs(listed) } : await read('/sitemap.xml');
  const locs = (t) => [...t.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map((m) => m[1].replace(/&amp;/g, '&')).filter((u) => sameSite(u, origin));
  let urls = locs(first.text);
  if (/<sitemapindex/i.test(first.text)) urls = (await Promise.all(urls.slice(0, 5).map(readAbs))).flatMap(locs);
  const ok = /<(urlset|sitemapindex)/i.test(first.text);
  return { robots, sitemap: { ok, missing: !ok && (!!first.missing || first.ok) }, urls: urls.slice(0, 5000), blocksAll: blocksEverything(robots.text) };
}
export { blocksEverything };

const review = (r) => ({ score: r.score, text: String(r.text || '').slice(0, 1500), date: r.date || null });
export function playReviews (id, { country, lang }) {
  return cached(`pr|${country}|${lang}|${id}`, 'play', async () =>
    (await gplay.reviews({ appId: id, country, lang, num: 300, sort: gplay.sort.NEWEST, ...playOpts })).data.map(review));
}
/** Apple's feed often answers "OK" with no reviews for apps that have many, so an empty answer is retried and never trusted. */
export const APPLE_EMPTY = 'Apple\'s review feed returned nothing. This is a known Apple problem, not proof that the app has no reviews. Try again later, or read them in App Store Connect.';
export function parseAppleReviews (d) {
  return [d?.feed?.entry || []].flat().filter((e) => e['im:rating']).map((e) => review({ score: +e['im:rating'].label, text: `${e.title?.label || ''}. ${e.content?.label || ''}`, date: e.updated?.label }));
}
export async function appleReviews (id, c) {
  const num = /^\d+$/.test(id) ? id : (await appleApp(id, c)).id;
  const page = (n) => cached(`ar|${c.country}|${num}|${n}`, 'apple', async () => {
    const r = parseAppleReviews(await (await get(`https://itunes.apple.com/${c.country}/rss/customerreviews/page=${n}/id=${num}/sortby=mostrecent/json`)).json());
    if (!r.length) throw new Error(APPLE_EMPTY); // errors are not cached, so the next try asks Apple again
    return r;
  });
  let first = null;
  for (let i = 0; i < 3 && !first; i++) { try { first = await page(1); } catch (e) { if (e.message !== APPLE_EMPTY || i === 2) throw e; } }
  const more = await Promise.allSettled([page(2), page(3)]);
  return [...first, ...more.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))];
}

/** Monthly searches from the source chosen for volume. DataForSEO charges once for up to 1,000 keywords. */
export function searchVolume (terms, c) {
  const id = c.volume?.id; const list = terms.filter((t) => t.length <= 80 && t.split(' ').length <= 10).slice(0, 1000);
  return cached(`sv|${id}|${c.country}|${c.lang}|${list.join('|')}`, 'volume', async () => {
    if (!id?.startsWith('custom')) { const d = await dfs('keywords_data/google_ads/search_volume/live', { keywords: list, location_name: regionName(c.country), language_code: c.lang }, c, true); return parseVolume(d); }
    const s = custom(c, id); const base = { country: c.country, lang: c.lang };
    if (/\{keywords\}/.test(s.body)) return parseCustom(s, await callCustom(s, { ...base, keyword: list[0], keywords: list }), { keyword: list[0] });
    const out = new Map(); let bad = null; let i = 0;
    await Promise.all([1, 2, 3].map(async () => { while (i < list.length && !(bad && !out.size)) { const keyword = list[i++]; try { for (const [k, v] of parseCustom(s, await callCustom(s, { ...base, keyword }), { keyword })) out.set(k, v); } catch (e) { bad = e; } } }));
    if (!out.size && bad) throw bad; return out;
  });
}
export function parseVolume (result) {
  const rows = (result || []).flatMap((r) => r?.items || [r]).filter((r) => r?.keyword);
  return new Map(rows.map((r) => {
    const m = r.monthly_searches;
    const months = Array.isArray(m) ? m.map((x) => [`${x.year}-${String(x.month).padStart(2, '0')}`, x.search_volume]) : Object.entries(m || {});
    return [r.keyword.toLowerCase(), { volume: r.search_volume ?? null, cpc: r.cpc ?? null, trend: months.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1] ?? 0) }];
  }));
}

/** Reads up to `max` pages of one site, starting at the home page and the sitemap. */
export async function crawl (start, max, onPage = () => {}) {
  const home = cleanUrl(/^https?:/i.test(start) ? start : `https://${start}`);
  const files = await fetchSiteFiles(home);
  const deny = robotsRules(files.robots.text);
  const allowed = (u) => { const p = new URL(u).pathname; return !deny.some((d) => p.startsWith(d)); };
  const pages = []; const failed = []; const from = new Map([[home, null]]); const queue = [home]; const linked = new Set([home]);
  const skip = /\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|mp3|css|js|xml|ico|apk|dmg|json|txt)$/i;
  const push = (u, src) => { if (!from.has(u) && allowed(u) && !skip.test(new URL(u).pathname)) { from.set(u, src); queue.push(u); } };
  let seeded = false; let active = 0;
  const step = async () => {
    while (pages.length + failed.length + active < max) {
      if (!queue.length && !seeded) { seeded = true; files.urls.slice(0, max * 2).forEach((u) => { try { push(cleanUrl(u), 'sitemap'); } catch { /* bad entry */ } }); }
      const u = queue.shift();
      if (!u) { if (!active) return; await sleep(50); continue; }
      active++;
      try {
        const p = await fetchPage(u);
        if (sameSite(p.url, home)) { pages.push({ ...p, requested: u }); p.links.forEach((l) => { linked.add(l); push(l, u); }); }
      } catch (e) {
        if (!pages.length && u === home) throw e;
        if (!/not a web page/.test(e.message)) failed.push({ url: u, status: e.status || null, error: e.message, from: from.get(u) });
      } finally { active--; }
      onPage(pages.length + failed.length, Math.min(max, from.size));
    }
  };
  await Promise.all([step(), step(), step()]);
  return { pages, failed, files, linked, more: queue.length > 0 };
}
/** Path prefixes blocked for everyone (simple rules only; wildcard rules are ignored). */
export function robotsRules (txt) {
  const out = []; let on = false; let agents = false;
  for (const raw of String(txt || '').split('\n')) {
    const m = raw.replace(/#.*/, '').match(/^\s*(user-agent|disallow)\s*:\s*(.*?)\s*$/i); if (!m) continue;
    if (m[1].toLowerCase() === 'user-agent') { on = (agents && on) || m[2] === '*'; agents = true; } else { agents = false; if (on && m[2] && !/[*$]/.test(m[2])) out.push(m[2]); }
  }
  return out;
}

async function dfs (path, body, c, whole = false) {
  let d;
  try {
    d = await (await get(`https://api.dataforseo.com/v3/${path}`, { method: 'POST', signal: AbortSignal.timeout(60000), headers: { authorization: 'Basic ' + Buffer.from(`${c.dfsLogin}:${c.dfsPassword}`).toString('base64'), 'content-type': 'application/json' }, body: JSON.stringify([body]) })).json();
  } catch (e) {
    if (e.status === 401) throw new Error('DataForSEO rejected the login. Use the API login and password from its dashboard.');
    if (e.status === 402) throw new Error('Your DataForSEO balance is empty.');
    throw e;
  }
  const t = d.tasks?.[0]; if (!t || t.status_code !== 20000) throw new Error(`DataForSEO: ${t?.status_message || d.status_message || 'no answer'}`);
  return whole ? t.result : t.result?.[0] || {};
}
/** Sites that link to a domain, strongest first. One paid request. */
export function referringDomains (domain, c) {
  return cached(`rd|${domain}`, 'backlinks', async () => {
    const r = await dfs('backlinks/referring_domains/live', { target: domainOf(domain), limit: 1000, order_by: ['rank,desc'], backlinks_status_type: 'live' }, c);
    return { total: r.total_count ?? r.items?.length ?? 0, rows: (r.items || []).map((x) => ({ domain: String(x.domain).replace(/^www\./, ''), rank: x.rank ?? 0, links: x.backlinks ?? 0, spam: x.backlinks_spam_score ?? null })) };
  });
}

const explain = (name) => (e) => {
  if ([400, 401, 403, 404].includes(e.status)) throw new Error(`${name} rejected the request. Check the API key and model name${name === 'Gemini' ? ', and that billing is on, because Google Search grounding needs a paid project' : ''}.`);
  if (e.status === 429) throw new Error(`${name} says you reached its limit. Try again later.`);
  throw e;
};
/** Asks an AI assistant that searches the web. Answers are never cached: they change from one ask to the next. */
export const askAi = {
  gemini: (q, c) => queued('gemini', async () => {
    const d = await (await get(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.geminiModel || 'gemini-flash-latest')}:generateContent`, { method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'x-goog-api-key': c.geminiKey, 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: q }] }], tools: [{ google_search: {} }] }) }).catch(explain('Gemini'))).json();
    return readGemini(d);
  }),
  perplexity: (q, c) => queued('perplexity', async () => {
    const d = await (await get('https://api.perplexity.ai/chat/completions', { method: 'POST', signal: AbortSignal.timeout(90000), headers: { authorization: `Bearer ${c.perplexityKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: c.perplexityModel || 'sonar', messages: [{ role: 'user', content: q }] }) }).catch(explain('Perplexity'))).json();
    const text = d.choices?.[0]?.message?.content; if (!text) throw new Error('Perplexity sent no answer');
    return { text, sources: d.search_results?.map((x) => x.url) || d.citations || [] };
  }),
  openai: (q, c) => queued('openai', async () => readOpenai(await (await get('https://api.openai.com/v1/responses', { method: 'POST', signal: AbortSignal.timeout(120000), headers: { authorization: `Bearer ${c.openaiKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: c.openaiModel, tools: [{ type: 'web_search' }], input: q }) }).catch(explain('OpenAI'))).json())),
  claude: (q, c) => queued('claude', async () => readClaude(await (await get('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(120000), headers: { 'x-api-key': c.claudeKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: c.claudeModel, max_tokens: 2048, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }], messages: [{ role: 'user', content: q }] }) }).catch(explain('Claude'))).json()))
};
/** Asks one assistant, built in or custom. */
export function ask (id, q, c) {
  if (!id.startsWith('custom')) return askAi[id](q, c);
  const s = custom(c, id); const v = { keyword: q, country: c.country || 'us', lang: c.lang || 'en' };
  return queued('custom', async () => parseCustom(s, await callCustom(s, v), v));
}
export function readOpenai (d) {
  const parts = (d.output || []).filter((x) => x.type === 'message').flatMap((x) => x.content || []); const text = parts.map((x) => x.text || '').join('');
  if (!text) throw new Error('OpenAI sent no answer');
  return { text, sources: parts.flatMap((x) => x.annotations || []).filter((a) => a.type === 'url_citation').map((a) => a.url) };
}
export function readClaude (d) {
  const parts = (d.content || []).filter((x) => x.type === 'text'); const text = parts.map((x) => x.text).join('');
  if (!text) throw new Error('Claude sent no answer');
  return { text, sources: parts.flatMap((x) => x.citations || []).map((x) => x.url).filter(Boolean) };
}
export function readGemini (d) {
  const x = d.candidates?.[0]; const text = (x?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  if (!text) throw new Error('Gemini sent no answer');
  // Gemini hides source addresses behind redirects; the title holds the site's domain.
  return { text, sources: (x.groundingMetadata?.groundingChunks || []).map((g) => (/^[\w-]+(\.[\w-]+)+$/.test(g.web?.title || '') ? `https://${g.web.title}` : g.web?.uri)).filter(Boolean) };
}
