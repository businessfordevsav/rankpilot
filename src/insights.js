// Everything that can be worked out from saved data, with no new requests.
import { ctr, isGiant } from './score.js';
import { aiInsights, promptIdeas, trackedNames } from './ai.js';
import { keyWords, stem, words, norm, sameSite } from './text.js';

const isApp = (p) => p.platform !== 'web';
const weight = (k) => k.volume ?? k.demand ?? 0;
const shared = (a, b) => { const s = new Set(a.map((x) => x.id)); return b.filter((x) => s.has(x.id)).length; };
const similar = (a, b) => {
  const x = new Set(keyWords(a).map(stem)); const y = new Set(keyWords(b).map(stem));
  const both = [...x].filter((w) => y.has(w)).length; return both / (x.size + y.size - both);
};

/**
 * Groups keywords that one page (or one listing theme) can serve. Two keywords belong together
 * when the same results rank for both: 3 of the top 10 on the web, 5 for apps, whose results overlap more.
 */
export function clusters (p) {
  const min = isApp(p) ? 5 : 3; const out = [];
  const list = p.keywords.filter((k) => k.demand != null && !k.brand).sort((a, b) => weight(b) - weight(a) || (b.opportunity || 0) - (a.opportunity || 0));
  for (const k of list) {
    const home = out.find((c) => {
      const h = c.keywords[0];
      return h.top?.length && k.top?.length ? shared(h.top, k.top) >= min && similar(h.term, k.term) > 0 : similar(h.term, k.term) >= 0.6;
    });
    if (home) home.keywords.push(k); else out.push({ keywords: [k] });
  }
  return out.map(({ keywords: l }) => {
    const ranked = l.filter((k) => k.rank).sort((a, b) => a.rank - b.rank)[0];
    const urls = [...new Set(l.map((k) => k.url).filter(Boolean))];
    return {
      name: l[0].term, terms: l.map((k) => k.term), volume: l.some((k) => k.volume != null) ? l.reduce((a, k) => a + (k.volume || 0), 0) : null,
      demand: l[0].demand, opportunity: Math.max(...l.map((k) => k.opportunity || 0)), rank: ranked?.rank || null, url: ranked?.url || null,
      page: isApp(p) ? null : pageType(l[0]), clash: urls.length > 1 ? urls : null, bySerp: !!l[0].top?.length
    };
  }).sort((a, b) => b.opportunity - a.opportunity);
}
/** What kind of page ranks now, read from the result titles; falls back to the keyword's wording. */
export function pageType (k) {
  const t = k.top || []; const n = (r) => t.filter((x) => r.test(x.title)).length;
  if (t.length >= 5) {
    if (n(/\b(best|top)\b|^\d+\s/i) >= t.length * 0.4) return 'List article';
    if (n(/\b(how to|what is|guide|tutorial)\b/i) >= t.length * 0.4) return 'Guide';
    if (t.filter((x) => x.home).length >= t.length * 0.4) return 'Product or home page';
  }
  return { Learn: 'Guide', Compare: 'Comparison page', Buy: 'Product or pricing page' }[k.intent] || 'Landing page';
}

/** Share of voice: how much of the available demand each result captures, by its position. */
export function competitors (p) {
  const m = new Map(); let total = 0;
  for (const k of p.keywords) {
    if (!k.top?.length) continue;
    const w = weight(k) || 1; total += w;
    for (const [i, r] of k.top.entries()) {
      const id = r.id; const c = m.get(id) || { id, title: isApp(p) ? r.title : id, icon: r.icon, share: 0, keywords: 0, top3: 0 };
      c.share += w * ctr(i + 1); c.keywords++; if (i < 3) c.top3++; m.set(id, c);
    }
  }
  const mine = (id) => p.target && (isApp(p) ? id === p.target : sameSite(id, p.target));
  const max = total * ctr(1) || 1;
  const all = [...m.values()].map((c) => ({ ...c, share: Math.round(c.share / max * 1000) / 10, mine: mine(c.id), giant: !isApp(p) && isGiant(c.id) }));
  const chosen = new Set(p.competitors || []);
  for (const id of chosen) if (!m.has(id)) all.push({ id, title: id, share: 0, keywords: 0, top3: 0 });
  return all.sort((a, b) => b.share - a.share).map((c) => ({ ...c, chosen: chosen.has(c.id) })).filter((c, i) => i < 20 || c.mine || c.chosen);
}
/** Keywords where a rival is in the top 10 and you are behind them or missing. */
export function gaps (p) {
  const chosen = (p.competitors || []).length ? p.competitors : competitors(p).filter((c) => !c.mine && !c.giant).slice(0, 3).map((c) => c.id);
  return {
    rivals: chosen,
    rows: p.keywords.filter((k) => k.top?.length && !k.brand).map((k) => ({ term: k.term, opportunity: k.opportunity, volume: k.volume ?? null, demand: k.demand, rank: k.rank, ranks: chosen.map((id) => { const i = k.top.findIndex((t) => t.id === id); return i < 0 ? null : i + 1; }) }))
      .filter((r) => r.ranks.some((x) => x && (!r.rank || x < r.rank))).sort((a, b) => (b.opportunity || 0) - (a.opportunity || 0))
  };
}

const visibility = (list) => {
  const l = list.filter((x) => x.checked); const all = l.reduce((a, x) => a + x.w, 0);
  return all ? Math.round(l.reduce((a, x) => a + x.w * ctr(x.rank), 0) / (all * ctr(1)) * 1000) / 10 : null;
};
export function visibilityNow (p) { return visibility(p.keywords.filter((k) => !k.brand).map((k) => ({ w: weight(k) || 1, rank: k.rank, checked: k.checked }))); }
/** Visibility of tracked keywords per day; a day without a check carries the last known rank forward. */
export function visibilitySeries (p) {
  const l = p.keywords.filter((k) => k.tracked && k.history?.length);
  const days = [...new Set(l.flatMap((k) => k.history.map((h) => h.date)))].sort().slice(-90);
  return days.map((d) => ({ date: d, value: visibility(l.map((k) => { const h = k.history.findLast((x) => x.date <= d); return { w: weight(k) || 1, rank: h?.rank, checked: h?.checked }; })) }));
}

/** Reads a Search Console export by column position, so any interface language works. */
export function parseGsc (csv) {
  const rows = String(csv).replace(/^\ufeff/, '').split(/\r?\n/).map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,\t;]*)(?:[,\t;]|$)/g)].map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"').trim()));
  const n = (s) => parseFloat(String(s).replace('%', '').replace(/\s/g, '').replace(/^(\d+),(\d+)$/, '$1.$2'));
  const whole = (s) => parseInt(String(s).replace(/[^\d]/g, ''), 10);
  return rows.slice(1).filter((r) => r.length >= 5 && r[0] && !Number.isNaN(n(r[4]))).slice(0, 25000)
    .map((r) => ({ query: r[0].toLowerCase(), clicks: whole(r[1]) || 0, impressions: whole(r[2]) || 0, ctr: n(r[3]) / 100 || 0, position: n(r[4]) }));
}
export function gscInsights (rows) {
  const push = rows.filter((r) => r.position > 3.4 && r.position <= 20 && r.impressions >= 10)
    .map((r) => ({ ...r, gain: Math.round(r.impressions * Math.max(0, ctr(3) - r.ctr)) })).filter((r) => r.gain > 0).sort((a, b) => b.gain - a.gain).slice(0, 100);
  const lowCtr = rows.filter((r) => r.position <= 10 && r.impressions >= 50 && r.ctr < ctr(Math.max(1, Math.round(r.position))) * 0.5)
    .map((r) => ({ ...r, gain: Math.round(r.impressions * (ctr(Math.max(1, Math.round(r.position))) - r.ctr)) })).sort((a, b) => b.gain - a.gain).slice(0, 100);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return { clicks: sum('clicks'), impressions: sum('impressions'), queries: rows.length, push, lowCtr, top: [...rows].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 100) };
}

const THEMES = {
  'Crashes and bugs': /crash|bug|glitch|freez|not work|doesn.?t work|stopped working|error|broken|won.?t open|stuck/i,
  'Ads': /\bads?\b|advert/i, 'Price and subscriptions': /\b(price|expensive|subscription|pay|paid|refund|charged|money|premium|scam)\b/i,
  'Sign-in and account': /log ?in|sign ?in|sign ?up|password|account|otp|verif/i, 'Slow or heavy': /\bslow|lag|loading|battery|storage/i,
  'After an update': /\bupdate|new version|used to/i, 'Fake users and bots': /\bfake|bots?\b|spam/i, 'Bans and moderation': /\bban(ned)?\b|block|report|abus|harass|creep/i,
  'Support': /support|customer service|no (reply|response)|contact/i, 'Notifications': /notif/i, 'Missing features': /wish|please add|should (add|have)|needs? (a|an|to)|missing|would be (nice|great)/i, 'Privacy': /privacy|personal data|tracking|permission/i
};
export function reviewInsights (reviews) {
  const low = reviews.filter((r) => r.score <= 3); const high = reviews.filter((r) => r.score >= 4);
  const themes = Object.entries(THEMES).map(([name, re]) => { const h = low.filter((r) => re.test(r.text)); return { name, count: h.length, share: low.length ? Math.round(h.length / low.length * 100) : 0, quotes: h.sort((a, b) => b.text.length - a.text.length).slice(0, 3).map((r) => ({ score: r.score, text: r.text.slice(0, 280) })) }; }).filter((t) => t.count).sort((a, b) => b.count - a.count);
  return { total: reviews.length, low: low.length, stars: [5, 4, 3, 2, 1].map((s) => reviews.filter((r) => r.score === s).length), themes, words: phrases(high.map((r) => r.text), 2, 15) };
}
const FILL = new Set('a an and are as at be but by for from i in is it its my me of on or so that the this to was we with you your very really just have has had not can will would they them all more most when what there also if do does am get got our'.split(' '));
/** Two and three word phrases used by several texts. Used for starting-keyword ideas and customer wording. */
export function phrases (texts, min = 1, max = 12) {
  const n = new Map();
  for (const t of texts) {
    const seen = new Set();
    for (const part of String(t).split(/[.,;:|!?–—\n()•]+|\s-\s/)) {
      const w = words(part);
      for (const len of [3, 2]) for (let i = 0; i + len <= w.length; i++) {
        const g = w.slice(i, i + len);
        if (!FILL.has(g[0]) && !FILL.has(g.at(-1)) && g.every((x) => x.length > 1 && !/^\d+$/.test(x))) seen.add(g.join(' '));
      }
    }
    for (const s of seen) n.set(s, (n.get(s) || 0) + 1);
  }
  return [...n].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).slice(0, max).map(([term, count]) => ({ term, count }));
}

/** The short list on the Overview page. */
export function nextMoves (p, cl, gp, gsc) {
  const m = []; const by = (v) => p.keywords.filter((k) => k.verdict === v).sort((a, b) => (b.opportunity || 0) - (a.opportunity || 0)).slice(0, 3);
  for (const k of by('Push now')) m.push({ kind: 'Push', term: k.term, text: k.rank <= 10 ? `You rank #${k.rank}. The top 3 is within reach.` : `You rank #${k.rank}. A push could reach the top 10.` });
  if (gsc) for (const r of gsc.push.slice(0, 3)) m.push({ kind: 'Push', term: norm(r.query), text: `Average position ${r.position.toFixed(1)} in Search Console. Reaching #3 could add about ${r.gain} clicks per export period.` });
  if (gsc) for (const r of gsc.lowCtr.slice(0, 2)) m.push({ kind: 'Rewrite', term: norm(r.query), text: `Seen ${r.impressions} times but only ${(r.ctr * 100).toFixed(1)}% clicked. Rewrite the title and description.` });
  for (const k of by('Easy win')) m.push({ kind: 'Win', term: k.term, text: k.chance != null ? `Your app has a ${k.chance}/100 chance of the top 10 here.` : 'The pages that rank now are beatable.' });
  for (const k of by('Good start')) m.push({ kind: 'Start', term: k.term, text: 'A specific search with real demand. Usually easier than a broad term.' });
  if (gp.rows[0]) m.push({ kind: 'Gap', term: gp.rows[0].term, text: 'A competitor ranks in the top 10 here and you are behind.' });
  for (const c of cl.filter((x) => x.clash).slice(0, 2)) m.push({ kind: 'Merge', term: c.name, text: 'Two of your pages compete for this topic. Pick one and point the other to it.' });
  const seen = new Set(); return m.filter((x) => !seen.has(x.term) && seen.add(x.term)).slice(0, 8);
}

export function insights (p) {
  const ai = aiInsights(p); const cl = clusters(p); const gp = gaps(p); const gsc = p.gsc ? { ...gscInsights(p.gsc.rows), imported: p.gsc.imported } : null;
  const r = p.keywords.filter((k) => k.checked);
  return {
    ai, aiIdeas: promptIdeas(p), aiBrand: trackedNames(p).own[0], clusters: cl, competitors: competitors(p), gaps: gp, gsc, visibility: visibilityNow(p), series: visibilitySeries(p), moves: nextMoves(p, cl, gp, gsc),
    buckets: { top3: r.filter((k) => k.rank && k.rank <= 3).length, top10: r.filter((k) => k.rank > 3 && k.rank <= 10).length, top50: r.filter((k) => k.rank > 10).length, out: r.filter((k) => !k.rank).length }
  };
}

/** Reads keyword volumes exported from Keyword Planner, Ahrefs, Semrush, Ubersuggest and similar tools. */
export function parseVolumes (csv) {
  const lines = String(csv).replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim()); const sep = (lines.slice(0, 5).join('').match(/\t/g) || []).length > 3 ? '\t' : (lines.slice(0, 5).join('').match(/;/g) || []).length > (lines.slice(0, 5).join('').match(/,/g) || []).length ? ';' : ',';
  const split = (l) => { const o = []; let c = ''; let q = false; for (let i = 0; i < l.length; i++) { const x = l[i]; if (q) { if (x === '"') { if (l[i + 1] === '"') { c += x; i++; } else q = false; } else c += x; } else if (x === '"') q = true; else if (x === sep) { o.push(c.trim()); c = ''; } else c += x; } o.push(c.trim()); return o; };
  const isK = (h) => /^(keyword|keywords|query|search term|term|phrase)$/i.test(h); const isV = (h) => /^(avg\.? monthly searches|average monthly searches|(search |monthly )?volume|searches|monthly searches|search volume.*)$/i.test(h);
  const at = lines.slice(0, 10).map(split).findIndex((r) => r.some(isK) && r.some(isV)); if (at < 0) return [];
  const h = split(lines[at]); const k = h.findIndex(isK); const v = h.findIndex(isV); const c = h.findIndex((x) => /^cpc/i.test(x) || /top of page bid \(low/i.test(x));
  const n = (x) => { const t = String(x || '').replace(/[,\s$€£₹]/g, ''); const m = t.match(/^([\d.]+)([KM]?)(?:[–—-]([\d.]+)([KM]?))?/i); if (!m) return null; const f = (a, u) => parseFloat(a) * ({ k: 1e3, m: 1e6 }[(u || '').toLowerCase()] || 1); return m[3] ? Math.sqrt(f(m[1], m[2]) * f(m[3], m[4])) : f(m[1], m[2]); };
  const out = new Map(); for (const l of lines.slice(at + 1)) { const r = split(l); const term = norm(r[k]); const vol = n(r[v]); if (term && vol != null) out.set(term, { term, volume: Math.round(vol), cpc: c >= 0 ? n(r[c]) : null }); }
  return [...out.values()].slice(0, 3000);
}
