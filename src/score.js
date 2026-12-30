// Every number here is an ESTIMATE from public signals. The formulas are deliberately short so you can tune them.
import { hasPhrase, coverage, norm } from './text.js';

const clamp = (n, a = 0, b = 100) => Math.max(a, Math.min(b, n));
const avg = (l) => l.reduce((a, b) => a + b, 0) / l.length;

/**
 * Demand from autocomplete: the fewer characters someone must type before the
 * store or Google suggests the keyword, the more it is searched.
 */
export function demandScore ({ chars, extended }) {
  if (chars != null) return Math.round(clamp(100 - (chars - 1) * 6, 12, 100));
  return extended ? 8 : 3;
}

/** Popularity of an app, 0-1. Installs on Play, rating counts on the App Store. */
export function appStrength (app, platform) {
  const n = platform === 'ios' ? app.ratings : app.installs;
  if (n == null) return null;
  const l = Math.log10(n + 1);
  return platform === 'ios' ? clamp((l - 1) / 5, 0, 1) : clamp((l - 3) / 5, 0, 1);
}

export function asoDifficulty (apps, keyword, platform) {
  const top = apps.slice(0, 10);
  if (!top.length) return null;
  const title = avg(top.map((a) => (hasPhrase(a.title, keyword) ? 1 : coverage(a.title, keyword) * 0.5)));
  const s = top.map((a) => appStrength(a, platform)).filter((x) => x != null);
  if (!s.length) return null;
  return Math.round(100 * (0.4 * title + 0.6 * avg(s)));
}

const GIANTS = /(^|\.)(wikipedia\.org|youtube\.com|reddit\.com|quora\.com|facebook\.com|instagram\.com|linkedin\.com|x\.com|twitter\.com|tiktok\.com|pinterest\.com|medium\.com|amazon\.[a-z.]+|flipkart\.com|apple\.com|google\.[a-z.]+|microsoft\.com|github\.com|forbes\.com|nytimes\.com|cnet\.com|techradar\.com|pcmag\.com|healthline\.com|webmd\.com|indiamart\.com|justdial\.com|g2\.com|capterra\.com|hubspot\.com|shopify\.com|canva\.com|adobe\.com|gov|gov\.in|edu)$/;
export const isGiant = (domain) => GIANTS.test(domain);

export function seoDifficulty (results, keyword) {
  const top = results.slice(0, 10);
  if (!top.length) return null;
  const title = avg(top.map((r) => (hasPhrase(r.title, keyword) ? 1 : coverage(r.title, keyword) * 0.4)));
  const giants = avg(top.map((r) => (isGiant(r.domain) ? 1 : 0)));
  const homes = avg(top.map((r) => { try { return new URL(r.url).pathname === '/' ? 1 : 0; } catch { return 0; } }));
  return Math.round(100 * (0.45 * title + 0.35 * giants + 0.2 * homes));
}

/** How well your current listing or page already matches the keyword. */
export function fitScore (target, keyword) {
  if (!target) return null;
  const head = coverage(`${target.title} ${target.summary || ''}`, keyword);
  const body = coverage(target.description || '', keyword);
  return Math.round(100 * Math.max(head, body * 0.7));
}

/** Real monthly searches on a 0-100 log scale: 100 a month is 40, 10,000 is 80. */
export const volumeScore = (v) => Math.round(clamp(Math.log10(v + 1) * 20));

/**
 * Chance of reaching the top 10, for apps: how your app's popularity compares with
 * each app there now, plus how many of them leave the keyword out of their title.
 */
export function chanceScore (mine, apps, keyword, platform, rank) {
  const top = apps.slice(0, 10).filter((a) => a.id !== mine?.id);
  const s = top.map((a) => appStrength(a, platform)).filter((x) => x != null);
  if (!mine || !s.length) return null;
  const me = appStrength(mine, platform) ?? 0;
  const beat = avg(s.map((x) => 1 / (1 + Math.exp((x - me) * 6))));
  const open = 1 - avg(top.map((a) => (hasPhrase(a.title, keyword) ? 1 : 0)));
  const c = Math.round(100 * (0.75 * beat + 0.25 * open));
  return rank && rank <= 10 ? Math.max(c, 100 - rank * 3) : clamp(c);
}

/** Estimated share of searchers who click each position. */
const CTR = [0.28, 0.15, 0.11, 0.08, 0.06, 0.05, 0.04, 0.03, 0.025, 0.02];
export const ctr = (rank) => (!rank ? 0 : rank <= 10 ? CTR[Math.round(rank) - 1] ?? CTR[0] : rank <= 20 ? 0.01 : rank <= 50 ? 0.002 : 0);

/** Demand x winnability x relevance. Multiplying means one very weak factor pulls the score down. */
export function opportunity ({ demand, difficulty, chance, relevance, rank }) {
  const win = chance ?? (difficulty == null ? null : 100 - difficulty);
  const parts = [[demand, 0.4], [win, 0.35], [relevance, 0.25]].filter(([v]) => v != null);
  if (!parts.length) return null;
  const total = parts.reduce((a, [, w]) => a + w, 0);
  const s = 100 * parts.reduce((a, [v, w]) => a * Math.max(v / 100, 0.05) ** (w / total), 1);
  return Math.round(clamp(s + (rank >= 4 && rank <= 20 ? 8 : 0)));
}

const INTENT = [
  ['Compare', /\b(best|top|vs|versus|review|reviews|alternative|alternatives|compare|comparison|cheap|cheapest|like)\b/],
  ['Buy', /\b(buy|price|prices|pricing|cost|order|coupon|discount|deal|hire|download|apk|near me|for sale|subscription|quote)\b/],
  ['Learn', /\b(how|what|why|when|who|where|which|can|does|is|are|guide|tutorial|ideas|examples|meaning|definition|tips|learn)\b/]
];
export const intentOf = (k) => (k.brand ? 'Brand' : (INTENT.find(([, r]) => r.test(k.term)) || ['Product'])[0]);

/** Keyword is another product's name: "omegle" ranks an app whose title starts with it, and few other titles use it. */
export function looksLikeBrand (keyword, titles, ownTitle = '') {
  const k = norm(keyword);
  if (hasPhrase(ownTitle, keyword)) return false;
  const top = titles.slice(0, 10);
  const lead = top.slice(0, 3).some((t) => norm(String(t).split(/[:|–—-]/)[0]) === k);
  return lead && top.filter((t) => hasPhrase(t, k)).length <= 2;
}

export function verdict (k) {
  if (k.brand) return 'Brand name';
  if (k.rank && k.rank <= 3) return 'Defend';
  if (k.rank && k.rank <= 20) return 'Push now';
  if (k.relevance != null && k.relevance < 25) return 'Low fit';
  if (k.difficulty == null) {
    if (k.error) return 'Difficulty unknown';
    if (k.demand < 15) return 'Low demand';
    return k.term.split(' ').length >= 3 ? 'Good start' : 'Broad term'; // no ranking data: longer searches are usually easier
  }
  if ((k.chance != null ? k.chance >= 50 : k.difficulty < 45) && k.demand >= 25) return 'Easy win';
  if ((k.chance != null ? k.chance < 25 : k.difficulty >= 60) && k.demand >= 50) return 'Long game';
  if (k.demand < 15) return 'Low demand';
  return 'Worth testing';
}
