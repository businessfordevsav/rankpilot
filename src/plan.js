// Turns the data into a prioritised to-do list. Each action says what to change, why, and how to do it.
import { hasPhrase, coverage, countPhrase, gapTerms, keyWords, norm, words, sameSite } from './text.js';
import { appStrength, isGiant } from './score.js';

const act = (impact, title, why, how) => ({ impact, title, why, how });
const ORDER = { high: 0, medium: 1, low: 2 };
const sort = (l) => l.sort((a, b) => ORDER[a.impact] - ORDER[b.impact]);
const median = (l) => { const s = l.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const fmt = (n) => Number(n).toLocaleString('en-US');
const list = (l) => l.map((x) => `“${x}”`).join(', ');
export const titleCase = (s) => String(s).replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
export const brandOf = (t) => String(t || '').split(/\s*[:|–—]\s*|\s+-\s+/)[0].trim();
const PROMO = /\b(best|free|#\s?1|no\.?\s?1|top|new|sale|discount|download|install)\b/i;

export function titleIdeas (target, terms, max = 30) {
  const brand = brandOf(target.title); const out = [];
  for (const t of terms) {
    if (PROMO.test(t)) continue;
    const s = hasPhrase(brand, t) ? brand : `${brand}: ${titleCase(t)}`;
    if ([...s].length <= max && !out.includes(s)) out.push(s);
  }
  return out.slice(0, 5);
}
/** Fills Apple's hidden 100-character keyword field with words not already used in the visible name. */
export function iosKeywordField (target, terms) {
  const used = new Set(words(target.title)); let out = '';
  for (const w of terms.flatMap(keyWords)) {
    if (used.has(w)) continue;
    const next = out ? `${out},${w}` : w;
    if ([...next].length > 100) continue;
    used.add(w); out = next;
  }
  return out;
}

export function asoPlan ({ keyword, target, top, rank, platform, checked }) {
  const a = []; const ios = platform === 'ios';
  const rivals = top.filter((x) => x.id !== target?.id && x.bundleId !== target?.id).slice(0, 5);
  const inTitles = rivals.filter((x) => hasPhrase(x.title, keyword)).length;
  if (target) {
    const promo = target.title.match(PROMO);
    if (!hasPhrase(target.title, keyword)) {
      const idea = titleIdeas(target, [keyword])[0];
      a.push(act(inTitles >= 2 ? 'high' : 'medium', `Put “${keyword}” in the app ${ios ? 'name' : 'title'}`,
        `${inTitles} of the top ${rivals.length} competing apps use the exact phrase in their title. The title carries the most keyword weight.`,
        idea ? `Try “${idea}” (${[...idea].length}/30 characters). Only change it if this is your most important keyword.`
          : `The phrase doesn't fit in 30 characters next to your brand. ${ios ? 'Use it in the 30-character subtitle.' : 'Put it in the short description.'}`));
    }
    if (promo && !ios) a.push(act('high', `Remove “${promo[0]}” from the title`, 'Google Play’s metadata policy does not allow promotional or ranking words in titles.', 'Replace it with a descriptive keyword.'));
    if (ios) {
      a.push(act('medium', 'Check your subtitle and keyword field', 'Apple indexes the name, subtitle and hidden keyword field. The last two are not public, so this tool cannot read them.',
        `Make sure ${list(keyWords(keyword))} appear once across those three fields. Don't repeat a word; Apple combines them for you.`));
    } else {
      if (!hasPhrase(target.summary, keyword)) {
        a.push(act(coverage(target.summary, keyword) === 1 ? 'low' : 'high', `Use “${keyword}” in the short description`, 'The 80-character short description is indexed and is the first line people read.',
          `Yours is now: “${target.summary || 'empty'}” (${[...(target.summary || '')].length}/80).`));
      }
      const mine = countPhrase(target.description, keyword);
      const theirs = median(rivals.filter((r) => r.description).map((r) => countPhrase(r.description, keyword)));
      if (mine < 2) {
        a.push(act('medium', `Mention “${keyword}” in the full description`, `You use the exact phrase ${mine} time${mine === 1 ? '' : 's'}${theirs != null ? `; the typical top competitor uses it ${theirs}` : ''}.`,
          'Use it once in the first two lines and once or twice later, in natural sentences. Repeating it in a list is keyword stuffing and can get a listing rejected.'));
      } else if (mine > 8) a.push(act('medium', `Use “${keyword}” less often`, `It appears ${mine} times, which can read as keyword stuffing.`, 'Cut it to 3–5 natural uses.'));
    }
    const mr = median(rivals.map((r) => r.rating));
    if (target.rating == null) a.push(act('high', 'Get your first ratings', `Your app shows no public rating. Competitors here average about ${mr ? mr.toFixed(1) : 'an established score'}.`, `Show the ${ios ? 'SKStoreReviewController' : 'Play In-App Review'} prompt after a good moment, such as a finished task. Never offer rewards for reviews.`));
    else if (mr && target.rating < mr - 0.2) a.push(act('high', `Raise your rating from ${target.rating.toFixed(1)}`, `The typical top app here has ${mr.toFixed(1)}.`, 'Read your recent 1–3 star reviews, fix the most common complaint, reply to those users, then ask happy users to rate.'));
    const key = ios ? 'ratings' : 'installs';
    const m = median(rivals.map((r) => r[key]));
    if (m && target[key] != null && m > target[key] * 5) {
      a.push(act('high', `Close the ${ios ? 'ratings' : 'install'} gap, or pick an easier keyword`, `You have about ${fmt(target[key])}; the typical top app has ${fmt(m)}. Text changes alone rarely close a gap this size.`,
        'Send outside traffic to the listing (social, communities, your website) and win longer, more specific keywords first.'));
    }
    if (target.screenshots != null && target.screenshots < 5) a.push(act('medium', `Add screenshots (you have ${target.screenshots})`, 'More people installing after they see your listing helps you hold a ranking.', 'Lead with one benefit per screenshot and write it in large text on the image.'));
    if (target.updated && Date.now() - target.updated > 120 * 864e5) a.push(act('medium', 'Ship an update', `Your last update was ${Math.round((Date.now() - target.updated) / 864e5)} days ago.`, 'Even a small bug-fix release shows the app is maintained.'));
    if (!ios) a.push(act('low', 'Test before you commit', 'A title change can help one keyword and hurt another.', 'Use Store listing experiments in Play Console for the icon, screenshots and descriptions. Change one thing at a time and give it 2–4 weeks.'));
  }
  return {
    actions: sort(a),
    gaps: target ? gapTerms(rivals.map((r) => `${r.title} ${r.summary} ${r.description}`), `${target.title} ${target.summary} ${target.description}`, { min: 3, exclude: rivals.map((r) => brandOf(r.title)) }) : [],
    top: top.slice(0, 10).map((x, i) => ({ rank: i + 1, title: x.title, by: x.developer, url: x.url, icon: x.icon, rating: x.rating, size: ios ? x.ratings : x.installs, match: hasPhrase(x.title, keyword), mine: x.id === target?.id, strength: appStrength(x, platform) })),
    rank, checked
  };
}

export function seoPlan ({ keyword, target, results = [], pages = [], questions = [], rank, checked, ownDomain, rankingUrl, hasSerp }) {
  const a = [];
  if (target) {
    if (target.noindex) a.push(act('high', 'Remove the noindex tag', 'This page tells Google not to list it, so it cannot rank at all.', 'Delete “noindex” from the robots meta tag or the X-Robots-Tag header.'));
    const isHome = (() => { try { return new URL(target.url).pathname === '/'; } catch { return false; } })();
    if (coverage(`${target.title} ${target.h1.join(' ')}`, keyword) < 0.5 && isHome) {
      a.push(act('high', `Create a page just for “${keyword}”`, 'Your home page is about something broader. A focused page is easier to rank than stretching the home page.',
        `Publish it at /${norm(keyword).replace(/ /g, '-')}, answer the search fully, and link to it from your home page.`));
    }
    if (!hasPhrase(target.title, keyword)) {
      const s = `${titleCase(keyword)} | ${brandOf(target.title) || ownDomain}`;
      a.push(act('high', `Put “${keyword}” in the page title`, `Your title is “${target.title || 'missing'}”. It is one of the strongest on-page signals and the headline people click.`, `For example “${s}” (${s.length} characters; aim for under 60).`));
    }
    if (!target.h1.some((h) => coverage(h, keyword) === 1)) a.push(act('medium', 'Match the main heading to the keyword', target.h1.length ? `Your H1 is “${target.h1[0]}”.` : 'The page has no H1.', `Use one H1 that contains ${list(keyWords(keyword))}.`));
    if (!hasPhrase(target.summary, keyword)) a.push(act('low', 'Use the keyword in the meta description', 'It is not a ranking signal, but Google bolds matching words, which helps clicks.', 'Write 120–155 characters: the keyword, one benefit, one reason to click.'));
    const mw = median(pages.map((p) => p.wordCount));
    if (mw && target.wordCount < mw * 0.6) a.push(act('high', 'Cover the topic more fully', `Your page has about ${fmt(target.wordCount)} words; the top pages have about ${fmt(mw)}. Length is not the goal, but the gap suggests missing topics.`, 'Add sections for the missing topics listed below. Don\'t pad.'));
    if (target.wordCount < 80) a.push(act('high', 'Make your text visible without JavaScript', `Only ${target.wordCount} words were found in the raw HTML, so the page probably renders in the browser.`, 'Use server-side rendering or static generation (Next.js, Astro, Nuxt) for public pages.'));
  }
  if (rank && rank > 3 && rank <= 20) a.push(act('high', `You are already at ${rank}: strengthen this page first`, 'Moving up from here is usually faster than starting a new page.', `Add 3–5 internal links to ${rankingUrl || 'this page'} from your related pages, using “${keyword}” or a close variation as the link text.`));
  const giants = results.slice(0, 10).filter((r) => isGiant(r.domain));
  if (giants.length >= 5) a.push(act('medium', 'Get onto the pages that already rank', `${giants.length} of the top 10 results are very large sites (${[...new Set(giants.map((g) => g.domain))].slice(0, 4).join(', ')}).`, 'Contribute helpful posts or a video there, and target a longer version of this keyword on your own site.'));
  if (questions.length) a.push(act('medium', 'Answer the questions people ask', `Google shows these for the keyword: ${list(questions.slice(0, 4))}.`, 'Use each question as an H2 and answer it directly in the first two sentences.'));
  const others = [...new Set(results.filter((r) => !sameSite(r.url, ownDomain) && !isGiant(r.domain)).map((r) => r.domain))].slice(0, 4);
  if (others.length) a.push(act('medium', 'Earn links from relevant sites', 'Links from trusted, related sites remain a major ranking factor, and this tool cannot measure them for free.', `See who links to ${others.join(', ')} with a free backlink checker, then pitch the same sites. Never buy links.`));
  const mine = target ? `${target.title} ${target.summary} ${target.description}` : '';
  return {
    actions: sort(a),
    gaps: target ? gapTerms(pages.map((p) => `${p.title} ${p.h1.join(' ')} ${p.headings.join(' ')}`), mine, { min: 2 }) : [],
    top: results.slice(0, 10).map((r) => ({ rank: r.rank, title: r.title, by: r.domain, url: r.url, match: hasPhrase(r.title, keyword), mine: sameSite(r.url, ownDomain), giant: isGiant(r.domain) })),
    questions, rank, checked, hasSerp
  };
}

const check = (ok, title, detail, fix, impact = 'medium') => ({ ok, title, detail, fix: ok ? '' : fix, impact });
const auditScore = (c) => {
  const w = { high: 3, medium: 2, low: 1 };
  return Math.round(100 * c.filter((x) => x.ok).reduce((s, x) => s + w[x.impact], 0) / c.reduce((s, x) => s + w[x.impact], 0));
};
export function siteAudit (p, files) {
  const c = [
    check(!p.noindex, 'Google may list this page', p.noindex ? 'A noindex rule was found' : 'No noindex rule', 'Remove the noindex rule.', 'high'),
    check(!files.blocksAll, 'robots.txt allows Google', files.blocksAll ? 'The whole site is blocked' : files.robots.ok ? 'Not blocked' : files.robots.missing ? 'No robots.txt, which is fine' : 'Could not read robots.txt', 'Remove “Disallow: /”.', 'high'),
    check(p.title.length >= 15 && p.title.length <= 65, 'Page title length', p.title ? `${p.title.length} characters: “${p.title}”` : 'Missing', 'Write a 30–60 character title that starts with your main keyword.', 'high'),
    check(p.wordCount >= 200, 'Readable text in the HTML', `${fmt(p.wordCount)} words`, p.wordCount < 80 ? 'The page probably needs JavaScript to show text. Render it on the server.' : 'Add useful text about what this page offers.', 'high'),
    check(p.h1.length === 1, 'One main heading', `${p.h1.length} H1 tags`, 'Use exactly one H1 that describes the page.'),
    check(p.summary.length >= 70 && p.summary.length <= 165, 'Meta description', p.summary ? `${p.summary.length} characters` : 'Missing', 'Write 120–155 characters that make people want to click.'),
    check(files.sitemap.ok, 'Sitemap', files.sitemap.ok ? 'Found' : files.sitemap.missing ? 'Not found' : 'Could not be read', 'Publish /sitemap.xml, list it in robots.txt and submit it in Google Search Console.'),
    check(!!p.canonical, 'Canonical address', p.canonical || 'Missing', 'Add <link rel="canonical"> with the preferred address.'),
    check(p.viewport, 'Mobile setup', p.viewport ? 'Viewport tag found' : 'Missing', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.', 'high'),
    check(/^https:/.test(p.url), 'Secure connection', p.url.split(':')[0], 'Move the site to HTTPS.', 'high'),
    check(p.ms < 1500, 'Server speed', `${p.ms} ms to first response from your computer`, 'Add caching or a CDN. Check Core Web Vitals in PageSpeed Insights too.'),
    check(p.internalLinks >= 5, 'Internal links', `${p.internalLinks} pages linked`, 'Link to your important pages with descriptive text.'),
    check(p.imagesNoAlt === 0, 'Image descriptions', p.images ? `${p.imagesNoAlt} of ${p.images} images have no alt attribute` : 'No images', 'Describe each useful image in its alt attribute.', 'low'),
    check(p.schema.length > 0 && !p.schema.includes('INVALID'), 'Structured data', p.schema.join(', ') || 'None', 'Add JSON-LD that fits the page (Organization, SoftwareApplication, Product, Article).', 'low'),
    check(p.og, 'Social preview', p.og ? 'Found' : 'Incomplete', 'Add og:title and og:image.', 'low'),
    check(!!p.lang, 'Page language', p.lang || 'Missing', 'Set the lang attribute on <html>.', 'low')
  ];
  return { score: auditScore(c), checks: c };
}
/** Whole-site findings, grouped by problem with the affected addresses. */
export function crawlAudit ({ pages, failed, files, linked }) {
  const path = (p) => p.url; const g = [];
  const add = (impact, title, how, items) => { if (items.length) g.push({ impact, title, how, count: items.length, items: items.slice(0, 50) }); };
  const dup = (key) => { const m = new Map(); for (const p of pages) { const v = key(p).trim(); if (v) m.set(v, [...(m.get(v) || []), p]); } return [...m].filter(([, l]) => l.length > 1).flatMap(([v, l]) => l.map((p) => ({ url: p.url, note: v }))); };
  add('high', 'Pages that don\'t load', 'Restore the page, redirect it to the closest match, or remove the links to it.', failed.map((f) => ({ url: f.url, note: `${f.status || f.error}${f.from && f.from !== 'sitemap' ? `, linked from ${f.from}` : f.from ? ', listed in the sitemap' : ''}` })));
  add('high', 'Pages hidden from Google', 'Remove noindex if you want these pages in search.', pages.filter((p) => p.noindex).map((p) => ({ url: path(p) })));
  add('high', 'Missing page titles', 'Write a unique 30–60 character title.', pages.filter((p) => !p.title).map((p) => ({ url: path(p) })));
  add('high', 'Same title on several pages', 'Give each page its own title, or merge pages that cover the same topic.', dup((p) => p.title));
  add('high', 'Almost no text without JavaScript', 'Render these pages on the server so their text is in the HTML.', pages.filter((p) => p.wordCount < 50).map((p) => ({ url: path(p), note: `${p.wordCount} words` })));
  add('medium', 'Thin pages', 'Add useful detail, merge the page into a stronger one, or leave it if it is meant to be short (such as contact).', pages.filter((p) => p.wordCount >= 50 && p.wordCount < 200).map((p) => ({ url: path(p), note: `${p.wordCount} words` })));
  add('medium', 'Main heading missing or repeated', 'Use exactly one H1 per page.', pages.filter((p) => p.h1.length !== 1).map((p) => ({ url: path(p), note: `${p.h1.length} H1 tags` })));
  add('medium', 'Missing meta descriptions', 'Write 120–155 characters that give a reason to click.', pages.filter((p) => !p.summary).map((p) => ({ url: path(p) })));
  add('medium', 'Same meta description on several pages', 'Write one for each page.', dup((p) => p.summary));
  add('medium', 'In the sitemap but not linked', 'Link to these from related pages so Google and visitors can find them.', pages.filter((p) => ![...new Set([p.requested, p.url])].some((u) => linked.has(u.replace(/\/$/, '')))).map((p) => ({ url: path(p) })));
  add('medium', 'Slow responses', 'Cache these pages or speed up the server work behind them.', pages.filter((p) => p.ms > 1500).map((p) => ({ url: path(p), note: `${p.ms} ms` })));
  add('low', 'Titles likely to be cut off', 'Keep titles under about 60 characters, with the keyword first.', pages.filter((p) => p.title.length > 65).map((p) => ({ url: path(p), note: `${p.title.length} characters` })));
  add('low', 'Links that redirect', 'Link straight to the final address.', pages.filter((p) => p.redirected).map((p) => ({ url: p.requested, note: `goes to ${p.url}` })));
  add('low', 'Images without a description', 'Add alt text to useful images.', pages.filter((p) => p.imagesNoAlt).map((p) => ({ url: path(p), note: `${p.imagesNoAlt} images` })));
  const w = { high: 3, medium: 1.5, low: 0.5 };
  const lost = g.reduce((s, x) => s + w[x.impact] * Math.min(1, 0.3 + x.count / Math.max(pages.length, 1)), 0) + (files.blocksAll ? 10 : 0);
  return { score: Math.max(0, Math.round(100 - lost * 6)), groups: g.sort((a, b) => ORDER[a.impact] - ORDER[b.impact]), pages: pages.map((p) => ({ url: p.url, title: p.title, words: p.wordCount, ms: p.ms, links: p.internalLinks })) };
}
export function appAudit (t, platform, terms) {
  const ios = platform === 'ios'; const len = (s) => [...(s || '')].length;
  const promo = t.title.match(PROMO); const days = t.updated ? Math.round((Date.now() - t.updated) / 864e5) : null;
  const c = [check(len(t.title) >= 20 && len(t.title) <= 30, `${ios ? 'Name' : 'Title'} uses its space`, `${len(t.title)}/30: “${t.title}”`, 'Add a descriptive keyword after your brand name.', 'high')];
  if (!ios) {
    c.push(check(!promo, 'No promotional words in the title', promo ? `Found “${promo[0]}”` : 'Clean', 'Remove it. Google Play policy forbids it.', 'high'),
      check(len(t.summary) >= 60, 'Short description uses its space', `${len(t.summary)}/80: “${t.summary}”`, 'Use 60–80 characters with your second-best keyword.', 'high'));
  }
  c.push(check(len(t.description) >= 1500, 'Full description', `${fmt(len(t.description))}/4,000 characters`, ios ? 'Explain the main uses. Apple does not index this text, but people read it.' : 'Cover each feature and use. Google Play indexes this text.', ios ? 'low' : 'medium'),
    check(t.rating != null && t.rating >= 4.2, 'Rating', t.rating ? `${t.rating.toFixed(1)} from ${fmt(t.ratings || 0)} ratings` : 'No public rating yet', 'Ask happy users with the in-app review prompt and fix common complaints.', 'high'));
  if (t.screenshots != null) c.push(check(t.screenshots >= 5, 'Screenshots', `${t.screenshots}`, 'Add at least 5, each with one clear benefit.'));
  if (!ios) c.push(check(!!t.video, 'Preview video', t.video ? 'Found' : 'None', 'Add a 30-second video that shows the app in use.', 'low'));
  if (days != null) c.push(check(days <= 90, 'Recently updated', `${days} days ago`, 'Release an update.'));
  return { score: auditScore(c), checks: c, titleIdeas: titleIdeas(t, terms), keywordField: ios ? iosKeywordField(t, terms) : null };
}
