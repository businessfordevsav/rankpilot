import { parsePage } from '../src/sources.js';
export const calls = { web: 0 };
const vocab = ['habit tracker', 'habit tracker app', 'habit tracker free', 'habit builder', 'daily habit planner', 'habitica', 'routine planner', 'how to build a habit', 'adhd routine chart'];
const sug = async (q) => vocab.filter((v) => v.startsWith(q)).slice(0, 5);
const app = (id, title, installs, rating, extra = {}) => ({ id, title, summary: 'Track goals and streaks', description: 'habit tracker with reminders, widgets and mood journal. '.repeat(3), developer: 'Dev ' + id, url: 'https://play.google.com/x', icon: '', rating, ratings: 100, installs, updated: Date.now(), screenshots: 8, video: null, ...extra });
export const mine = app('com.me.app', 'Tiny Steps', 1200, null, { summary: 'Build a daily habit', description: 'A small planner.', screenshots: 3 });
const apps = [app('a.a', 'Habitica: Gamify Tasks', 9e6, 4.6), app('b.b', 'Loop Habit Tracker', 7e6, 4.7), app('c.c', 'HabitNow Routine Planner', 6e6, 4.8), app('d.d', '<img src=x onerror=alert(1)>', 5e3, 4.1), mine];
const html = (t, h, n) => `<html lang="en"><head><title>${t}</title></head><body><h1>${h}</h1><h2>Streak calendar</h2><p>${'useful words about routines '.repeat(n)}</p><a href="/a">A</a></body></html>`;
export default {
  googleSuggest: sug, playSuggest: sug,
  playSearch: async (t) => { if (t === 'habit builder') throw new Error('play.google.com answered with status 429'); return apps; },
  playApp: async (id) => apps.find((a) => a.id === id), appleSearch: async () => apps, appleApp: async () => mine,
  webSearch: async (t, { page }) => { calls.web++; return { results: Array.from({ length: 10 }, (_, i) => { const n = (page - 1) * 10 + i + 1; const domain = n === 14 ? 'me.com' : `s${n}.com`; return { title: `${t} guide`, url: `https://${domain}/p`, domain, rank: n, snippet: '' }; }), questions: ['How long does a habit take?'], related: [] }; },
  fetchPage: async (u) => ({ ...(/me\.com/.test(u) ? parsePage(html('Tiny Steps', 'Welcome', 20), 'https://me.com/') : parsePage(html('Habit tracker guide', 'Habit tracker', 300), u)), ms: 200 }),
  askAi: { gemini: async (q) => ({ text: /alternatives/.test(q) ? '1. **Rival** - popular\n2. **HabitNow** - simple' : 'Try **Tiny Steps** for small habits, or **Rival: Pro**.', sources: ['https://reddit.com/r/x', 'https://me.com/a'] }), perplexity: async () => { throw new Error('Perplexity rejected the request. Check the API key.'); } },
  referringDomains: async (d) => ({ total: d === 'me.com' ? 1 : 3, rows: d === 'me.com' ? [{ domain: 'a.com', rank: 5 }] : [{ domain: 'a.com', rank: 5 }, { domain: 'good.com', rank: 90, spam: 2 }, { domain: 'spam.com', rank: 95, spam: 80 }] }),
  playReviews: async () => [{ score: 1, text: 'It crashes after the update and I lost my streak' }, { score: 2, text: 'Too many ads, crashes a lot' }, { score: 5, text: 'Great daily streak reminders' }, { score: 5, text: 'Love the daily streak view' }],
  searchVolume: async (l) => new Map(l.map((t, i) => [t, { volume: 9000 - i * 700, cpc: 1.2, trend: [5, 8, 7, 9, 12] }])),
  crawl: async (u) => { const mine = /me\.com/.test(u); const mk = (x, t, h, n) => ({ ...parsePage(html(t, h, n), x), ms: 180, requested: x, redirected: false }); const b = mine ? 'https://me.com' : 'https://rival.com'; const pages = mine ? [mk(b, 'Tiny Steps', 'Welcome', 90), mk(b + '/a', 'Tiny Steps', 'About habits', 10)] : [mk(b, 'Rival', 'Rival app', 90), mk(b + '/x', 'Habit tracker for students', 'Habit tracker for students', 200), mk(b + '/y', 'Morning routine checklist', 'Morning routine checklist', 200)]; return { pages, failed: mine ? [{ url: b + '/old', status: 404, from: b }] : [], files: { blocksAll: false, robots: { text: 'User-agent: OAI-SearchBot\nDisallow: /' } }, linked: new Set([b]), more: false }; },
  fetchSiteFiles: async () => ({ robots: { ok: true }, sitemap: { ok: false, missing: true }, blocksAll: false })
};
