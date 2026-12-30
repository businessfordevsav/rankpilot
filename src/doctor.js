// Confirms that each live source answers from this computer.
import * as s from './sources.js';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.js';
const c = { country: 'us', lang: 'en', ...createStore(process.env.RANKPILOT_DATA || fileURLToPath(new URL('../data', import.meta.url))).config() };
const need = (ok, m) => { if (!ok) throw new Error(m); return m; };
const checks = {
  'Google suggestions': async () => { const r = await s.googleSuggest('habit', c); return need(r.length, `${r.length} suggestions`); },
  'Google Play suggestions': async () => { const r = await s.playSuggest('habit', c); return need(r.length, `${r.length} suggestions`); },
  'Google Play search': async () => { const r = await s.playSearch('habit tracker', c); return need(r[0]?.id && r[0]?.title, `${r.length} apps, first: ${r[0]?.title}`); },
  'Google Play app details': async () => { const r = await s.playApp('org.isoron.uhabits', c); return need(r.title && r.installs, `${r.title}, ${r.installs} installs`); },
  'Google Play reviews': async () => { const r = await s.playReviews('org.isoron.uhabits', c); return need(r.length, `${r.length} reviews`); },
  'App Store reviews': async () => { const r = await s.appleReviews('310633997', c); return need(r.length, `${r.length} reviews`); },
  'App Store search': async () => { const r = await s.appleSearch('habit tracker', c); return need(r.length, `${r.length} apps, first: ${r[0]?.title}`); },
  'Google rankings': async () => { if (!c.rank) return 'skipped, no source connected'; const r = await s.webSearch('habit tracker', c); return need(r.results.length, `${r.results.length} results from ${c.rank.name}`); },
  'Other sources': async () => { const l = [c.volume, c.links, ...c.engines].filter(Boolean).map((x) => x.name); return l.length ? `${[...new Set(l)].join(', ')} connected. Use Test in Data sources to try them, because each request can cost money` : 'none connected'; }
};
for (const [name, fn] of Object.entries(checks)) {
  try { console.log(`OK    ${name}: ${await fn()}`); } catch (e) {
    if (e.message === s.APPLE_EMPTY) { console.log(`WARN  ${name}: ${e.message}`); continue; }
    process.exitCode = 1; console.log(`FAIL  ${name}: ${e.message}`); }
}
