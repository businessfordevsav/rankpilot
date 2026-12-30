// All network access lives here. Each host has its own queue so we stay polite and avoid blocks.
import gplay from 'google-play-scraper';
import * as cheerio from 'cheerio';
import { domainOf, sameSite } from './text.js';
import { blocksEverything } from './robots.js';

const GAP = { google: 120, play: 220, apple: 3100, serper: 60, site: 120, volume: 5000, backlinks: 300, gemini: 4500, perplexity: 1300 }; // Apple allows about 20 calls a minute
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

/** One page = 10 Google results = 1 Serper credit. */
export function webSearch (term, { country, lang, serperKey, page = 1 }) {
  return cached(`ws|${country}|${lang}|${page}|${term}`, 'serper', async () => {
    let res;
    try {
      res = await get('https://google.serper.dev/search', {
        method: 'POST', headers: { 'X-API-KEY': serperKey, 'content-type': 'application/json' },
        body: JSON.stringify({ q: term, gl: country, hl: lang, page })
      });
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw new Error('Serper rejected the API key. Check it in Settings.');
      if (e.status === 400 || e.status === 429) throw new Error('Serper refused the search. Your credits may be used up, or you hit the rate limit.');
      throw e;
    }
    const d = await res.json();
    return {
      results: (d.organic || []).map((r, i) => ({ title: r.title || '', url: r.link, domain: domainOf(r.link), snippet: r.snippet || '', rank: (page - 1) * 10 + i + 1 })),
      questions: (d.peopleAlsoAsk || []).map((x) => x.question),
      related: (d.relatedSearches || []).map((x) => x.query)
    };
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

/** Google Ads monthly volume through DataForSEO. One paid request covers up to 1,000 keywords. */
export function searchVolume (terms, { country, lang, dfsLogin, dfsPassword }) {
  const list = terms.filter((t) => t.length <= 80 && t.split(' ').length <= 10).slice(0, 1000);
  return cached(`sv|${country}|${lang}|${list.join('|')}`, 'volume', async () => {
    let d;
    try {
      d = await (await get('https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live', {
        method: 'POST', signal: AbortSignal.timeout(60000),
        headers: { authorization: 'Basic ' + Buffer.from(`${dfsLogin}:${dfsPassword}`).toString('base64'), 'content-type': 'application/json' },
        body: JSON.stringify([{ keywords: list, location_name: new Intl.DisplayNames(['en'], { type: 'region' }).of(country.toUpperCase()), language_code: lang }])
      })).json();
    } catch (e) {
      if (e.status === 401) throw new Error('DataForSEO rejected the login. Use the API login and password from its dashboard.');
      if (e.status === 402) throw new Error('Your DataForSEO balance is empty.');
      throw e;
    }
    const task = d.tasks?.[0];
    if (!task || task.status_code !== 20000) throw new Error(`DataForSEO: ${task?.status_message || d.status_message || 'no answer'}`);
    return parseVolume(task.result);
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

async function dfs (path, body, c) {
  let d;
  try {
    d = await (await get(`https://api.dataforseo.com/v3/${path}`, { method: 'POST', signal: AbortSignal.timeout(60000), headers: { authorization: 'Basic ' + Buffer.from(`${c.dfsLogin}:${c.dfsPassword}`).toString('base64'), 'content-type': 'application/json' }, body: JSON.stringify([body]) })).json();
  } catch (e) {
    if (e.status === 401) throw new Error('DataForSEO rejected the login. Use the API login and password from its dashboard.');
    if (e.status === 402) throw new Error('Your DataForSEO balance is empty.');
    throw e;
  }
  const t = d.tasks?.[0]; if (!t || t.status_code !== 20000) throw new Error(`DataForSEO: ${t?.status_message || d.status_message || 'no answer'}`);
  return t.result?.[0] || {};
}
/** Sites that link to a domain, strongest first. One paid request. */
export function referringDomains (domain, c) {
  return cached(`rd|${domain}`, 'backlinks', async () => {
    const r = await dfs('backlinks/referring_domains/live', { target: domainOf(domain), limit: 1000, order_by: ['rank,desc'], backlinks_status_type: 'live' }, c);
    return { total: r.total_count ?? r.items?.length ?? 0, rows: (r.items || []).map((x) => ({ domain: String(x.domain).replace(/^www\./, ''), rank: x.rank ?? 0, links: x.backlinks ?? 0, spam: x.backlinks_spam_score ?? null })) };
  });
}

const explain = (name) => (e) => {
  if (e.status === 400 || e.status === 401 || e.status === 403) throw new Error(`${name} rejected the request. Check the API key${name === 'Gemini' ? ', and that billing is on, because Google Search grounding needs a paid project' : ''}.`);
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
    const d = await (await get('https://api.perplexity.ai/chat/completions', { method: 'POST', signal: AbortSignal.timeout(90000), headers: { authorization: `Bearer ${c.perplexityKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'sonar', messages: [{ role: 'user', content: q }] }) }).catch(explain('Perplexity'))).json();
    const text = d.choices?.[0]?.message?.content; if (!text) throw new Error('Perplexity sent no answer');
    return { text, sources: d.search_results?.map((x) => x.url) || d.citations || [] };
  })
};
export function readGemini (d) {
  const x = d.candidates?.[0]; const text = (x?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  if (!text) throw new Error('Gemini sent no answer');
  // Gemini hides source addresses behind redirects; the title holds the site's domain.
  return { text, sources: (x.groundingMetadata?.groundingChunks || []).map((g) => (/^[\w-]+(\.[\w-]+)+$/.test(g.web?.title || '') ? `https://${g.web.title}` : g.web?.uri)).filter(Boolean) };
}
