![RankPilot: know which keywords you can win](docs/banner.png)

<p align="center">
<a href="#quick-start"><b>Quick start</b></a> &nbsp;·&nbsp; <a href="#what-it-does"><b>What it does</b></a> &nbsp;·&nbsp; <a href="#what-works-where"><b>What works where</b></a> &nbsp;·&nbsp; <a href="#how-scoring-works"><b>Scoring</b></a> &nbsp;·&nbsp; <a href="#limits"><b>Limits</b></a>
</p>

RankPilot finds the searches your website or app can realistically rank for, shows who holds those spots today, and turns the gap into a task list. It also checks whether AI assistants recommend you, and tells you whether each fix worked.

It runs on your computer. Android and iPhone apps need no API key, and much of the website toolkit doesn't either.

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/businessfordevsav/rankpilot.git
cd rankpilot
npm install
npm start
```

Open **http://localhost:4321** and add a website, Play Store link or App Store link. RankPilot reads it and suggests your first keywords.

## What it does

### See where you stand

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/overview-dark.png">
  <img src="docs/overview.png" alt="Overview with search visibility, next actions and an opportunity map">
</picture>

The overview shows your search visibility over time, your next best moves, and a map of every keyword by demand and chance. Print it as a one-page report for a client or teammate.

### Find keywords worth the effort

![Keyword table with opportunity, demand, difficulty, chance, relevance and rank](docs/keywords.png)

Start from a few words or paste your own list. Every keyword gets an opportunity score and plain advice: *Push now*, *Easy win*, *Long game*. Related keywords are grouped into topics, so you know which ones belong on the same page.

### Get a plan for each one

![Keyword plan with prioritized fixes](docs/plan.png)

Open a keyword to see what to change, why it matters and how to do it, based on the pages or apps that rank now.

### Check that it worked

![Task list showing rank before and after each finished fix](docs/tasks.png)

Send any fix to your tasks. RankPilot records your rank when you finish it and compares it with later checks.

### Get recommended by AI assistants

![AI answers page showing how often assistants mention you, who else they name, and their sources](docs/ai-answers.png)

Ask Gemini and Perplexity your customers' questions, or paste an answer from any assistant without a key. See how often you're mentioned, who gets recommended instead, and which sites the answers rely on. A readiness check finds what stops assistants from reading or understanding you.

### Earn the right backlinks

![Backlinks page with outreach opportunities and a live link checker](docs/backlinks.png)

Find lists that name your competitors but not you, check that promised links are live, and compare who links to them with who links to you.

### And the rest

- **Markets:** compare the same keywords in up to 15 countries before you translate or advertise.
- **Writing briefs:** a ready-to-use outline for any keyword, with questions, topics and internal links.
- **Change alerts:** rank drops, new rivals in the top 3, and competitors who rewrite their listing.

- **Competitors:** who takes the clicks in your market, and the keywords and topics they cover that you don't.
- **Optimizer:** write a title or description and watch keyword coverage change as you type.
- **Site audit:** crawls up to 300 pages for broken, thin, duplicate, slow or hidden pages.
- **Search Console import:** finds searches where you're close to the top, or seen but not clicked.
- **Reviews:** groups common complaints about your app or a competitor's, and the words happy users repeat.

<sub>Screenshots use made-up apps and numbers.</sub>

## What works where

| | Website | Android | iPhone |
|---|:---:|:---:|:---:|
| Keyword ideas, demand, topics, optimizer, tasks | ✅ | ✅ | ✅ |
| Rank, difficulty, market share, keyword gaps | 🔑 | ✅ | ✅ |
| Markets | 🔑 | ✅ | ✅ |
| AI readiness, pasted AI answers | ✅ | ✅ | ✅ |
| Site audit, content gaps, writing briefs, Search Console | ✅ | – | – |
| Backlink import and link checker | ✅ | – | – |
| Listing check | – | ✅ | ✅ |
| Reviews | – | ✅ | ⚠️ |

🔑 Needs a [Serper](https://serper.dev) key, which includes free searches at sign-up.<br>
⚠️ Apple's review feed often returns nothing. RankPilot says so when that happens.

### Optional data sources

| Source | Adds | Cost |
|---|---|---|
| [Serper](https://serper.dev) | Google rankings, competitors, link opportunities | Free searches at sign-up, then prepaid |
| [DataForSEO](https://dataforseo.com) | Search volume, CPC, backlink comparison | Prepaid, charged per request |
| [Gemini](https://aistudio.google.com/apikey) | Automatic AI answer checks | Needs a project with billing on |
| [Perplexity](https://www.perplexity.ai/account/api) | Automatic AI answer checks | Paid per question |

Add keys under **Data sources** in the app.

## Use it from Claude Code

RankPilot includes an MCP server, so an AI coding assistant can read your keywords, plans and site problems, then fix them in your code.

```bash
claude mcp add rankpilot -- node /path/to/rankpilot/src/mcp.js
```

Then ask something like: *“Use RankPilot to find the high-impact problems on my site and fix them in this repo.”* The assistant can read your projects and add tasks. It can't delete anything or see your keys.

## Commands

| | |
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

Projects, history and keys stay in `data/rankpilot.json` on your computer, and Git ignores that folder. Keys are saved as plain text, so don't share the file. Keywords, questions and site or app addresses are sent to the data sources above to look them up.

The server only accepts connections from your own computer and has no login, so don't put it on a public server as it is.

## For developers

Plain Node.js, HTML, CSS and JavaScript, with two dependencies and no build step.

```text
public/          Screens
src/
  sources.js     All network requests, with rate limits and caching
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
