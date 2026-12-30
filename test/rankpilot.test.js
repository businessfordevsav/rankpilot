import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import * as T from '../src/text.js'; import * as Sc from '../src/score.js'; import * as Pl from '../src/plan.js';
import { parsePage, blocksEverything } from '../src/sources.js';
import { createEngine } from '../src/engine.js'; import { createStore, parseTarget } from '../src/store.js'; import { createServer } from '../src/server.js';
import fake, { calls } from './fake.js';
import * as I from '../src/insights.js'; import { parseVolume, robotsRules, crawl, appleReviews, clearCache, APPLE_EMPTY } from '../src/sources.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rp-'));
const E = createEngine(fake);
const proj = (o) => ({ id: 'x', platform: 'play', target: 'com.me.app', country: 'us', lang: 'en', keywords: [], ...o });

test('text matching handles plurals, punctuation and other scripts', () => {
  assert.ok(T.hasPhrase('Habit-Trackers: Pro', 'habit tracker'));
  assert.ok(!T.hasPhrase('Chatter box', 'chat'));
  assert.ok(T.hasPhrase('सबसे अच्छा हिंदी कीबोर्ड', 'हिंदी कीबोर्ड'));
  assert.equal(T.countPhrase('chat now, chat later', 'chat'), 2);
  assert.ok(T.sameSite('https://blog.me.com/a', 'me.com')); assert.ok(!T.sameSite('https://notme.com', 'me.com'));
});
test('demand falls the later autocomplete suggests a keyword', async () => {
  const r = await E.research(proj(), {}, { seeds: ['habit tracker', 'zzzz nothing'], limit: 5 });
  const g = (t) => r.keywords.find((k) => k.term === t);
  assert.equal(g('habit tracker').demand, 100); assert.equal(g('zzzz nothing').demand, 3);
});
test('a stronger field is harder', () => {
  const mk = (n) => [{ title: 'Habit Tracker', installs: n }];
  assert.ok(Sc.asoDifficulty(mk(1e8), 'habit tracker', 'play') > Sc.asoDifficulty(mk(5000), 'habit tracker', 'play'));
  assert.equal(Sc.asoDifficulty([], 'x', 'play'), null);
});
test('competitor names are flagged; source failures are reported, not shown as "not ranking"', async () => {
  const r = await E.research(proj(), {}, { seeds: ['habitica', 'habit builder'], limit: 5 });
  assert.equal(r.keywords.find((k) => k.term === 'habitica').verdict, 'Brand name');
  const b = r.keywords.find((k) => k.term === 'habit builder');
  assert.match(b.error, /429/); assert.equal(b.checked, null); assert.equal(b.verdict, 'Difficulty unknown');
  assert.ok(r.warnings.some((w) => /missing data/.test(w)));
});
test('app plan lists the right fixes', async () => {
  const p = await E.plan(proj(), {}, 'habit tracker'); const t = p.actions.map((a) => a.title).join('|');
  assert.match(t, /in the app title/); assert.match(t, /first ratings/); assert.match(t, /install gap/); assert.match(t, /screenshots/);
  assert.equal(p.rank, 5); assert.ok(p.top[4].mine); assert.ok(p.gaps.some((g) => /reminder|widget/.test(g.term)));
});
test('web works without a key, and stops paging once the site is found', async () => {
  const p = proj({ platform: 'web', target: 'me.com' });
  const r = await E.research(p, {}, { seeds: ['habit tracker'], limit: 5 });
  assert.equal(r.keywords[0].difficulty, null); assert.match(r.warnings[0], /Serper/);
  calls.web = 0; const k = await E.checkRanks(p, { serperKey: 'k' }, ['habit tracker']);
  assert.equal(k[0].rank, 14); assert.equal(calls.web, 2);
  const plan = await E.plan(p, { serperKey: 'k' }, 'habit tracker');
  assert.ok(plan.actions.some((a) => /Create a page/.test(a.title))); assert.ok(plan.gaps.some((g) => g.term === 'habit tracker' || g.term === 'guide'));
  assert.ok((await E.audit(p, {})).checks.some((c) => c.title === 'Sitemap' && !c.ok));
});
test('page parsing and robots rules', () => {
  const p = parsePage('<html><head><title>A</title><meta name="robots" content="noindex"></head><body><h1>One</h1><p>two</p><script>x y z</script><img src=a></body></html>', 'https://a.com/');
  assert.equal(p.wordCount, 2); assert.ok(p.noindex); assert.equal(p.imagesNoAlt, 1); assert.equal(p.title, 'A');
  assert.ok(blocksEverything('User-agent: *\nDisallow: /')); assert.ok(!blocksEverything('User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin'));
  assert.ok(!blocksEverything('User-agent: *\nDisallow: /\nUser-agent: Googlebot\nDisallow:'));
});
test('store limits: titles and Apple keyword field', () => {
  assert.deepEqual(Pl.titleIdeas({ title: 'Tiny Steps' }, ['habit tracker', 'best habit app', 'a very long keyword that cannot fit']), ['Tiny Steps: Habit Tracker']);
  const f = Pl.iosKeywordField({ title: 'Tiny Steps' }, ['tiny habit', 'habit tracker', ...Array.from({ length: 40 }, (_, i) => 'word' + i)]);
  assert.ok(f.length <= 100 && f.startsWith('habit,tracker'));
});
test('targets', () => {
  assert.equal(parseTarget('play', 'https://play.google.com/store/apps/details?id=com.a.b&hl=en'), 'com.a.b');
  assert.equal(parseTarget('ios', 'https://apps.apple.com/us/app/x/id12345'), '12345'); assert.equal(parseTarget('play', 'hello'), null); assert.equal(parseTarget('web', 'hello'), null);
});
test('history keeps one point a day and two processes can share the file', () => {
  const d = tmp(); const a = createStore(d); const p = a.create({ platform: 'play', target: 'com.a.b' });
  a.track(p.id, 'Chat', true); const b = createStore(d);
  b.addRanks(p.id, [{ term: 'chat', date: '2027-01-01', rank: 9, checked: 50 }]); b.addRanks(p.id, [{ term: 'chat', date: '2027-01-01', rank: 7, checked: 50 }]);
  assert.deepEqual(a.get(p.id).keywords[0].history, [{ date: '2027-01-01', rank: 7, checked: 50 }]);
});
test('server: end to end, and refuses other origins', async () => {
  const d = tmp(); const s = createServer({ store: createStore(d), engine: E }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const u = `http://127.0.0.1:${s.address().port}`; const post = (p, b, h = {}) => fetch(u + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
  assert.equal((await post('/api/projects', { platform: 'play' }, { origin: 'https://evil.com' })).status, 403);
  const evil = await new Promise((ok) => http.get(u + '/api/state', { headers: { host: 'evil.com' } }, ok)); evil.resume(); assert.equal(evil.statusCode, 403);
  assert.equal((await post('/api/projects', { platform: 'play', target: 'nope' })).status, 400);
  const p = await (await post('/api/projects', { platform: 'play', target: 'com.me.app' })).json();
  const out = await (await post(`/api/projects/${p.id}/research`, { seeds: ['habit tracker'], limit: 5 })).text(); assert.match(out, /"type":"done"/);
  await post(`/api/projects/${p.id}/track`, { term: 'habit tracker', tracked: true }); await (await post(`/api/projects/${p.id}/ranks`, {})).text();
  await post('/api/settings', { serperKey: 'secret' });
  const st = await (await fetch(u + '/api/state')).text(); assert.ok(!st.includes('secret')); const k = JSON.parse(st).projects[0].keywords.find((x) => x.term === 'habit tracker');
  assert.equal(k.rank, 5); assert.equal(k.history.length, 1); s.close();
});

const K = (term, demand, top, o = {}) => ({ term, demand, opportunity: demand, top: top.map((id) => ({ id, title: id })), checked: 10, rank: null, verdict: 'Easy win', ...o });
test('topics: shared results group keywords, different results split them', () => {
  const p = proj({ platform: 'web', target: 'me.com', keywords: [K('habit tracker', 90, ['a', 'b', 'c', 'd']), K('habit tracking app', 60, ['a', 'b', 'c', 'x']), K('habit books', 50, ['q', 'r', 's', 't'])] });
  assert.deepEqual(I.clusters(p).map((c) => c.terms.length).sort(), [1, 2]);
  const own = I.clusters({ ...p, keywords: [K('habit tracker', 90, ['a', 'b', 'c'], { url: 'https://me.com/1' }), K('habit tracking app', 60, ['a', 'b', 'c'], { url: 'https://me.com/2' })] });
  assert.equal(own[0].clash.length, 2);
});
test('share of voice and keyword gap', () => {
  const p = proj({ platform: 'web', target: 'me.com', competitors: ['a.com'], keywords: [K('x', 80, ['a.com', 'me.com'], { rank: 2 }), K('y', 80, ['me.com', 'a.com'], { rank: 1 }), K('z', 50, ['a.com'])] });
  const c = I.competitors(p); assert.equal(c[0].id, 'a.com'); assert.ok(c.find((x) => x.mine));
  assert.deepEqual(I.gaps(p).rows.map((r) => r.term), ['x', 'z']);
});
test('chance: a small app does better against small apps', () => {
  const me = { id: 'me', installs: 2000 }; const f = (n) => Array.from({ length: 10 }, (_, i) => ({ id: 'a' + i, title: 'Other', installs: n }));
  assert.ok(Sc.chanceScore(me, f(3000), 'habit', 'play') > 55); assert.ok(Sc.chanceScore(me, f(5e7), 'habit', 'play') < 45); assert.equal(Sc.chanceScore(null, f(1), 'x', 'play'), null);
});
test('Search Console file: quotes, percentages, comma decimals', () => {
  const r = I.parseGsc('\ufeffTop queries,Clicks,Impressions,CTR,Position\n"chat, anonymous",10,"1,000",1%,7.5\nabc,0,60,0%,2.1\n'); assert.equal(r.length, 2);
  assert.deepEqual(r[0], { query: 'chat, anonymous', clicks: 10, impressions: 1000, ctr: 0.01, position: 7.5 });
  const g = I.gscInsights(r); assert.equal(g.push[0].gain, 100); assert.equal(g.lowCtr[0].query, 'chat, anonymous');
  assert.equal(I.parseGsc('Requêtes;Clics;Impressions;CTR;Position\nabc;1;20;5%;"3,4"')[0].position, 3.4);
});
test('real volume replaces the autocomplete estimate', async () => {
  const r = await E.research(proj(), { dfsLogin: 'a', dfsPassword: 'b' }, { seeds: ['habit tracker'], limit: 5 });
  const k = r.keywords.find((x) => x.term === 'habit tracker'); assert.equal(k.volume, 9000); assert.equal(k.demand, 79);
  const m = parseVolume([{ keyword: 'A b', search_volume: 10, cpc: 1, monthly_searches: [{ year: 2026, month: 11, search_volume: 7 }, { year: 2026, month: 2, search_volume: 3 }] }]); assert.deepEqual(m.get('a b').trend, [3, 7]);
});
test('score only my list adds nothing', async () => { assert.deepEqual((await E.research(proj(), {}, { seeds: ['habitica'], exact: true })).keywords.map((k) => k.term), ['habitica']); });
test('crawl report, content gap, reviews, starting keywords', async () => {
  const p = proj({ platform: 'web', target: 'me.com' }); const c = await E.crawlSite(p, {}, 10);
  for (const t of ["Pages that don't load", 'Same title on several pages', 'In the sitemap but not linked']) assert.ok(c.groups.some((g) => g.title === t), t);
  const g = await E.contentGap(p, {}, 'rival.com'); assert.deepEqual(g.topics.map((t) => t.topic), ['Habit tracker for students', 'Morning routine checklist']);
  const r = await E.reviews(proj(), {}, 'com.me.app'); assert.equal(r.themes[0].name, 'Crashes and bugs'); assert.ok(r.words.some((w) => w.term === 'daily streak'));
  assert.ok((await E.seeds(proj(), {})).seeds.includes('daily habit'));
});
test('real crawler: follows links, reports broken pages, obeys robots.txt', async () => {
  const seen = []; const pages = { '/': '<title>H</title><h1>H</h1><a href="/a">a</a><a href="/gone">g</a><a href="/private/x">p</a><a href="https://other.com">o</a>', '/a': '<title>A</title><h1>A</h1><a href="/#top">home</a>', '/lost': '<title>L</title>' };
  const s = http.createServer((q, r) => { seen.push(q.url); const o = `http://localhost:${s.address().port}`; if (q.url === '/robots.txt') return r.end(`User-agent: *\nDisallow: /private\nSitemap: ${o}/sitemap.xml`); if (q.url === '/sitemap.xml') return r.end(`<urlset><url><loc>${o}/lost</loc></url></urlset>`); const h = pages[q.url]; r.writeHead(h ? 200 : 404, { 'content-type': 'text/html' }); r.end(h || 'no'); });
  await new Promise((ok) => s.listen(0, ok)); const r = await crawl(`http://localhost:${s.address().port}`, 20); s.close();
  assert.deepEqual(r.pages.map((p) => new URL(p.url).pathname).sort(), ['/', '/a', '/lost']); assert.equal(r.failed[0].status, 404); assert.ok(!seen.includes('/private/x')); assert.ok(r.files.sitemap.ok);
  assert.deepEqual(robotsRules('User-agent: Bad\nDisallow: /\n\nUser-agent: *\nDisallow: /x'), ['/x']);
});
test('keywords saved by version 1 still open', () => { const x = I.insights(proj({ keywords: [{ term: 'old', demand: 40, opportunity: 30, history: [], verdict: 'Easy win' }] })); assert.equal(x.clusters.length, 1); });
test('an empty Apple review feed is an error after retries, never "0 reviews"', async () => {
  const real = globalThis.fetch; let n = 0; const entry = { 'im:rating': { label: '2' }, title: { label: 'Bad' }, content: { label: 'Crashes' } };
  const answer = (feed) => new Response(JSON.stringify({ feed }), { status: 200 });
  try {
    globalThis.fetch = async () => { n++; return answer({}); };
    await assert.rejects(appleReviews('1', { country: 'us' }), { message: APPLE_EMPTY }); assert.equal(n, 3);
    clearCache(); n = 0; globalThis.fetch = async () => (++n === 2 ? answer({ entry }) : answer({}));
    assert.deepEqual((await appleReviews('1', { country: 'us' })).map((r) => r.score), [2]);
  } finally { globalThis.fetch = real; }
});
