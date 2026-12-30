// Text helpers shared by scoring and planning. Unicode-aware so Hindi, Spanish etc. work.
const STOP = new Set('a an and are as at be by for from in is it of on or the to with your you my me i we our this that app apps'.split(' '));

export const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase()
  .replace(/['’]/g, '').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
export const words = (s) => norm(s).split(' ').filter(Boolean);
export const stem = (w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
export function keyWords (s) {
  const all = words(s);
  const kept = all.filter((w) => !STOP.has(w));
  return kept.length ? kept : all;
}
const stemmed = (s) => ' ' + words(s).map(stem).join(' ') + ' ';
export const hasPhrase = (text, phrase) => {
  const p = stemmed(phrase);
  return p.trim() !== '' && stemmed(text).includes(p);
};
/** Share (0-1) of the keyword's meaningful words that appear in the text. */
export function coverage (text, keyword) {
  const have = new Set(words(text).map(stem));
  const need = keyWords(keyword);
  return need.length ? need.filter((w) => have.has(stem(w))).length / need.length : 0;
}
export function countPhrase (text, phrase) {
  const t = words(text).map(stem); const p = words(phrase).map(stem);
  if (!p.length) return 0;
  let n = 0;
  for (let i = 0; i + p.length <= t.length; i++) if (p.every((w, j) => t[i + j] === w)) n++;
  return n;
}
/** Words and two-word phrases used by at least `min` of the texts but missing from `mine`. */
export function gapTerms (texts, mine, { min = 2, max = 12, exclude = [] } = {}) {
  const counts = new Map();
  for (const t of texts) {
    const w = words(t); const seen = new Set();
    w.forEach((x, i) => {
      if (!STOP.has(x) && x.length > 2 && !/^\d+$/.test(x)) seen.add(x);
      const y = w[i + 1];
      if (y && !STOP.has(x) && !STOP.has(y) && x.length > 2 && y.length > 2) seen.add(`${x} ${y}`);
    });
    for (const s of seen) counts.set(s, (counts.get(s) || 0) + 1);
  }
  const ex = exclude.map(norm);
  return [...counts].filter(([t, n]) => n >= min && !hasPhrase(mine, t) && !ex.includes(t))
    .sort((a, b) => b[1] - a[1] || b[0].split(' ').length - a[0].split(' ').length)
    .slice(0, max).map(([term, count]) => ({ term, count }));
}
export const domainOf = (u) => {
  try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
};
export const sameSite = (a, b) => {
  const x = domainOf(a); const y = domainOf(b);
  return !!x && !!y && (x === y || x.endsWith('.' + y));
};
