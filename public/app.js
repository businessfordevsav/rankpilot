const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const href = (u) => (/^https?:\/\//.test(u || '') ? esc(u) : '#');
const num = (n) => (n == null ? '–' : n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : Math.round(n).toLocaleString('en-US'));
const store = { get: (k) => { try { return localStorage['rp_' + k]; } catch { return null; } }, set: (k, v) => { try { localStorage['rp_' + k] = v; } catch { /* private mode */ } } };
let S = { projects: [] }; let cur = store.get('project'); let view = store.get('view') || 'overview';
let run = null; let msgs = []; let sort = ['opportunity', -1]; let filt = {}; let picked = new Set();
const mem = {}; // per project, not saved: audit, reviews, seeds, content gap, form text
const P = () => S.projects.find((p) => p.id === cur);
const M = () => (mem[cur] ||= { seeds: '' });
const app = (p) => p.platform !== 'web';
const region = (c) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c.toUpperCase()); } catch { return c; } };
const tongue = (c) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(c); } catch { return c; } };
const PF = { web: 'Google Search', play: 'Google Play', ios: 'App Store' };

async function api(path, body) {
  let r; try { r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { throw Error('RankPilot is not running. Start it again with npm start.'); }
  const j = await r.json(); if (!r.ok) throw Error(j.error); return j;
}
const act = (name, body = {}) => api(`/api/projects/${cur}/${name}`, body);
const put = (p) => { S.projects = S.projects.map((x) => (x.id === p.id ? p : x)); };
const toast = (t) => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2400); };
async function load() { S = await api('/api/state'); if (!P()) cur = S.projects[0]?.id || null; draw(); }

/* ---------- shared pieces ---------- */
const NAV = (p) => [['overview', 'Overview'], ['keywords', 'Keywords', p.keywords.length], ['topics', 'Topics', p.insights.clusters.length], ['competitors', 'Competitors'], ['tracker', 'Rank tracker', p.keywords.filter((k) => k.tracked).length], ['optimizer', 'Optimizer'], ['audit', app(p) ? 'Listing check' : 'Site audit'], app(p) ? ['reviews', 'Reviews'] : ['gsc', 'Search Console']];
const head = (t, sub, right = '') => `<div class="head"><div><h1>${t}</h1>${sub ? `<p class="mute">${sub}</p>` : ''}</div><div class="row">${right}</div></div>`;
const stInner = () => (run && run.id === cur ? `<div class="card">${esc(run.stage)}${run.total ? `: ${run.done} of ${run.total}` : '…'}<div class="bar"><i style="width:${run.total ? run.done / run.total * 100 : 0}%"></i></div></div>` : '') + msgs.map((m) => `<p class="note">${esc(m)}</p>`).join('');
const status = () => `<div id="st" aria-live="polite">${stInner()}</div>`;
const empty = (t, btn = '') => `<div class="card"><p class="mute" style="max-width:62ch">${t}</p>${btn}</div>`;
const go = (v, l) => `<button class="btn go" data-act="view" data-v="${v}">${l}</button>`;
const tone = (n, flip) => (n == null ? '' : (flip ? 100 - n : n) >= 60 ? 'g' : (flip ? 100 - n : n) >= 35 ? 'm' : 'b');
const rk = (k) => (k.rank ? '#' + k.rank : k.checked ? `<span class="mute">Not in ${k.checked}</span>` : '<span class="mute">–</span>');
const kw = (t) => `<button class="link" data-act="plan" data-t="${esc(t)}">${esc(t)}</button>`;
const vtag = (v) => `<span class="tag ${/Easy|Push|Defend|Good/.test(v) ? 'good' : /Long|unknown|Incomplete/.test(v) ? 'mid' : ''}">${esc(v)}</span>`;
const hasVol = (p) => p.keywords.some((k) => k.volume != null);
const dis = () => (run ? 'disabled' : '');
function spark(v, w = 80, h = 22, flip = false) {
  const n = v.filter((x) => x != null); if (n.length < 2) return '';
  const lo = Math.min(...n); const hi = Math.max(...n); let d = ''; let pen = false;
  v.forEach((x, i) => { if (x == null) { pen = false; return; } const t = (x - lo) / (hi - lo || 1); d += `${pen ? 'L' : 'M'}${(2 + i / (v.length - 1) * (w - 4)).toFixed(1)} ${(3 + (flip ? t : 1 - t) * (h - 6)).toFixed(1)}`; pen = true; });
  return `<svg width="${w}" height="${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="var(--acc)" stroke-width="1.75" stroke-linejoin="round"/></svg>`;
}
function chart(s) {
  if (s.length < 2) return `<p class="mute" style="padding:26px 0">Star keywords and check ranks on two different days to see your trend here.</p>`;
  const W = 640; const H = 170; const max = Math.max(5, ...s.map((x) => x.value)) * 1.15; const X = (i) => 38 + i / (s.length - 1) * (W - 56); const Y = (v) => H - 24 - v / max * (H - 40);
  const l = s.at(-1);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%" role="img" aria-label="Visibility from ${s[0].value}% on ${s[0].date} to ${l.value}% on ${l.date}">${[0, max / 2, max].map((v) => `<line x1="38" x2="${W - 18}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="30" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--mute)">${Math.round(v)}%</text>`).join('')}<path d="${s.map((x, i) => `${i ? 'L' : 'M'}${X(i)} ${Y(x.value)}`).join('')}" fill="none" stroke="var(--acc)" stroke-width="2"/>${s.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x.value)}" r="${i === s.length - 1 ? 4 : 2.5}" fill="var(--acc)"><title>${x.date}: ${x.value}%</title></circle>`).join('')}<text x="38" y="${H - 4}" font-size="11" fill="var(--mute)">${s[0].date}</text><text x="${W - 18}" y="${H - 4}" text-anchor="end" font-size="11" fill="var(--mute)">${l.date}</text></svg>`;
}

/* ---------- views ---------- */
function draw() {
  const p = P();
  $('#proj').innerHTML = S.projects.map((x) => `<option value="${x.id}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}</option>`).join('') || '<option>No projects</option>';
  if (!p) { $('#nav').innerHTML = ''; $('#main').innerHTML = head('Find keywords you can win', '') + empty('Add a website or app. RankPilot finds what people search for, shows who ranks now, groups keywords into pages, and lists what to change to move up.', '<button class="btn go" data-act="new">Add your first project</button>'); return; }
  const nav = NAV(p); if (!nav.some(([v]) => v === view)) view = 'overview';
  $('#nav').innerHTML = nav.map(([v, l, n]) => `<button data-act="view" data-v="${v}" ${v === view ? 'aria-current="page"' : ''}>${l}${n ? `<i>${n}</i>` : ''}</button>`).join('');
  $('#main').innerHTML = V[view](p);
  if (view === 'keywords') { table(p); suggestSeeds(p); } if (view === 'optimizer') optimizerData(p);
}
const V = {
  overview(p) {
    const I = p.insights; const meta = `${p.target ? esc(p.target) + ', ' : ''}${PF[p.platform]}, ${esc(region(p.country))}, ${esc(tongue(p.lang))}`;
    const tools = '<button class="btn" data-act="del">Delete project</button>';
    const steps = [[p.keywords.length, 'Find your keywords', 'RankPilot can read your ' + (app(p) ? 'listing' : 'site') + ' and suggest where to start.', 'keywords', 'Find keywords'],
      app(p) ? [M().audit, 'Check your store listing', 'See what is missing from your title, descriptions and screenshots.', 'audit', 'Check listing'] : [p.crawl, 'Crawl your site for problems', 'Finds broken pages, duplicate titles, thin content and pages hidden from Google.', 'audit', 'Run audit'],
      ...(app(p) ? [] : [[I.gsc, 'Import Search Console', 'Free, real clicks and positions from Google. Shows quick wins right away.', 'gsc', 'Import']]),
      [(p.competitors || []).length, 'Add competitors', app(p) ? 'See keywords they rank for and you don\'t.' : 'See topics and keywords they cover and you don\'t.', 'competitors', 'Add'],
      [p.keywords.some((k) => k.tracked), 'Track your ranks', 'Star keywords, then check daily to see if changes work.', 'tracker', 'Set up']];
    const setup = `<section class="card c12"><h2>Set up this project</h2><ol class="steps">${steps.map(([ok, t, d, v, b]) => `<li class="${ok ? 'ok' : ''}"><div><b>${t}</b><p class="mute">${d}</p></div><button class="btn" data-act="view" data-v="${v}">${ok ? 'Open' : b}</button></li>`).join('')}</ol></section>`;
    if (!p.keywords.length && !I.gsc) return head(esc(p.name), meta, tools) + `<div class="grid">${setup}</div>`;
    const b = I.buckets; const tot = b.top3 + b.top10 + b.top50 + b.out; const D = [['Top 3', b.top3, 'var(--acc)'], ['4 to 10', b.top10, 'color-mix(in srgb,var(--acc) 60%,var(--card))'], ['11 and lower', b.top50, 'color-mix(in srgb,var(--acc) 28%,var(--card))'], ['Not found', b.out, 'var(--line)']];
    const wins = p.keywords.filter((k) => /Easy|Push|Good/.test(k.verdict)).length;
    return head(esc(p.name), meta, tools) + `<div class="stats"><div><b>${I.visibility == null ? '–' : I.visibility + '%'}</b><span>Visibility</span></div><div><b>${b.top3 + b.top10}</b><span>Keywords in top 10</span></div><div><b>${wins}</b><span>Ready to win</span></div>${I.gsc ? `<div><b>${num(I.gsc.clicks)}</b><span>Google clicks, last import</span></div>` : ''}<div><b>${p.crawl ? p.crawl.score : M().audit ? M().audit.score : '–'}</b><span>${app(p) ? 'Listing' : 'Site'} health out of 100</span></div></div>
    <div class="grid"><section class="card c7"><h2>Do these next</h2>${I.moves.length ? `<ul class="moves">${I.moves.map((m) => `<li><span class="tag good">${m.kind}</span><div>${kw(m.term)}<br><span class="mute">${esc(m.text)}</span></div><button class="btn" data-act="plan" data-t="${esc(m.term)}">Plan</button></li>`).join('')}</ul>` : `<p class="mute">No quick wins yet. ${app(p) || S.hasSerper ? 'Research more specific keywords.' : 'Import Search Console or connect Google rankings to find them.'}</p>`}</section>
    <section class="card c5"><h2>Where you rank</h2>${tot ? `<div class="dist">${D.filter((d) => d[1]).map((d) => `<i style="flex:${d[1]};background:${d[2]}"></i>`).join('')}</div><div class="key">${D.map((d) => `<div><i style="background:${d[2]}"></i>${d[0]}<b>${d[1]}</b></div>`).join('')}</div>` : `<p class="mute">Google rankings need a Serper key.</p><button class="btn" data-act="settings">Connect</button>`}</section>
    <section class="card c7"><h2>Visibility over time</h2>${chart(I.series.filter((x) => x.value != null))}</section>
    <section class="card c5"><h2>Who owns this market</h2>${I.competitors.length ? `<table><tbody>${I.competitors.slice(0, 6).map((c) => `<tr class="${c.mine ? 'me' : ''}"><td>${esc(c.title)}${c.mine ? ' (you)' : ''}</td><td class="n"><span class="score"><i style="--v:${c.share}"></i>${c.share}%</span></td></tr>`).join('')}</tbody></table>` : '<p class="mute">Appears after a keyword run with rankings.</p>'}</section>${setup}</div>`;
  },
  keywords(p) {
    const cost = [p.platform === 'web' && S.hasSerper && '1 Serper credit per keyword', S.hasVolume && '1 paid DataForSEO request per run', p.platform === 'ios' && 'about 3 seconds per keyword, because Apple limits lookups'].filter(Boolean).join(', ');
    return head('Keywords', 'Find searches worth ranking for, then open one to see how to win it.') + `<form class="card" id="rf"><label>Starting keywords, or your own list to score<textarea name="seeds" rows="2" required placeholder="Separate with commas or new lines">${esc(M().seeds)}</textarea></label><div id="sug" style="margin:10px 0"></div>
    <div class="row"><label style="flex:0 0 190px">What to do<select name="mode"><option value="find">Find related keywords</option><option value="deep">Find more, A to Z</option><option value="exact">Score only my list</option></select></label><label style="flex:0 0 130px">Keywords to score<select name="limit"><option>10</option><option selected>25</option><option>50</option><option>100</option><option>200</option></select></label><button class="btn go" ${dis()}>${run ? 'Working…' : 'Run'}</button>${cost ? `<small class="mute" style="flex:1 1 200px">Uses ${cost}.</small>` : ''}</div></form>${p.platform === 'web' && !S.hasSerper && !run && !msgs.length ? '<p class="note">Google rankings are not connected, so difficulty and rank stay empty. <button class="link" data-act="settings">Connect a free Serper key</button></p>' : ''}${status()}<div id="tb"></div>`;
  },
  topics(p) {
    const c = p.insights.clusters; const vol = hasVol(p); const web = !app(p);
    const top = head('Topics', web ? 'Each topic is one page to build or improve. Its keywords can rank together.' : 'Each topic is a theme for your title, descriptions and screenshots.');
    if (!c.length) return top + empty('Topics appear after you research keywords.', go('keywords', 'Find keywords'));
    return top + (c.some((x) => !x.bySerp) ? `<p class="note">Topics without ranking data are grouped by wording. ${web ? 'Connect Google rankings to group by shared results, which is more accurate.' : 'Run those keywords again to group by shared results.'}</p>` : '') +
    `<div class="card scroll"><table><thead><tr><th>Topic</th><th>Keywords</th>${web ? '<th>Page to make</th><th>Your page</th>' : ''}<th class="n">${vol ? 'Volume' : 'Demand'}</th><th class="n">Opportunity</th><th class="n">Best rank</th></tr></thead><tbody>${c.map((x) => `<tr><td style="min-width:160px">${kw(x.name)}</td><td style="min-width:240px"><details style="border:0;padding:0"><summary style="font-weight:400">${x.terms.length} keyword${x.terms.length > 1 ? 's' : ''}</summary><div class="chips" style="margin-top:8px">${x.terms.map((t) => `<button class="chip" data-act="plan" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div></details></td>${web ? `<td>${esc(x.page)}</td><td style="max-width:260px;overflow-wrap:anywhere">${x.clash ? `<span class="b">${x.clash.length} of your pages compete</span><br>${x.clash.map(esc).join('<br>')}` : x.url ? esc(x.url.replace(/^https?:\/\/(www\.)?[^/]+/, '') || '/') : '<span class="mute">None yet</span>'}</td>` : ''}<td class="n">${vol ? num(x.volume) : x.demand}</td><td class="n"><b>${x.opportunity}</b></td><td class="n">${x.rank ? '#' + x.rank : '–'}</td></tr>`).join('')}</tbody></table></div>`;
  },
  competitors(p) {
    const I = p.insights; const web = !app(p); const m = M(); const sel = p.competitors || [];
    const name = (id) => I.competitors.find((c) => c.id === id)?.title || id;
    const add = `<form class="card row" id="cf"><label class="grow">${web ? 'Competitor website' : 'Competitor store link or ID'}<input name="c" required placeholder="${web ? 'example.com' : ''}"></label><button class="btn go">Add competitor</button></form>`;
    const known = I.competitors.length ? `<section class="card scroll"><h2>Share of the market</h2><table><thead><tr><th>${web ? 'Site' : 'App'}</th><th class="n">Share</th><th class="n">Keywords in top 10</th><th class="n">Top 3</th><th></th></tr></thead><tbody>${I.competitors.map((c) => `<tr class="${c.mine ? 'me' : ''}"><td>${!web && /^https:/.test(c.icon || '') ? `<img class="app-i" src="${esc(c.icon)}" alt="" loading="lazy">` : ''}${esc(c.title)}${c.mine ? ' (you)' : c.giant ? ' <span class="tag">Very large site</span>' : ''}</td><td class="n"><span class="score"><i style="--v:${c.share}"></i>${c.share}%</span></td><td class="n">${c.keywords}</td><td class="n">${c.top3}</td><td class="n">${c.mine ? '' : `${web && !c.giant ? `<button class="btn" data-act="content" data-id="${esc(c.id)}" ${dis()}>Compare content</button> ` : ''}<button class="btn" data-act="comp" data-id="${esc(c.id)}">${c.chosen ? 'Remove' : 'Follow'}</button>`}</td></tr>`).join('')}</tbody></table><p class="mute small" style="margin-top:10px">Share estimates clicks by position across your researched keywords.</p></section>` : '';
    const g = m.gap; const content = g ? `<section class="card"><h2>What ${esc(g.domain)} covers and you don't</h2><p class="mute">Compared ${g.read} of their pages with ${g.mine} of yours.</p>${g.phrases.length ? `<div class="chips" style="margin-bottom:12px">${g.phrases.map((x) => `<button class="chip" data-act="seed" data-t="${esc(x.term)}">${esc(x.term)}</button>`).join('')}</div><p class="mute small">Select a phrase to add it to your next keyword run.</p>` : ''}${g.topics.length ? `<div class="scroll"><table><thead><tr><th>Their page</th><th class="n">Words</th><th></th></tr></thead><tbody>${g.topics.map((t) => `<tr><td><a href="${href(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.topic)}</a></td><td class="n">${num(t.words)}</td><td class="n"><button class="btn" data-act="seed" data-t="${esc(t.topic)}">Research</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="mute">No missing topics found in the pages it could read.</p>'}</section>` : '';
    const gr = I.gaps; const gap = gr.rows.length ? `<section class="card scroll"><h2>Keyword gap</h2><p class="mute">They are in the top 10 and ahead of you.</p><table><thead><tr><th>Keyword</th><th class="n">Opportunity</th><th class="n">You</th>${gr.rivals.map((r) => `<th class="n" title="${esc(name(r))}">${esc(name(r).slice(0, 22))}</th>`).join('')}</tr></thead><tbody>${gr.rows.slice(0, 100).map((r) => `<tr><td>${kw(r.term)}</td><td class="n"><b>${r.opportunity ?? '–'}</b></td><td class="n">${r.rank ? '#' + r.rank : '–'}</td>${r.ranks.map((x) => `<td class="n">${x ? '#' + x : '–'}</td>`).join('')}</tr>`).join('')}</tbody></table></section>` : '';
    return head('Competitors', web ? 'Compare content without any key. Share and keyword gaps need Google rankings.' : 'See who takes the traffic for your keywords and where they beat you.') + add + status() + content + known + gap + (!known ? empty(web ? 'Add a competitor above, then compare content.' : 'Research keywords to see who ranks for them.') : '');
  },
  tracker(p) {
    const l = p.keywords.filter((k) => k.tracked); const need = !p.target || (p.platform === 'web' && !S.hasSerper);
    const delta = (h = []) => { const [a, b] = h.slice(-2); if (!b) return '<span class="mute">First check</span>'; if (a.rank && b.rank) { const n = a.rank - b.rank; return n > 0 ? `<span class="g">Up ${n}</span>` : n < 0 ? `<span class="b">Down ${-n}</span>` : '<span class="mute">Same</span>'; } return b.rank ? '<span class="g">Now ranking</span>' : a.rank ? '<span class="b">Dropped out</span>' : '<span class="mute">Same</span>'; };
    return head('Rank tracker', 'Check before a change, then weekly after it.', `<label class="chk"><input type="checkbox" id="auto" ${p.auto ? 'checked' : ''}>Check daily while RankPilot is open</label><button class="btn go" data-act="ranks" ${run || !l.length || need ? 'disabled' : ''}>Check ranks now</button>`) +
    (need ? `<p class="note">${!p.target ? 'This project has no address yet, so there is nothing to track.' : 'Google rank tracking needs a Serper key. <button class="link" data-act="settings">Connect it</button>'}</p>` : '') + status() +
    `<form class="card row" id="tf"><label class="grow">Add keywords to track<input name="term" required placeholder="Separate with commas"></label><button class="btn">Add</button></form>` +
    (l.length ? `<div class="stats"><div><b>${l.length}</b><span>Tracked</span></div><div><b>${l.filter((k) => k.rank && k.rank <= 3).length}</b><span>In top 3</span></div><div><b>${l.filter((k) => k.rank && k.rank <= 10).length}</b><span>In top 10</span></div><div><b>${p.insights.series.at(-1)?.value ?? '–'}${p.insights.series.length ? '%' : ''}</b><span>Visibility</span></div></div><section class="card"><h2>Visibility over time</h2>${chart(p.insights.series.filter((x) => x.value != null))}</section><div class="card scroll"><table><thead><tr><th>Keyword</th><th class="n">Rank</th><th>Change</th><th class="n">Best</th><th>History</th><th>Last check</th><th></th></tr></thead><tbody>${l.map((k) => { const h = k.history || []; const best = Math.min(...h.map((x) => x.rank || 999)); return `<tr><td>${kw(k.term)}</td><td class="n"><b>${rk(k)}</b></td><td>${delta(h)}</td><td class="n">${best < 999 ? '#' + best : '–'}</td><td>${spark(h.slice(-30).map((x) => x.rank), 110, 26, true) || '<span class="mute">Needs 2 days</span>'}</td><td class="mute">${h.at(-1)?.date || 'Never'}</td><td class="n"><button class="btn" data-act="star" data-t="${esc(k.term)}" data-on="1">Stop</button></td></tr>`; }).join('')}</tbody></table></div>${p.platform === 'web' ? '<p class="mute small">Looks through the top 30 results. Uses 1 to 3 Serper credits per keyword.</p>' : ''}` : empty('Nothing tracked yet. Star keywords in the Keywords section or add them here.'));
  },
  optimizer(p) {
    return head('Optimizer', app(p) ? 'Write your listing and see which keywords it covers as you type.' : 'Write a page\'s title, description and heading, and see which keywords they cover as you type.') + '<div id="opt"><p class="mute" role="status">Reading your current text…</p></div>';
  },
  audit(p) {
    if (app(p)) {
      const a = M().audit;
      return head('Listing check', 'Compares your store listing with what the store rewards.', `<button class="btn go" data-act="audit" ${a?.busy ? 'disabled' : ''}>${a?.busy ? 'Checking…' : a ? 'Check again' : 'Check listing'}</button>`) + status() + (a?.checks ? `<div class="stats"><div><b>${a.score}</b><span>Health out of 100</span></div><div><b>${a.checks.filter((c) => !c.ok).length}</b><span>To fix</span></div><div><b>${a.checks.filter((c) => c.ok).length}</b><span>Passed</span></div></div>${checks(a)}` : '');
    }
    const c = p.crawl; const h = M().audit;
    return head('Site audit', 'Reads your site the way a search engine does.', `<label style="flex:0 0 120px">Pages to read<select id="max"><option>25</option><option selected>50</option><option>100</option><option>300</option></select></label><button class="btn go" data-act="crawl" ${dis()}>${c ? 'Run again' : 'Run audit'}</button>`) + status() +
    (c ? `<div class="stats"><div><b>${c.score}</b><span>Health out of 100</span></div><div><b>${c.pages.length}</b><span>Pages read${c.more ? ', more exist' : ''}</span></div><div><b>${c.groups.filter((g) => g.impact === 'high').length}</b><span>High-impact problems</span></div><div><b>${c.date}</b><span>Last audit</span></div></div><section class="card"><h2>${c.groups.length ? 'Problems to fix' : 'No problems found'}</h2>${c.groups.map((g) => `<details><summary>${esc(g.title)} <span class="mute">${g.count} found,</span> <span class="imp ${g.impact}">${g.impact} impact</span></summary><p style="margin:8px 0 0">${esc(g.how)}</p><ul>${g.items.map((i) => `<li><a href="${href(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.url)}</a>${i.note ? ` <span class="mute">${esc(i.note)}</span>` : ''}</li>`).join('')}</ul></details>`).join('')}</section>${h?.checks ? checks(h) : `<p><button class="btn" data-act="audit" ${h?.busy ? 'disabled' : ''}>${h?.busy ? 'Checking…' : 'Check home page in detail'}</button></p>`}<section class="card scroll"><h2>Pages</h2><table><thead><tr><th>Page</th><th class="n">Words</th><th class="n">Links out</th><th class="n">Response</th></tr></thead><tbody>${c.pages.map((x) => `<tr><td style="overflow-wrap:anywhere">${esc(x.title || 'No title')}<br><small class="mute">${esc(x.url)}</small></td><td class="n">${num(x.words)}</td><td class="n">${x.links}</td><td class="n">${x.ms} ms</td></tr>`).join('')}</tbody></table></section>` : empty('Finds broken pages, duplicate titles, thin content, slow pages and pages hidden from Google. No key needed.'));
  },
  reviews(p) {
    const r = M().rev || {}; const ids = [p.target, ...(p.competitors || [])].filter(Boolean); const id = M().revId || ids[0]; const d = r[id];
    const name = (x) => (x === p.target ? 'Your app' : p.insights.competitors.find((c) => c.id === x)?.title || x);
    return head('Reviews', 'Fix what your users dislike, and win over people who dislike a competitor.') + (ids.length ? `<div class="card row"><label class="grow">App<select id="revapp">${ids.map((x) => `<option value="${esc(x)}" ${x === id ? 'selected' : ''}>${esc(name(x))}</option>`).join('')}</select></label><button class="btn go" data-act="rev" ${r.busy ? 'disabled' : ''}>${r.busy ? 'Reading…' : 'Read latest reviews'}</button></div>` : empty('Add your app or follow a competitor first.')) + status() +
    (d ? `<div class="stats"><div><b>${d.rating ? d.rating.toFixed(1) : '–'}</b><span>Store rating, ${num(d.ratings || 0)} ratings</span></div><div><b>${d.total}</b><span>Reviews read</span></div><div><b>${d.total ? Math.round(d.low / d.total * 100) : 0}%</b><span>Gave 3 stars or fewer</span></div></div><div class="grid"><section class="card c7"><h2>What people complain about</h2>${d.themes.length ? d.themes.map((t) => `<details><summary>${esc(t.name)} <span class="mute">${t.count} review${t.count > 1 ? 's' : ''}, ${t.share}% of complaints</span></summary>${t.quotes.map((q) => `<blockquote>${esc(q.text)} <span class="mute">${q.score} star${q.score > 1 ? 's' : ''}</span></blockquote>`).join('')}</details>`).join('') : '<p class="mute">No repeated complaints found.</p>'}</section><section class="card c5"><h2>Words happy users repeat</h2>${d.words.length ? `<div class="chips">${d.words.map((w) => `<button class="chip" data-act="seed" data-t="${esc(w.term)}">${esc(w.term)}</button>`).join('')}</div><p class="mute small" style="margin-top:10px">Use these in your description. Select one to add it to your next keyword run.</p>` : '<p class="mute">Not enough positive reviews in this language yet.</p>'}</section></div>` : '');
  },
  gsc(p) {
    const g = p.insights.gsc; const up = '<label class="btn" style="color:inherit;font-size:14px">Choose Queries.csv<input type="file" id="gscf" accept=".csv,.tsv,text/csv" style="position:absolute;opacity:0;width:1px;min-height:0;height:1px;padding:0"></label>';
    const tb = (l, gain) => `<div class="scroll"><table><thead><tr><th>Search</th><th class="n">Position</th><th class="n">Seen</th><th class="n">Clicks</th><th class="n">Clicked</th>${gain ? '<th class="n">Possible extra clicks</th>' : ''}<th></th></tr></thead><tbody>${l.map((r) => `<tr><td>${kw(r.query)}</td><td class="n">${r.position.toFixed(1)}</td><td class="n">${num(r.impressions)}</td><td class="n">${num(r.clicks)}</td><td class="n">${(r.ctr * 100).toFixed(1)}%</td>${gain ? `<td class="n g">+${num(r.gain)}</td>` : ''}<td class="n"><button class="btn" data-act="seed" data-t="${esc(r.query)}">Research</button></td></tr>`).join('')}</tbody></table></div>`;
    return head('Search Console', 'Real clicks and positions from Google, free for sites you own.', up + (g ? '<button class="btn" data-act="gscclear">Remove data</button>' : '')) + status() + (g ? `<div class="stats"><div><b>${num(g.clicks)}</b><span>Clicks</span></div><div><b>${num(g.impressions)}</b><span>Times seen</span></div><div><b>${num(g.queries)}</b><span>Searches</span></div><div><b>${esc(g.imported)}</b><span>Imported</span></div></div>
    <section class="card"><h2>Almost there: positions 4 to 20</h2>${g.push.length ? tb(g.push.slice(0, 25), true) : '<p class="mute">None with enough views yet.</p>'}</section><section class="card"><h2>Seen but not clicked</h2><p class="mute">These rank well but get under half the usual clicks. Rewrite the page title and description.</p>${g.lowCtr.length ? tb(g.lowCtr.slice(0, 25), true) : '<p class="mute">None with enough views yet.</p>'}</section><section class="card"><h2>Top searches</h2>${tb(g.top.slice(0, 50))}</section>` : `<div class="card"><h2>How to get the file</h2><ol style="margin:0;padding-left:20px"><li>Open <a href="https://search.google.com/search-console" target="_blank" rel="noopener">Search Console</a> and choose your site.</li><li>Open the performance report for search results, and set the date range to 3 months.</li><li>Select Export, then Download CSV, and open the zip file.</li><li>Choose <b>Queries.csv</b> here.</li></ol><p class="mute" style="margin-top:12px">If your site isn't in Search Console yet, add it there today. It only collects data from the day you add it.</p></div>`);
  }
};
const checks = (a) => { const bad = a.checks.filter((c) => !c.ok).sort((x, y) => 'hml'.indexOf(x.impact[0]) - 'hml'.indexOf(y.impact[0])); return `<section class="card"><h2>${bad.length ? 'Fix these' : 'Everything passed'}</h2><ol class="act">${bad.map((c) => `<li><span class="imp ${c.impact}">${c.impact} impact</span><br><b>${esc(c.title)}</b><p class="mute">${esc(c.detail)}</p><p>${esc(c.fix)}</p></li>`).join('')}</ol><p class="mute" style="margin-top:12px">Passed: ${a.checks.filter((c) => c.ok).map((c) => esc(c.title)).join(', ') || 'none yet'}</p></section>`; };

/* ---------- keyword table ---------- */
async function suggestSeeds(p) {
  const m = M(); const id = cur; if (!p.target) return;
  if (!m.hints) { try { m.hints = (await act('seeds')).seeds; } catch { m.hints = []; } }
  if (cur !== id || !$('#sug') || !m.hints.length) return;
  $('#sug').innerHTML = `<div class="chips"><span class="mute" style="padding:5px 0">From your ${app(p) ? 'listing' : 'site'}:</span>${m.hints.map((h) => `<button type="button" class="chip" data-act="hint" data-t="${esc(h)}">${esc(h)}</button>`).join('')}</div>`;
}
const COLS = (p) => [['term', 'Keyword'], ...(app(p) ? [] : [['intent', 'Intent']]), ['opportunity', 'Opportunity', 1], ...(hasVol(p) ? [['volume', 'Volume', 1], ['cpc', 'CPC', 1]] : []), ['demand', 'Demand', 1], ['difficulty', 'Difficulty', 1], ...(app(p) ? [['chance', 'Chance', 1]] : []), ['relevance', 'Relevance', 1], ['rank', 'Rank', 1], ['verdict', 'Advice']];
const cell = (k, c) => ({ term: () => kw(k.term), intent: () => `<span class="tag">${esc(k.intent || '–')}</span>`, opportunity: () => (k.opportunity == null ? '–' : `<span class="score"><i style="--v:${k.opportunity}"></i><b>${k.opportunity}</b></span>`), volume: () => `${spark(k.trend || [], 50, 18)} ${num(k.volume)}`, cpc: () => (k.cpc == null ? '–' : '$' + k.cpc.toFixed(2)), demand: () => k.demand ?? '–', difficulty: () => (k.difficulty == null ? '–' : `<span class="${tone(k.difficulty, true)}">${k.difficulty}</span>`), chance: () => (k.chance == null ? '–' : `<span class="${tone(k.chance)}">${k.chance}</span>`), relevance: () => k.relevance ?? k.fit ?? '–', rank: () => rk(k), verdict: () => vtag(k.verdict) + (k.error ? `<br><small class="err">${esc(k.error)}</small>` : '') }[c]());
function rows(p) {
  const f = filt;
  return p.keywords.filter((k) => (!f.q || k.term.includes(f.q.toLowerCase())) && (!f.v || k.verdict === f.v) && (!f.i || k.intent === f.i) && (!f.w || k.term.split(' ').length >= +f.w))
    .sort((a, b) => { const x = a[sort[0]]; const y = b[sort[0]]; if (x == null || y == null) return (x == null) - (y == null); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort[1]; });
}
function table(p) {
  const t = $('#tb'); if (!t) return;
  if (!p.keywords.length) { t.innerHTML = run ? '' : empty('No keywords yet. Pick a suggestion above or type what your customers would search for.'); return; }
  const opt = (key, any) => { const v = [...new Set(p.keywords.map((k) => k[key]).filter(Boolean))].sort(); const n = key === 'verdict' ? 'v' : 'i'; return `<select data-f="${n}"><option value="">${any}</option>${v.map((x) => `<option ${filt[n] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`; };
  if (!$('#kt')) t.innerHTML = `<div class="card"><div class="tools"><label>Search<input data-f="q" value="${esc(filt.q || '')}"></label><label>Advice${opt('verdict', 'All')}</label>${app(p) ? '' : `<label>Intent${opt('intent', 'All')}</label>`}<label>Length<select data-f="w"><option value="">Any</option><option value="3" ${filt.w === '3' ? 'selected' : ''}>3 or more words</option><option value="4" ${filt.w === '4' ? 'selected' : ''}>4 or more words</option></select></label><span style="flex:1"></span><span id="bulk"></span></div><div class="scroll"><table id="kt"><thead></thead><tbody></tbody></table></div><p class="mute small" style="margin:12px 0 0">Scores run from 0 to 100 and are estimates. ${hasVol(p) ? 'Volume is average monthly Google searches.' : 'Demand comes from how early autocomplete suggests a keyword, not from a search count.'}${app(p) ? ' Chance compares your app\'s popularity with the current top 10.' : ''}</p></div>`;
  const l = rows(p); const c = COLS(p); const all = l.length && l.every((k) => picked.has(k.term));
  $('#kt thead').innerHTML = `<tr><th><input type="checkbox" data-pick="*" aria-label="Select all" ${all ? 'checked' : ''}></th><th><span aria-label="Tracked"></span></th>${c.map(([k, n, r]) => `<th class="${r ? 'n' : ''}" aria-sort="${sort[0] === k ? (sort[1] > 0 ? 'ascending' : 'descending') : 'none'}"><button data-act="sort" data-k="${k}">${n}${sort[0] === k ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr>`;
  $('#kt tbody').innerHTML = l.map((k) => `<tr><td><input type="checkbox" data-pick="${esc(k.term)}" aria-label="Select ${esc(k.term)}" ${picked.has(k.term) ? 'checked' : ''}></td><td><button class="star" data-act="star" data-t="${esc(k.term)}" ${k.tracked ? 'data-on="1"' : ''} aria-pressed="${!!k.tracked}" aria-label="Track ${esc(k.term)}">${k.tracked ? '★' : '☆'}</button></td>${c.map(([x, , r]) => `<td class="${r ? 'n' : ''}">${cell(k, x)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="12" class="mute">No keywords match these filters.</td></tr>`;
  $('#bulk').innerHTML = picked.size ? `${picked.size} selected <button class="btn" data-act="btrack">Track</button> <button class="btn" data-act="bcopy">Copy</button> <button class="btn" data-act="bdel">Delete</button>` : `<span class="mute">${l.length} keywords</span> <button class="btn" data-act="csv">Export CSV</button>`;
}

/* ---------- optimizer ---------- */
const LIM = { web: [['title', 'Page title', 60], ['summary', 'Meta description', 155], ['description', 'Main heading (H1)', 70]], play: [['title', 'Title', 30], ['summary', 'Short description', 80], ['description', 'Full description', 4000]], ios: [['title', 'Name', 30], ['summary', 'Subtitle', 30], ['keywords', 'Keyword field', 100], ['description', 'Description, not indexed by Apple', 4000]] };
async function optimizerData(p) {
  const m = M(); const id = cur;
  if (!m.live) { try { m.live = p.target ? await act('seeds') : {}; } catch (e) { m.live = { error: e.message }; } }
  if (cur !== id || view !== 'optimizer') return;
  m.draft ||= p.draft || { title: m.live.title || '', summary: m.live.summary || '', description: m.live.description || '', keywords: '' };
  const t = p.keywords.filter((k) => !k.brand && k.opportunity != null).sort((a, b) => b.opportunity - a.opportunity).slice(0, 20);
  $('#opt').innerHTML = `${m.live.error ? `<p class="note">Your current text could not be read: ${esc(m.live.error)}</p>` : ''}<div class="grid"><form class="card c6" id="of">${LIM[p.platform].map(([k, l, n]) => `<label style="margin-bottom:14px"><span class="count" data-n="${k}"></span>${l}${n > 200 ? `<textarea name="${k}" rows="12">${esc(m.draft[k])}</textarea>` : `<textarea name="${k}" rows="${n > 60 ? 2 : 1}">${esc(m.draft[k])}</textarea>`}</label>`).join('')}<div class="row"><button class="btn go">Save draft</button><button type="button" class="btn" data-act="reset">Go back to live text</button></div></form>
  <div class="c6" style="min-width:0"><section class="card" style="margin-bottom:16px"><h2>Keyword coverage</h2><div class="row" style="align-items:baseline"><span style="font-size:34px;font-weight:650" id="cov"></span><span class="mute">of the demand in your top ${t.length} keywords</span></div><div id="warn"></div>${t.length ? '<div class="scroll"><table><thead><tr><th>Keyword</th><th>Where it appears</th></tr></thead><tbody id="ct"></tbody></table></div>' : '<p class="mute">Research keywords first to see coverage.</p>'}</section>${p.platform === 'web' ? '<section class="card"><h2>Google preview</h2><div class="serp" id="serp"></div></section>' : ''}</div></div><p class="mute small">Drafts stay here. Copy the text into ${p.platform === 'web' ? 'your site' : p.platform === 'play' ? 'Play Console' : 'App Store Connect'} when it is ready.</p>`;
  cover(p, t);
}
const nw = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w));
const STOPW = new Set('a an and for in of on or the to with app'.split(' '));
function cover(p, list) {
  const m = M(); const d = m.draft; const t = list || p.keywords.filter((k) => !k.brand && k.opportunity != null).sort((a, b) => b.opportunity - a.opportunity).slice(0, 20);
  const F = LIM[p.platform].filter(([k]) => !(p.platform === 'ios' && k === 'description')); const W = { title: 1, summary: 0.7, keywords: 0.6, description: p.platform === 'web' ? 0.8 : 0.4 };
  const text = Object.fromEntries(F.map(([k]) => [k, nw(d[k])])); const pool = new Set(Object.values(text).flat());
  let got = 0; let all = 0;
  const tr = t.map((k) => {
    const w = nw(k.term); const need = w.filter((x) => !STOPW.has(x)); const v = k.demand || 1; all += v;
    const exact = F.filter(([f]) => ` ${text[f].join(' ')} `.includes(` ${w.join(' ')} `)); const miss = need.filter((x) => !pool.has(x));
    got += v * (exact.length ? Math.max(...exact.map(([f]) => W[f])) : miss.length ? 0 : 0.5);
    return `<tr><td>${esc(k.term)}</td><td>${exact.length ? `<span class="g">Exact</span> in ${exact.map(([, l]) => l.split(' (')[0].toLowerCase()).join(', ')}` : miss.length ? `<span class="b">Missing</span> ${miss.map(esc).join(', ')}` : '<span class="m">Words present</span>, not together'}</td></tr>`;
  });
  if ($('#ct')) $('#ct').innerHTML = tr.join(''); $('#cov').textContent = all ? Math.round(got / all * 100) + '%' : '–';
  for (const [k, , n] of LIM[p.platform]) { const e = document.querySelector(`[data-n=${k}]`); const c = [...(d[k] || '')].length; e.textContent = `${c}/${n}`; e.className = 'count' + (c > n ? ' over' : ''); }
  const warn = [];
  if (p.platform === 'play' && /\b(best|free|#\s?1|no\.?\s?1|top|sale|download now)\b/i.test(d.title)) warn.push('Google Play does not allow promotional or ranking words in titles.');
  if (p.platform === 'ios') { const h = new Set([...text.title, ...text.summary]); const r = [...new Set(text.keywords.filter((x) => h.has(x)))]; if (r.length) warn.push(`Already in your name or subtitle, so remove from the keyword field: ${r.join(', ')}`); if (/,\s/.test(d.keywords)) warn.push('Remove the spaces after commas in the keyword field. They use up characters.'); }
  if (p.platform === 'play') for (const k of t.slice(0, 8)) { const n = ` ${text.description.join(' ')} `.split(` ${nw(k.term).join(' ')} `).length - 1; if (n > 8) warn.push(`“${k.term}” appears ${n} times in the description. That can look like keyword stuffing.`); }
  $('#warn').innerHTML = warn.map((w) => `<p class="note">${esc(w)}</p>`).join('');
  if ($('#serp')) $('#serp').innerHTML = `<div class="u">${esc(p.target || 'example.com')}</div><div class="t">${esc((d.title || 'Page title').slice(0, 60))}${d.title?.length > 60 ? '…' : ''}</div><div class="s">${esc((d.summary || 'Your description appears here.').slice(0, 155))}${d.summary?.length > 155 ? '…' : ''}</div>`;
}

/* ---------- keyword plan ---------- */
async function plan(term) {
  const id = cur; const p = P(); const d = $('#d'); const b = $('#db'); const k = p.keywords.find((x) => x.term === term);
  const cells = k ? [['Opportunity', k.opportunity], ...(k.volume != null ? [['Searches a month', num(k.volume)]] : [['Demand', k.demand]]), ['Difficulty', k.difficulty], ...(app(p) ? [['Chance', k.chance]] : []), ['Rank', k.rank ? '#' + k.rank : '–']] : [];
  b.innerHTML = `<div class="head"><div><h1>${esc(term)}</h1>${k?.intent && !app(p) ? `<p class="mute">Intent: ${esc(k.intent)}</p>` : ''}</div><div class="row">${k ? `<button class="btn" data-act="star" data-t="${esc(term)}" ${k.tracked ? 'data-on="1"' : ''}>${k.tracked ? 'Stop tracking' : 'Track'}</button>` : ''}<button class="btn" data-act="close">Close</button></div></div>${cells.length ? `<div class="stats">${cells.map(([l, v]) => `<div style="flex-basis:90px"><b>${v ?? '–'}</b><span>${l}</span></div>`).join('')}</div>` : ''}<div id="pl" role="status" class="mute">Comparing you with the ${app(p) ? 'apps' : 'pages'} that rank now…</div>`;
  d.dataset.t = term; if (!d.open) d.showModal();
  let r; try { r = await api(`/api/projects/${id}/plan`, { term }); } catch (e) { r = { err: e.message }; }
  if (d.dataset.t !== term || !d.open) return; const q = $('#pl');
  if (r.err) { q.className = 'note'; q.textContent = r.err; return; }
  const max = Math.max(1, ...r.top.map((t) => t.size || 0));
  q.outerHTML = `<div>${r.warnings.map((w) => `<p class="note">${esc(w)}</p>`).join('')}${r.page ? `<p class="mute">Checked against ${esc(r.page)}</p>` : ''}<h2>How to move up</h2>${r.actions.length ? `<ol class="act">${r.actions.map((a) => `<li><span class="imp ${a.impact}">${a.impact} impact</span><br><b>${esc(a.title)}</b><p class="mute">${esc(a.why)}</p><p>${esc(a.how)}</p></li>`).join('')}</ol>` : '<p class="mute">No actions found.</p>'}
  ${r.gaps.length ? `<h2>Words competitors use and you don't</h2><div class="chips">${r.gaps.map((g) => `<span class="tag">${esc(g.term)}</span>`).join('')}</div><p class="mute small" style="margin-top:8px">Use only what is true for you.</p>` : ''}
  ${r.top.length ? `<h2>Who ranks now</h2><div class="scroll"><table><thead><tr><th class="n">#</th><th>${app(p) ? 'App' : 'Page'}</th><th>Keyword in title</th>${app(p) ? `<th class="n">${p.platform === 'ios' ? 'Ratings' : 'Installs'}</th><th class="n">Rating</th>` : ''}</tr></thead><tbody>${r.top.map((t) => `<tr class="${t.mine ? 'me' : ''}"><td class="n">${t.rank}</td><td>${/^https:/.test(t.icon || '') ? `<img class="app-i" src="${esc(t.icon)}" alt="" loading="lazy">` : ''}<a href="${href(t.url)}" target="_blank" rel="noopener noreferrer" style="color:inherit">${esc(t.title)}</a> <small class="mute">${esc(t.by)}${t.mine ? ' (you)' : ''}</small></td><td>${t.match ? '<span class="g">Yes</span>' : 'No'}</td>${app(p) ? `<td class="n"><span class="score"><i style="--v:${(t.size || 0) / max * 100}"></i>${num(t.size)}</span></td><td class="n">${t.rating ? t.rating.toFixed(1) : '–'}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : ''}</div>`;
}

/* ---------- long jobs ---------- */
async function stream(name, body, onResult) {
  const id = cur; run = { id, stage: 'Starting', done: 0, total: 0 }; msgs = []; draw();
  try {
    const r = await fetch(`/api/projects/${id}/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw Error((await r.json()).error);
    const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = ''; let ended = false;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true }); const ls = buf.split('\n'); buf = ls.pop(); let fresh = false;
      for (const l of ls) {
        const x = JSON.parse(l);
        if (x.type === 'progress') run = { ...x, id }; if (x.type === 'warning') msgs.push(x.message); if (x.type === 'error') { msgs.push(x.message); ended = true; } if (x.type === 'done') ended = true;
        if (x.type === 'rank' && x.error) msgs.push(`${x.term}: ${x.error}`); if (x.type === 'result') onResult?.(x.result, id);
        if (x.type === 'keyword') { const p = S.projects.find((q) => q.id === id); const o = p?.keywords.find((k) => k.term === x.keyword.term); if (o) Object.assign(o, x.keyword); else p?.keywords.push({ history: [], ...x.keyword }); fresh = true; }
      }
      if (fresh && cur === id) table(P()); if ($('#st')) $('#st').innerHTML = stInner();
    }
    if (!ended) msgs.push('RankPilot stopped before the run finished. Results so far are saved.');
  } catch (e) { msgs.push(/fetch|network/i.test(e.message) ? 'RankPilot is not running. Start it again with npm start.' : e.message); }
  run = null; const typed = $('#rf')?.seeds.value; if (typed != null && cur === id) M().seeds = typed;
  try { await load(); } catch { draw(); }
}

/* ---------- events ---------- */
const A = {
  view: (d) => { view = d.v; store.set('view', view); msgs = run ? msgs : []; draw(); scrollTo(0, 0); $('#main').focus({ preventScroll: true }); },
  new: () => { $('#pf').reset(); defaults(); $('#pf .err').textContent = ''; $('#pd').showModal(); },
  settings: () => { $('#sf').reset(); $('#sf .err').textContent = ''; $('#k1').textContent = S.hasSerper ? 'Connected' : 'Not connected'; $('#k2').textContent = S.hasVolume ? 'Connected' : 'Not connected'; $('#k1').className = 'tag' + (S.hasSerper ? ' good' : ''); $('#k2').className = 'tag' + (S.hasVolume ? ' good' : ''); $('#sd').showModal(); },
  clearkeys: async () => { await api('/api/settings', { serperKey: '', dfsLogin: '', dfsPassword: '' }); $('#sd').close(); await load(); toast('Keys removed'); },
  close: (d, t) => t.closest('dialog').close(),
  del: async (d, t) => { if (d.sure) { await act('delete'); await load(); } else { t.dataset.sure = 1; t.textContent = 'Delete it and its history?'; t.classList.add('err'); } },
  plan: (d) => plan(d.t),
  star: async (d) => { put(await act('track', { term: d.t, tracked: !d.on })); toast(d.on ? 'Stopped tracking' : 'Tracking'); if ($('#d').open) { const b = $('#db [data-act=star]'); if (d.on) delete b.dataset.on; else b.dataset.on = 1; b.textContent = b.dataset.on ? 'Stop tracking' : 'Track'; } if (view === 'keywords') table(P()); else if (view === 'tracker') draw(); },
  sort: (d) => { sort = [d.k, sort[0] === d.k ? -sort[1] : /term|verdict|rank|difficulty|intent/.test(d.k) ? 1 : -1]; table(P()); },
  btrack: async () => { put(await act('track', { terms: [...picked], tracked: true })); toast(`Tracking ${picked.size}`); picked.clear(); draw(); },
  bdel: async () => { put(await act('remove', { terms: [...picked] })); toast(`Deleted ${picked.size}`); picked.clear(); draw(); },
  bcopy: async () => { await navigator.clipboard.writeText([...picked].join('\n')); toast('Copied'); },
  hint: (d) => { const t = $('#rf').seeds; const l = t.value.split(/[,\n]/).map((x) => x.trim()).filter(Boolean); if (!l.includes(d.t)) l.push(d.t); t.value = l.join(', '); M().seeds = t.value; },
  seed: (d) => { const m = M(); const l = m.seeds.split(/[,\n]/).map((x) => x.trim()).filter(Boolean); if (!l.includes(d.t)) l.push(d.t); m.seeds = l.join(', '); toast('Added to your next keyword run'); },
  comp: async (d) => { const c = P().competitors || []; put(await act('update', { competitors: c.includes(d.id) ? c.filter((x) => x !== d.id) : [...c, d.id] })); draw(); },
  content: (d) => stream('content', { domain: d.id }, (r, id) => { mem[id].gap = r; }),
  ranks: () => stream('ranks', {}), crawl: () => stream('crawl', { max: +$('#max').value }),
  audit: async () => { const m = M(); const id = cur; m.audit = { busy: true }; msgs = []; draw(); try { m.audit = await act('audit'); } catch (e) { m.audit = null; msgs = [e.message]; } if (cur === id) draw(); },
  rev: async () => { const m = M(); const id = cur; const a = $('#revapp').value; m.revId = a; m.rev = { ...m.rev, busy: true }; msgs = []; draw(); try { m.rev[a] = await act('reviews', { id: a }); } catch (e) { msgs = [e.message]; } m.rev.busy = false; if (cur === id) draw(); },
  gscclear: async () => { put(await act('gsc', { clear: true })); draw(); },
  reset: async () => { const m = M(); m.draft = null; const p = P(); delete p.draft; m.live = null; draw(); },
  csv: () => { const c = (v) => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }; const ks = ['term', 'intent', 'opportunity', 'volume', 'cpc', 'demand', 'difficulty', 'chance', 'relevance', 'rank', 'checked', 'verdict', 'url', 'updated']; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + [ks, ...rows(P()).map((k) => ks.map((x) => k[x]))].map((r) => r.map(c).join(',')).join('\n')], { type: 'text/csv' })); a.download = 'keywords.csv'; a.click(); }
};
const fail = (e) => { msgs = [e.message]; draw(); };
document.addEventListener('click', async (e) => { const t = e.target.closest('[data-act]'); if (!t || t.disabled) return; try { await A[t.dataset.act](t.dataset, t); } catch (x) { if ($('#sd').open) $('#sf .err').textContent = x.message; else fail(x); } });
document.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target; const v = Object.fromEntries(new FormData(f)); const er = f.querySelector('.err');
  try {
    if (f.id === 'pf') { const p = await api('/api/projects', v); cur = p.id; store.set('project', cur); view = 'overview'; msgs = []; filt = {}; picked.clear(); $('#pd').close(); await load(); }
    if (f.id === 'sf') { const b = Object.fromEntries(Object.entries(v).filter(([, x]) => x)); if (Object.keys(b).length) { await api('/api/settings', b); toast('Saved'); } $('#sd').close(); await load(); }
    if (f.id === 'rf') { M().seeds = v.seeds; stream('research', { seeds: v.seeds.split(/[,\n]/), limit: +v.limit, deep: v.mode === 'deep', exact: v.mode === 'exact' }); }
    if (f.id === 'tf') { put(await act('track', { terms: v.term.split(','), tracked: true })); draw(); }
    if (f.id === 'cf') { put(await act('update', { competitors: [...(P().competitors || []), v.c] })); msgs = []; draw(); }
    if (f.id === 'of') { put(await act('update', { draft: M().draft })); toast('Draft saved'); }
  } catch (x) { if (er) er.textContent = x.message; else fail(x); }
});
document.addEventListener('input', (e) => { const t = e.target; if (t.dataset.f) { filt[t.dataset.f] = t.value; table(P()); } if (t.closest('#of')) { M().draft[t.name] = t.value.replace(t.name === 'description' && app(P()) ? /$^/ : /\n/g, ' '); cover(P()); } if (t.name === 'seeds') M().seeds = t.value; });
document.addEventListener('change', async (e) => {
  const t = e.target;
  try {
    if (t.id === 'proj') { cur = t.value; store.set('project', cur); msgs = []; filt = {}; picked.clear(); draw(); }
    if (t.dataset.pick) { const l = t.dataset.pick === '*' ? rows(P()).map((k) => k.term) : [t.dataset.pick]; l.forEach((x) => (t.checked ? picked.add(x) : picked.delete(x))); table(P()); }
    if (t.id === 'auto') { put(await act('update', { auto: t.checked })); toast(t.checked ? 'Daily checks on' : 'Daily checks off'); }
    if (t.id === 'revapp') { M().revId = t.value; draw(); }
    if (t.id === 'gscf' && t.files[0]) { put(await act('gsc', { csv: await t.files[0].text() })); msgs = []; draw(); toast('Imported'); }
    if (t.name === 'platform') label();
  } catch (x) { fail(x); }
});
const label = () => { $('#tl').textContent = { web: 'Web address', play: 'Play Store link or package name', ios: 'App Store link or app ID' }[$('#pf').platform.value]; };
const CC = 'us in gb ca au nz ie sg my ph id th vn jp kr hk tw ae sa eg za ng ke pk bd lk np de at ch fr be nl es pt it pl cz ro hu gr se no dk fi tr ua il br mx ar cl co pe'.split(' '); const LC = 'en hi gu mr ta te bn kn ml pa ur es pt fr de it nl pl sv no da fi cs ro hu el tr uk ru ar he fa id ms th vi ja ko zh fil'.split(' ');
function defaults() { const o = (l, n, s) => l.map((c) => [n(c), c]).sort((a, b) => a[0].localeCompare(b[0])).map(([x, c]) => `<option value="${c}" ${c === s ? 'selected' : ''}>${esc(x)}</option>`).join(''); $('#pf').country.innerHTML = o(CC, region, 'us'); $('#pf').lang.innerHTML = o(LC, tongue, 'en'); label(); }
$('#d').addEventListener('close', () => { $('#d').dataset.t = ''; });
load().catch((e) => { $('#main').innerHTML = `<p class="note">${esc(e.message)}</p>`; });
