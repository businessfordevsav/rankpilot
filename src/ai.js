// AI search: who gets recommended in AI answers, and whether assistants can read you. No network access here.
import { norm, hasPhrase, domainOf, sameSite, words } from './text.js';
import { blocksEverything } from './robots.js';
import { brandOf } from './plan.js';

export const ENGINES = { gemini: 'Gemini', perplexity: 'Perplexity', pasted: 'Pasted answer' };

/** Names that count as a mention: the brand, plus the domain for websites. */
export function trackedNames (p) {
  const own = [p.ai?.brand, p.platform === 'web' ? domainOf(p.target || '') : null].filter(Boolean);
  if (!own.length) own.push(p.name);
  const shown = (id) => { for (const k of p.keywords || []) { const t = k.top?.find((x) => x.id === id); if (t) return brandOf(t.title); } return null; };
  const rivals = (p.competitors || []).map((id) => ({ id, names: p.platform === 'web' ? [id, id.split('.')[0]] : [shown(id)].filter(Boolean) })).filter((r) => r.names.length);
  return { own, rivals };
}
const firstAt = (text, names) => {
  const t = ` ${norm(text)} `; let best = -1;
  for (const n of names) { const i = norm(n).length > 2 ? t.indexOf(` ${norm(n)} `) : -1; if (i >= 0 && (best < 0 || i < best)) best = i; }
  return best;
};
/** Products the answer puts in bold or in list items. */
export function recommended (text) {
  const out = [];
  for (const m of String(text).matchAll(/\*\*([^*\n]{2,60})\*\*|^\s*(?:[-*•]|\d+[.)])\s+([^\n:–—(*]{2,45}?)\s*(?:[:–—(]|\s-\s)/gm)) {
    const n = (m[1] || m[2]).replace(/^\d+[.)]\s*/, '').replace(/[:.]$/, '').split(/\s*[:–—(]\s*|\s-\s/)[0].trim();
    const w = words(n);
    if (w.length && w.length <= 5 && /^[\p{Lu}\p{N}]|\./u.test(n) && !/^(best|pros|cons|note|tip|key|why|how|what|safety|privacy|features?|price|pricing|summary|important|overall|platforms?|free|cost|ideal|use|if you|for)\b/i.test(n) && !out.some((x) => norm(x) === norm(n))) out.push(n);
  }
  return out.slice(0, 15);
}
export function readAnswer (p, { text, sources = [] }) {
  const { own, rivals } = trackedNames(p);
  const urls = [...new Set([...sources, ...[...String(text).matchAll(/https?:\/\/[^\s)\]>"']+/g)].map((m) => m[0])])];
  const at = firstAt(text, own); const order = rivals.map((r) => ({ id: r.id, at: firstAt(text, r.names) })).filter((r) => r.at >= 0);
  return {
    mentioned: at >= 0, position: at < 0 ? null : 1 + order.filter((r) => r.at < at).length,
    cited: p.platform === 'web' && !!p.target && urls.some((u) => sameSite(u, p.target)),
    rivals: order.sort((a, b) => a.at - b.at).map((r) => r.id), names: recommended(text),
    sources: [...new Set(urls.map(domainOf).filter((d) => d && !/vertexaisearch|google\.com$/.test(d)))].slice(0, 20), text: String(text).slice(0, 6000)
  };
}
export function promptIdeas (p) {
  const app = p.platform !== 'web'; const os = p.platform === 'ios' ? 'iPhone' : 'Android'; const { own, rivals } = trackedNames(p); const out = [];
  const best = (p.keywords || []).filter((k) => !k.brand && k.opportunity != null && k.verdict !== 'Low fit').sort((a, b) => b.opportunity - a.opportunity);
  for (const k of best) {
    if (out.length >= 6) break;
    const t = app ? k.term.replace(/\bapps?\b/g, '').replace(/\s+/g, ' ').trim() : k.term;
    const q = k.intent === 'Learn' && /^(how|what|why|when|where|who|can|is|are|does)\b/.test(t) ? `${t[0].toUpperCase()}${t.slice(1)}?` : app ? `Which ${os} apps would you recommend for ${t}?` : `Which websites or tools would you recommend for ${t}?`;
    if (!out.some((x) => norm(x) === norm(q))) out.push(q);
  }
  for (const r of rivals.slice(0, 2)) out.push(`What are the best alternatives to ${r.names[0]}?`);
  out.push(`What is ${own[0]}, and is it any good?`);
  return out;
}
export function aiInsights (p) {
  const runs = p.ai?.runs || []; if (!runs.length) return null;
  const last = new Map(); for (const r of runs) last.set(`${r.engine}|${r.prompt}`, r);
  const now = [...last.values()]; const pct = (l) => Math.round(l.filter((r) => r.mentioned).length / l.length * 100);
  const tally = (f) => { const m = new Map(); for (const r of now) for (const x of new Set(f(r))) m.set(x, (m.get(x) || 0) + 1); return [...m].map(([id, n]) => ({ id, n, share: Math.round(n / now.length * 100) })).sort((a, b) => b.n - a.n); };
  const { own, rivals } = trackedNames(p); const known = [...own, ...rivals.flatMap((r) => r.names)].map(norm);
  return {
    answers: now.length, share: pct(now), cited: now.filter((r) => r.cited).length,
    engines: [...new Set(now.map((r) => r.engine))].map((e) => ({ id: e, name: now.findLast((r) => r.engine === e).name || ENGINES[e] || e, share: pct(now.filter((r) => r.engine === e)) })),
    rivals: tally((r) => r.rivals), others: tally((r) => r.names.filter((n) => !known.includes(norm(n)))).slice(0, 12), sources: tally((r) => r.sources).slice(0, 15),
    series: [...new Set(runs.map((r) => r.date))].sort().slice(-60).map((date) => ({ date, value: pct(runs.filter((r) => r.date === date)) })), latest: now
  };
}

/* ---------- readiness ---------- */
const BOTS = [['Googlebot', 'Google Search and AI Overviews', 'high'], ['OAI-SearchBot', 'ChatGPT search', 'high'], ['Bingbot', 'Bing and Copilot', 'medium'], ['PerplexityBot', 'Perplexity', 'medium'], ['Claude-SearchBot', 'Claude search', 'medium']];
const TRAIN = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot'];
const c = (ok, title, detail, fix, impact = 'medium') => ({ ok, title, detail, fix: ok ? '' : fix, impact });
const score = (l) => { const w = { high: 3, medium: 2, low: 1 }; return Math.round(100 * l.filter((x) => x.ok).reduce((s, x) => s + w[x.impact], 0) / l.reduce((s, x) => s + w[x.impact], 0)); };

export function siteReadiness (pages, robotsTxt) {
  const n = pages.length; const share = (f) => pages.filter(f).length; const list = (f) => pages.filter(f).slice(0, 3).map((p) => p.url).join(', ');
  const checks = BOTS.map(([bot, what, impact]) => c(!blocksEverything(robotsTxt, bot), `${bot} may read your site`, what, `Remove the rule that blocks ${bot} in robots.txt. While it is blocked, ${what} can't use your pages as a source.`, impact));
  const thin = (p) => p.wordCount < 80; const hid = (p) => p.snippetBlocked || p.noindex;
  checks.push(
    c(share(thin) <= n * 0.2, 'Text is readable without JavaScript', `${n - share(thin)} of ${n} pages`, `Render these on the server: ${list(thin)}. Many AI crawlers don't run JavaScript.`, 'high'),
    c(!share(hid), 'Snippets are allowed', share(hid) ? `${share(hid)} pages block indexing or snippets` : 'Nothing blocked', `Remove noindex, nosnippet or max-snippet:0 from: ${list(hid)}. Google needs to be able to show a snippet to use a page in AI answers.`, 'high'),
    c(share((p) => p.questions > 0) >= Math.min(2, n), 'Pages answer real questions', `${share((p) => p.questions > 0)} of ${n} pages have a question as a heading`, 'Add the questions customers ask as headings, and answer each one directly in the first two sentences.'),
    c(share((p) => p.about) > 0, 'Your business is described in structured data', share((p) => p.about) ? 'Found' : 'No Organization, SoftwareApplication, Product or LocalBusiness data', 'Add JSON-LD with your name, logo, description and official profile links. Google does not require it for AI answers, but it helps other systems identify you.', 'low'),
    c(share((p) => p.dated) > 0, 'Pages show when they were updated', `${share((p) => p.dated)} of ${n} pages have a date`, 'Show an honest “Updated” date on guides and comparisons, and refresh them when facts change.', 'low'));
  return { score: score(checks), checks, training: TRAIN.map((b) => ({ bot: b, blocked: blocksEverything(robotsTxt, b) })), pages: n };
}
/** Questions a store assistant is likely to be asked about any app. */
const ASKED = [
  ['What does it do, and for whom?', /\b(for (people|anyone|beginners|students|families|teams|adults|kids|parents|businesses)|designed for|made for|who it.?s for|perfect for|whether you)\b/i, 'high', 'Say who the app is for and what it helps them do, in one plain sentence near the top.'],
  ['Is it free?', /\b(free|no (cost|charge)|price|subscription|premium|in-app|one-time|pay)\b/i, 'high', 'State what is free and what costs money.'],
  ['Do I need an account?', /\b(account|sign[- ]?up|sign[- ]?in|register|log ?in|no email|phone number)\b/i, 'medium', 'Say whether people need an account.'],
  ['Is my data private?', /\b(privacy|private|encrypt\w*|secure|anonymous\w*|never (share|sell|stored?)|data)\b/i, 'high', 'Explain in one sentence what data you keep.'],
  ['Does it work offline or on other devices?', /\b(offline|without internet|web|tablet|wear ?os|watch|desktop|sync|cross[- ]platform|internet connection)\b/i, 'low', 'Say where it works: offline, web, tablet or watch.'],
  ['Which languages does it support?', /\b(languages?|english|hindi|spanish|translate\w*)\b/i, 'low', 'List the supported languages.'],
  ['How is it different?', /\b(unlike|instead of|only app|the difference|most (other )?\w+ apps|compared (to|with)|alternative)\b/i, 'medium', 'Say what you do differently, without attacking other apps.'],
  ['How do I start?', /\b(how it works|get started|to start|just (tap|open|pick|choose)|simply|step \d|tap)\b/i, 'medium', 'Describe the first steps.']
];
export function appReadiness (t) {
  const text = `${t.title}. ${t.summary}. ${t.description}`;
  const checks = ASKED.map(([q, re, impact, fix]) => c(re.test(text), q, re.test(text) ? 'Your listing covers this' : 'Not answered in your listing', fix, impact));
  const w = words(t.description); const longest = Math.max(0, ...t.description.split(/[.!?\n]+/).map((s) => (s.match(/,/g) || []).length));
  checks.push(c(w.length >= 150, 'Enough detail for an assistant to use', `${w.length} words`, 'Aim for at least 150 words that describe real uses.', 'high'), c(longest <= 10, 'Reads naturally', longest <= 10 ? 'No keyword lists found' : 'One sentence looks like a list of keywords', 'Rewrite keyword lists as normal sentences. Assistants match meaning, not repeated words.'));
  return { score: score(checks), checks };
}

/** Wording-based guess at how often Google answers a search with AI. */
export function aiRisk (k) {
  const n = k.term.split(' ').length;
  if (k.brand || k.intent === 'Buy') return 'Low';
  if (k.intent === 'Learn') return 'High';
  return k.intent === 'Compare' || n >= 5 ? 'Medium' : 'Low';
}
