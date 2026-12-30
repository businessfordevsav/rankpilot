// Backlink analysis. No network access here.
import { domainOf, sameSite, hasPhrase, norm } from './text.js';
import { isGiant } from './score.js';

const split = (line) => [...line.matchAll(/("(?:[^"]|"")*"|[^,\t;]*)(?:[,\t;]|$)/g)].map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"').trim());
/** Reads link exports from Search Console, Bing or Ahrefs: finds the column that holds sites or addresses. */
export function parseLinks (csv, own) {
  const rows = String(csv).replace(/^\ufeff/, '').replace(/\0/g, '').split(/\r?\n/).filter((l) => l.trim()).map(split);
  const isSite = (v) => /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/|$|\?|:)/i.test(v || '') && !sameSite(v, own);
  const width = Math.max(0, ...rows.slice(0, 50).map((r) => r.length)); let col = -1; let best = 0;
  for (let i = 0; i < width; i++) { const n = rows.slice(0, 200).filter((r) => isSite(r[i])).length; if (n > best) { best = n; col = i; } }
  if (col < 0) return [];
  const m = new Map();
  for (const r of rows) {
    if (!isSite(r[col])) continue;
    const d = domainOf(r[col]); const n = /\/\S/.test(r[col].replace(/^https?:\/\//, '')) ? 1 : parseInt(String(r[col + 1] || '').replace(/[^\d]/g, ''), 10) || 1;
    const x = m.get(d) || { domain: d, pages: 0, url: /^http/.test(r[col]) ? r[col] : null }; x.pages += n; m.set(d, x);
  }
  return [...m.values()].sort((a, b) => b.pages - a.pages).slice(0, 5000);
}
/** What a page that should link to you says about you now. */
export function checkLink (page, own, brands = []) {
  const links = page.out.filter((l) => sameSite(l.url, own));
  if (!links.length) return { state: brands.some((b) => hasPhrase(page.description, b)) ? 'mention' : 'missing' };
  const follow = links.find((l) => !/\b(nofollow|ugc|sponsored)\b/i.test(l.rel));
  return { state: follow ? 'follow' : 'nofollow', anchor: (follow || links[0]).text.slice(0, 120), to: (follow || links[0]).url, rel: links[0].rel };
}
/** Pages that already recommend products like yours. The best ones name a rival and not you. */
export function prospect (page, result, p, brands, rivals) {
  if (sameSite(page.url, p.target) || rivals.some((r) => sameSite(page.url, r))) return null;
  const linksMe = page.out.some((l) => sameSite(l.url, p.target)); const says = brands.some((b) => hasPhrase(page.description, b));
  if (linksMe) return null;
  const found = rivals.filter((r) => page.out.some((l) => sameSite(l.url, r)) || hasPhrase(page.description, r.split('.')[0]));
  const outside = new Set(page.out.map((l) => domainOf(l.url))).size; const list = /\b(best|top|alternatives?|sites like|apps like|vs|tools|list|\d+)\b/i.test(result.title);
  if (!says && !found.length && !(list && outside >= 5)) return null;
  return { url: page.url, domain: domainOf(page.url), title: result.title, why: says ? 'Mentions you without a link' : found.length ? `Lists ${found.slice(0, 3).join(', ')} but not you` : 'A list of similar products that leaves you out', kind: says ? 'mention' : 'list', score: (says ? 60 : 0) + found.length * 20 + (list ? 15 : 0) - (isGiant(domainOf(page.url)) ? 25 : 0) };
}
/** Sites that link to rivals and not to you. Sites that link to several rivals come first. */
export function linkGap (mine, theirs) {
  const have = new Set(mine.map((x) => x.domain)); const m = new Map();
  for (const { id, rows } of theirs) for (const r of rows) { if (have.has(r.domain) || theirs.some((t) => t.id === r.domain)) continue; const x = m.get(r.domain) || { domain: r.domain, rank: r.rank || 0, spam: r.spam ?? null, rivals: [] }; x.rivals.push(id); m.set(r.domain, x); }
  return [...m.values()].filter((x) => (x.spam ?? 0) < 40).sort((a, b) => b.rivals.length - a.rivals.length || b.rank - a.rank).slice(0, 200);
}
export const uniqueUrls = (l) => { const s = new Set(); return l.map((x) => String(x).trim()).filter((x) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+/.test(x)).map((x) => (/^http/i.test(x) ? x : `https://${x}`)).filter((x) => !s.has(norm(x)) && s.add(norm(x))); };
