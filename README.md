<p align="center"><img src="docs/banner.webp" alt="RankPilot: know which keywords you can win"></p>

<h3 align="center">Find the searches you can win. See who holds them now. Know what to change.</h3>

<p align="center">
<a href="#quick-start">Quick start</a> &nbsp;•&nbsp;
<a href="#features">Features</a> &nbsp;•&nbsp;
<a href="#what-works-where">What works where</a> &nbsp;•&nbsp;
<a href="#data-sources">Data sources</a> &nbsp;•&nbsp;
<a href="#use-it-from-claude-code">Claude Code</a> &nbsp;•&nbsp;
<a href="#how-scoring-works">Scoring</a> &nbsp;•&nbsp;
<a href="#limits">Limits</a>
</p>

<br>

RankPilot is a search optimization workspace for **websites, Android apps and iPhone apps**. It finds realistic keywords, compares you with whoever ranks today, checks whether AI assistants recommend you, and records whether each fix worked.

It runs on your own computer. App projects work without any API key, and so does much of the website toolkit.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/overview-dark.webp">
  <img src="docs/overview.webp" alt="Overview with search visibility, next actions and an opportunity map">
</picture>

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/businessfordevsav/rankpilot.git
cd rankpilot
npm install
npm start
```

Open **http://localhost:4321**, then:

1. **Add a project.** Paste a website address, Play Store link or App Store link.
2. **Find keywords.** RankPilot reads your site or listing and suggests where to start.
3. **Open a keyword** and send the fixes you agree with to your tasks.
4. **Track it.** Star the keyword, and check back in 2 to 4 weeks.

## Features

### Keywords you can realistically win

Every keyword gets an opportunity score and plain advice, such as *Push now*, *Easy win* or *Long game*. Start from a few words, search from A to Z, or score your own list.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/keywords-dark.webp">
  <img src="docs/keywords.webp" alt="Keyword table with opportunity, volume, difficulty, relevance, rank and advice">
</picture>

### A plan for each one

See what to change, why it matters and how to do it, based on the pages or apps that rank now. For websites, turn any keyword into a writing brief with questions, topics and internal links.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/plan-dark.webp">
  <img src="docs/plan.webp" alt="Keyword plan with fixes in priority order">
</picture>

### Proof that a fix worked

RankPilot saves your rank on the day you finish a task and compares it with later checks. It also tells you when a rank drops, a new rival enters the top 3, or a competitor rewrites its listing.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/tasks-dark.webp">
  <img src="docs/tasks.webp" alt="Task list with the rank before and after each finished fix">
</picture>

### Your place in AI answers

Ask Gemini, OpenAI, Claude and Perplexity what your customers would ask, or paste an answer from any assistant. See how often you are mentioned, who is recommended instead, and which sites the answers rely on.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/ai-answers-dark.webp">
  <img src="docs/ai-answers.webp" alt="Share of AI answers that mention you, with rivals and sources">
</picture>

### Backlinks worth asking for

Find lists that name your competitors but not you, check that promised links are live, and compare who links to them with who links to you.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/backlinks-dark.webp">
  <img src="docs/backlinks.webp" alt="Backlinks page with outreach opportunities">
</picture>

### The right countries

The same keyword can be crowded in one country and open in the next. Compare up to 15 before you translate or advertise.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/markets-dark.webp">
  <img src="docs/markets.webp" alt="Countries ranked by average chance, with rank per keyword">
</picture>

### Listings that cover your keywords

Write a title or description and watch keyword coverage update as you type, within each store's limits.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/optimizer-dark.webp">
  <img src="docs/optimizer.webp" alt="Listing editor beside live keyword coverage">
</picture>

### Also included

| Section | What it does |
|---|---|
| **Topics** | Groups keywords that belong on the same page, and flags pages of yours that compete |
| **Competitors** | Market share, keyword gaps, and topics they cover that you don't |
| **Site audit** | Crawls up to 300 pages for broken, thin, duplicate, slow or hidden pages |
| **Listing check** | Scores a store listing and lists what to fix |
| **AI readiness** | Finds what stops assistants from reading or understanding you |
| **Reviews** | Groups complaints about your app or a competitor's |
| **Search Console** | Turns your exported clicks and positions into quick wins |
| **Report** | Prints the overview as a one-page PDF |

<sub>Screenshots show a made-up project. All names and numbers in them are invented.</sub>

## What works where

| | Website | Android | iPhone |
|---|:---:|:---:|:---:|
| Keyword ideas, demand, topics, optimizer, tasks | ✅ | ✅ | ✅ |
| Rank, difficulty, market share, keyword gaps, markets | 🔑 | ✅ | ✅ |
| AI readiness, pasted AI answers | ✅ | ✅ | ✅ |
| Site audit, content gaps, writing briefs, Search Console | ✅ | – | – |
| Backlink import and link checker | ✅ | – | – |
| Listing check | – | ✅ | ✅ |
| Reviews | – | ✅ | ⚠️ |

🔑 Needs a source for Google rankings. &nbsp; ⚠️ Apple's review feed often returns nothing. RankPilot says so when that happens.

## Data sources

Pick a source for each job, or bring your own. Nothing here is required for app projects.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/sources-dark.webp">
  <img src="docs/sources.webp" alt="Data sources page with a choice of providers for each job">
</picture>

| Job | Built in | Free option |
|---|---|---|
| **Google rankings** | [Serper](https://serper.dev), [SerpApi](https://serpapi.com), [DataForSEO](https://dataforseo.com) | Serper's sign-up searches, SerpApi's monthly allowance, or a Search Console import |
| **Search volume and CPC** | [DataForSEO](https://dataforseo.com) | CSV from Keyword Planner, Ahrefs, Semrush and similar tools |
| **AI assistants** | Gemini, OpenAI, Claude, Perplexity | Paste answers by hand, or use a local model with Ollama |
| **Competitor backlinks** | [DataForSEO](https://dataforseo.com) | CSV from Search Console, Bing or Ahrefs, for your own site |

### Add your own source

Any API that answers in JSON can supply rankings, search volume or AI answers. No code is needed:

1. Open **Data sources** and select **Add your own source**. Templates cover SearchApi, Brave Search, Ollama and OpenAI-compatible APIs.
2. Paste the request from the API's documentation, and put `{keyword}` where the search goes. `{country}`, `{lang}`, `{page}` and `{key}` work too.
3. Select **Test**. RankPilot finds the right fields in the answer and shows you a preview.

Custom sources must use HTTPS, except on `localhost`.

## Use it from Claude Code

RankPilot includes an MCP server, so a coding assistant can read your keywords, plans and site problems, then fix them in your code.

```bash
claude mcp add rankpilot -- node /path/to/rankpilot/src/mcp.js
```

> Use RankPilot to find the high-impact problems on my site and fix them in this repo.

The assistant can read your projects and add tasks. It has no tool to delete anything or show your keys.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Start the app. Use `PORT=4400 npm start` for another port. |
| `npm run doctor` | Check that every live data source answers |
| `npm run ranks` | Check all tracked keywords once |
| `npm test` | Run the tests |

To check ranks daily while the app is closed, add this to `crontab -e` with your own paths:

```cron
0 9 * * * cd /path/to/rankpilot && /path/to/npm run ranks
```

## How scoring works

Scores run from 0 to 100 and are estimates. You can tune the formulas in [`src/score.js`](src/score.js).

<details>
<summary><b>See what goes into each score</b></summary>
<br>

| Score | Based on |
|---|---|
| **Demand** | Monthly searches if DataForSEO is connected. Otherwise, how early autocomplete suggests the keyword. |
| **Difficulty, apps** | Top 10 titles that use the keyword (40%) and how popular those apps are (60%) |
| **Difficulty, websites** | Titles that use the keyword (45%), very large sites (35%) and home pages (20%) in the top 10 |
| **Chance, apps** | Your app's popularity against the top 10 (75%) and how many leave the keyword out of their title (25%) |
| **Relevance** | Your own wording, your starting keywords, and whether the same rivals keep appearing |
| **Opportunity** | Demand (40%), chance or low difficulty (35%) and relevance (25%), multiplied so one weak factor lowers the score. Ranks 4 to 20 get 8 extra points. |
| **Visibility** | Estimated share of available clicks you get at your current ranks |

Keywords form a topic when they share at least 3 of the top 10 results on the web, or 5 for apps. Without ranking data, they are grouped by wording.

</details>

## Limits

- **No ranking guarantee.** RankPilot shows where you have a realistic chance and what to change.
- **Difficulty leaves out backlinks.** Compare link profiles in the Backlinks section instead.
- **AI answers vary.** The same question can get a different answer each time, so follow the trend. Results from an API can also differ from the assistant's own app.
- **Unofficial sources.** Google Play and autocomplete data come from public pages, which can change or block frequent requests. Use licensed data if you offer this as a service.
- **iPhone data is approximate.** Demand uses Google searches as a stand-in, and rank order can differ from the App Store app.
- **The crawler doesn't run JavaScript.** It reads the HTML your server sends.

## Your data

Projects, history and keys stay in `data/rankpilot.json` on your computer, and Git ignores that folder. Keys are saved as plain text, so don't share the file. Keywords, questions and site or app addresses are sent to the data sources you use to look them up.

The server only accepts connections from your own computer and has no login, so don't put it on a public server as it is.

## For developers

Plain Node.js, HTML, CSS and JavaScript, with two dependencies and no build step.

```text
public/          Screens
src/
  sources.js     All network requests, with rate limits and caching
  providers.js   Built-in data sources and which one is used
  custom.js      Your own data sources
  engine.js      Research, rank checks, audits and comparisons
  score.js       Scoring formulas
  insights.js    Topics, competitors, gaps and Search Console analysis
  plan.js        Fixes and audit rules
  ai.js          AI answer analysis and readiness checks
  links.js       Backlink analysis
  checks.js      Daily rank and competitor checks
  mcp.js         Connection for Claude Code and other assistants
  server.js      Local server and API
  store.js       Saves projects to disk
test/            Tests with sample data
```

The interface uses [Geist](https://github.com/vercel/geist-font), under the SIL Open Font License.
