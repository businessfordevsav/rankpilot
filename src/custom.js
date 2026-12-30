// User-defined data sources: any HTTP API that answers with JSON.
import { domainOf } from './text.js';

export const TYPES = { results: 'Search results', volume: 'Search volume', ai: 'AI answers' };
export const TEMPLATES = [
  { name: 'SearchApi', type: 'results', method: 'GET', url: 'https://www.searchapi.io/api/v1/search?engine=google&q={keyword}&gl={country}&hl={lang}&page={page}', headers: 'Authorization: Bearer {key}', body: '', perPage: 10, map: { list: 'organic_results', title: 'title', url: 'link', snippet: 'snippet', questions: 'related_questions[*].question' } },
  { name: 'Brave Search', type: 'results', method: 'GET', url: 'https://api.search.brave.com/res/v1/web/search?q={keyword}&country={country}&search_lang={lang}&count=10&offset={page0}', headers: 'X-Subscription-Token: {key}', body: '', perPage: 10, map: { list: 'web.results', title: 'title', url: 'url', snippet: 'description', questions: '' }, note: 'Brave has its own index, so ranks are Brave ranks, not Google ranks.' },
  { name: 'Ollama on this computer', type: 'ai', method: 'POST', url: 'http://localhost:11434/api/chat', headers: '', body: '{"model": "llama3.2", "stream": false, "messages": [{"role": "user", "content": "{keyword}"}]}', perPage: 10, map: { text: 'message.content', sources: '' }, note: 'Free, but it answers from memory without searching the web. Change the model name to one you have installed.' },
  { name: 'OpenAI-compatible API', type: 'ai', method: 'POST', url: 'https://openrouter.ai/api/v1/chat/completions', headers: 'Authorization: Bearer {key}', body: '{"model": "MODEL-NAME", "messages": [{"role": "user", "content": "{keyword}"}]}', perPage: 10, map: { text: 'choices[0].message.content', sources: '' }, note: 'Works with OpenRouter, Groq, LM Studio and similar. Change the address and model name.' },
  { name: 'Volume API', type: 'volume', method: 'GET', url: 'https://api.example.com/volume?keyword={keyword}&country={country}', headers: 'Authorization: Bearer {key}', body: '', perPage: 10, map: { list: '', keyword: '', volume: 'volume', cpc: 'cpc' }, note: 'Use {keyword} for one keyword per request, or {keywords} in the body for a whole list at once.' }
];

/** Reads "a.b[0].c" or "a[*].c" from JSON. An empty path is the value itself. */
export function read (o, path) {
  const steps = String(path || '').trim().replace(/^\$\.?/, '').match(/[^.[\]]+|\[(\d+|\*)\]/g) || []; let cur = [o]; let many = false;
  for (const s of steps) {
    if (s === '[*]') { many = true; cur = cur.flatMap((x) => (Array.isArray(x) ? x : [])); continue; }
    const k = s[0] === '[' ? +s.slice(1, -1) : s;
    cur = cur.map((x) => (x != null && typeof x === 'object' && Object.hasOwn(x, k) ? x[k] : undefined)).filter((x) => x !== undefined);
  }
  return many ? cur : cur[0];
}
const esc = (v) => JSON.stringify(String(v)).slice(1, -1);
export function buildRequest (s, v) {
  const vars = { keyword: v.keyword ?? '', country: v.country, COUNTRY: v.country.toUpperCase(), lang: v.lang, page: v.page || 1, page0: (v.page || 1) - 1, offset: ((v.page || 1) - 1) * (s.perPage || 10), key: s.key || '', basic: Buffer.from(s.key || '').toString('base64') };
  const fill = (t, f) => String(t || '').replace(/\{(keyword|country|COUNTRY|lang|page0|page|offset|key|basic)\}/g, (_, k) => f(vars[k]));
  const url = new URL(fill(s.url, encodeURIComponent)); const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('Use an https address, so your key and searches stay private. Only localhost may use http.');
  const headers = { accept: 'application/json' };
  for (const line of String(s.headers || '').split('\n')) { const i = line.indexOf(':'); if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = fill(line.slice(i + 1).trim(), (x) => String(x).replace(/[\r\n]/g, '')); }
  const req = { method: s.method === 'POST' ? 'POST' : 'GET', headers };
  if (req.method === 'POST') { req.body = fill(s.body, esc).replace(/"?\{keywords\}"?/g, () => JSON.stringify(v.keywords || [v.keyword])); headers['content-type'] ||= 'application/json'; try { if (/json/.test(headers['content-type'])) JSON.parse(req.body); } catch { throw new Error('The request body is not valid JSON.'); } }
  return { url: url.href, req };
}
export async function callCustom (s, v, fetcher = fetch) {
  const { url, req } = buildRequest(s, v); let res;
  // Redirects are refused so a key is never forwarded to another address.
  try { res = await fetcher(url, { ...req, redirect: 'manual', signal: AbortSignal.timeout(s.type === 'ai' ? 120000 : 45000) }); } catch (e) { throw new Error(`${s.name} could not be reached (${e.cause?.code || e.name})`); }
  if (res.status >= 300 && res.status < 400) throw new Error(`${s.name} redirects to another address. Enter the final address instead.`);
  const text = (await res.text()).slice(0, 8_000_000);
  if (!res.ok) throw new Error(`${s.name} answered with status ${res.status}: ${text.replace(s.key || '\0', '…').replace(/\s+/g, ' ').slice(0, 160)}`);
  try { return JSON.parse(text); } catch { throw new Error(`${s.name} did not answer with JSON.`); }
}
const num = (x) => { const n = typeof x === 'number' ? x : parseFloat(String(x ?? '').replace(/[,\s$]/g, '')); return Number.isFinite(n) ? n : null; };
export function parseCustom (s, d, v) {
  const m = s.map || {};
  if (s.type === 'ai') {
    const t = read(d, m.text); const text = Array.isArray(t) ? t.join('\n') : t; if (typeof text !== 'string' || !text.trim()) throw new Error(`No answer text found at “${m.text}”.`);
    const src = m.sources ? read(d, m.sources) : []; return { text, sources: [src].flat().map((x) => (typeof x === 'string' ? x : x?.url || x?.link)).filter((x) => /^https?:/.test(x || '')) };
  }
  const got = read(d, m.list); const list = Array.isArray(got) ? got : s.type === 'volume' && got && typeof got === 'object' ? [got] : null;
  if (!list) throw new Error(`No list found at “${m.list || 'the top level'}”.`);
  if (s.type === 'volume') {
    const out = new Map(); for (const r of list) { const k = (m.keyword ? read(r, m.keyword) : v.keyword); const n = num(read(r, m.volume)); if (k && n != null) out.set(String(k).toLowerCase(), { volume: Math.round(n), cpc: m.cpc ? num(read(r, m.cpc)) : null, trend: [] }); }
    if (list.length && !out.size) throw new Error(`No numbers found at “${m.volume}”.`); return out;
  }
  const per = s.perPage || 10; const rows = list.map((r) => ({ title: String(read(r, m.title) ?? ''), url: read(r, m.url), snippet: String((m.snippet && read(r, m.snippet)) ?? '') })).filter((r) => /^https?:\/\//.test(r.url || ''));
  if (list.length && !rows.length) throw new Error(`No addresses found at “${m.url}” in each result.`);
  const q = m.questions ? read(d, m.questions) : [];
  return { per, results: rows.map((r, i) => ({ ...r, domain: domainOf(r.url), rank: ((v.page || 1) - 1) * per + i + 1 })), questions: [q].flat().filter((x) => typeof x === 'string').slice(0, 10), related: [] };
}
/** True when the source can be asked for page 2 and beyond. */
export const canPage = (s) => /\{(page|page0|offset)\}/.test(`${s.url} ${s.body}`);

/** Guesses where the useful fields are, so people don't have to read JSON. */
export function detect (type, d) {
  const lists = []; const texts = [];
  const walk = (o, path, depth) => {
    if (depth > 7 || o == null) return;
    if (typeof o === 'string') { if (o.length > 1) texts.push({ path, len: o.length, s: o }); return; }
    if (Array.isArray(o)) { if (o[0] && typeof o[0] === 'object' && !Array.isArray(o[0])) lists.push({ path, rows: o }); if (o.length) walk(o[0], `${path}[0]`, depth + 1); return; }
    if (typeof o === 'object') for (const k of Object.keys(o).slice(0, 60)) if (!/[.[\]]/.test(k)) walk(o[k], path ? `${path}.${k}` : k, depth + 1);
  };
  walk(d, '', 0);
  const key = (row, re, ok) => Object.keys(row).filter((k) => re.test(k) && ok(row[k])).sort((a, b) => a.length - b.length)[0] || '';
  if (type === 'ai') {
    const best = texts.filter((t) => /(content|text|answer|output|response|message)(\[0\])?$/i.test(t.path)).sort((a, b) => b.len - a.len)[0] || texts.sort((a, b) => b.len - a.len)[0];
    const src = lists.find((l) => /citation|source|search_result|reference/i.test(l.path)); const u = src && key(src.rows[0], /url|link|uri/i, (x) => /^https?:/.test(x)); const plain = ['citations', 'sources'].find((k) => Array.isArray(d?.[k]) && typeof d[k][0] === 'string');
    return best ? { text: best.path, sources: u ? `${src.path}[*].${u}` : plain ? `${plain}[*]` : '' } : null;
  }
  if (type === 'volume') {
    const vol = /volume|searches|avg/i; const isNum = (x) => num(x) != null && !Array.isArray(x) && typeof x !== 'object';
    const l = lists.find((x) => key(x.rows[0], vol, isNum)); const row = l ? l.rows[0] : d; if (!row || !key(row, vol, isNum)) return null;
    return { list: l?.path || '', keyword: key(row, /keyword|query|term|text/i, (x) => typeof x === 'string'), volume: key(row, vol, isNum), cpc: key(row, /cpc/i, isNum) };
  }
  const l = lists.map((x) => ({ ...x, u: key(x.rows[0], /^(url|link|href)$|url|link/i, (y) => /^https?:/.test(y)), t: key(x.rows[0], /title|name|heading/i, (y) => typeof y === 'string') })).filter((x) => x.u && x.t).sort((a, b) => /organic/i.test(b.path) - /organic/i.test(a.path) || /ads?\b|paid|image|video|news/i.test(a.path) - /ads?\b|paid|image|video|news/i.test(b.path) || b.rows.length - a.rows.length)[0];
  if (!l) return null; const q = lists.find((x) => /question|people_?also/i.test(x.path)); const qk = q && key(q.rows[0], /question|title/i, (y) => typeof y === 'string');
  return { list: l.path, title: l.t, url: l.u, snippet: key(l.rows[0], /snippet|description|desc/i, (y) => typeof y === 'string'), questions: qk ? `${q.path}[*].${qk}` : '' };
}
export function cleanSource (b, old) {
  const bad = (m) => { throw Object.assign(new Error(m), { status: 400 }); }; const s = (x, n = 2000) => String(x ?? '').slice(0, n);
  if (!TYPES[b.type]) bad('Choose what this source provides');
  if (!s(b.name).trim()) bad('Give the source a name');
  const o = { name: s(b.name, 60).trim(), type: b.type, method: b.method === 'POST' ? 'POST' : 'GET', url: s(b.url).trim(), headers: s(b.headers), body: s(b.body, 8000), perPage: Math.min(Math.max(parseInt(b.perPage, 10) || 10, 1), 100), key: b.key ? s(b.key).trim() : old?.key || '', map: Object.fromEntries(Object.entries(b.map || {}).filter(([k]) => ['list', 'title', 'url', 'snippet', 'questions', 'keyword', 'volume', 'cpc', 'text', 'sources'].includes(k)).map(([k, v]) => [k, s(v, 200).trim()])) };
  if (!/\{keywords?\}/.test(`${o.url} ${o.body}`)) bad('Put {keyword} in the address or body, so RankPilot knows where the search goes');
  try { buildRequest(o, { keyword: 'x', keywords: ['x'], country: 'us', lang: 'en' }); } catch (e) { bad(e.code === 'ERR_INVALID_URL' ? 'Enter a full address that starts with https://' : e.message); }
  return o;
}
