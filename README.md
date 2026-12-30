<div align="center">

# RankPilot

**Find keywords you can win, see who ranks now, and get a clear list of what to change.**

SEO for websites and ASO for Google Play and the App Store, in one app that runs on your computer.

![Node.js 20+](https://img.shields.io/badge/node-20%2B-0a6b45)
![Platforms](https://img.shields.io/badge/platforms-Web%20%7C%20Google%20Play%20%7C%20App%20Store-0a6b45)
![Runs locally](https://img.shields.io/badge/runs-locally-0a6b45)

[Quick start](#quick-start) · [Features](#features) · [Data sources](#data-sources) · [How scoring works](#how-scoring-works) · [Limits](#limits)

</div>

![RankPilot overview with next actions, rank distribution and visibility over time](docs/overview.png)

<sub>Screenshots use made-up apps and numbers.</sub>

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/businessfordevsav/rankpilot.git
cd rankpilot
npm install
npm start
```

Open **http://localhost:4321**, select **Add project**, and enter a website, Play Store link or App Store link.

To check that every live data source answers from your network, run `npm run doctor`.

## Features

| | What you get | Website | Android | iPhone |
|---|---|:---:|:---:|:---:|
| **Keywords** | Related searches with demand, difficulty, relevance and an opportunity score | ✅ | ✅ | ✅ |
| **Keyword plan** | Who ranks now, words they use that you don't, and fixes in priority order | ✅ | ✅ | ✅ |
| **Topics** | Keywords grouped by the page or theme that can rank for them | ✅ | ✅ | ✅ |
| **Competitors** | Share of market and keyword gaps, plus content gaps for websites | ✅ | ✅ | ✅ |
| **Rank tracker** | Rank history, visibility trend and optional daily checks | 🔑 | ✅ | ✅ |
| **Optimizer** | Live keyword coverage while you write titles and descriptions | ✅ | ✅ | ✅ |
| **Site audit** | Crawl of up to 300 pages for broken, thin, duplicate, slow or hidden pages | ✅ | – | – |
| **Search Console** | Quick wins from your exported clicks and positions | ✅ | – | – |
| **Listing check** | Store listing score with fixes | – | ✅ | ✅ |
| **Reviews** | Common complaints and the words happy users repeat | – | ✅ | ⚠️ |

🔑 Needs a Serper key. Without one, websites also have no rank, difficulty, market share or keyword gap.<br>
⚠️ Depends on Apple's review feed, which often returns nothing.

<details>
<summary><b>More screenshots</b></summary>

**Keywords**

![Keyword table with opportunity, demand, difficulty, chance, rank and advice](docs/keywords.png)

**Competitors**

![Share of market table comparing apps](docs/competitors.png)

**Optimizer**

![Listing editor beside a live keyword coverage table](docs/optimizer.png)

</details>

## Data sources

App projects work without any key. Website projects do too, apart from the features marked 🔑.

| Source | Used for | Cost |
|---|---|---|
| Google autocomplete, Google Play, App Store search | Keyword ideas, demand, app ranks | Free, no key |
| Google Search Console export (`Queries.csv`) | Real clicks and positions for your site | Free, no key |
| [Serper](https://serper.dev) (optional) | Google rankings, difficulty and website competitors | Free searches at sign-up, then paid |
| [DataForSEO](https://dataforseo.com) (optional) | Monthly Google search volume and CPC | Paid, one request per research run |

Add keys under **Data sources** in the app. You can also set `SERPER_API_KEY` as an environment variable.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Starts the app on port 4321 |
| `PORT=4400 npm start` | Uses another port |
| `npm run doctor` | Tests each live data source |
| `npm run ranks` | Checks every tracked keyword once |
| `npm test` | Runs the automated tests |

### Daily rank checks

Turn on **Check daily while RankPilot is open** in the Rank tracker. To check when the app is closed, add this to `crontab -e` with your own paths:

```cron
0 9 * * * cd /path/to/rankpilot && /path/to/npm run ranks
```

## How scoring works

Scores run from 0 to 100 and are estimates. The formulas are in [`src/score.js`](src/score.js).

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

## Limits

- **No ranking guarantee.** RankPilot shows where you have a realistic chance and what to change.
- **No backlink data.** Website difficulty doesn't include links to the ranking pages.
- **Unofficial sources.** Google Play and autocomplete data come from public pages, which can change or block frequent requests. Use licensed data if you offer this as a service.
- **iPhone data is approximate.** Demand uses Google searches as a stand-in, and rank order comes from Apple's search API, which can differ from the App Store app.
- **No JavaScript in the crawler.** It reads the HTML your server sends.

## Privacy and security

- Projects, history and keys are stored in `data/rankpilot.json` on your computer. Git ignores the `data` folder.
- Keys are saved as plain text in that file, so don't share it.
- Keywords and app or site addresses are sent to the data sources above to look them up.
- The server only accepts connections from your own computer. It has no login, so don't put it on a public server as it is.

## Project structure

```text
public/            The app's screens (plain HTML, CSS and JavaScript)
src/
  server.js        Local web server and API
  engine.js        Research, rank checks, audits and comparisons
  sources.js       All network requests, with rate limits and caching
  score.js         Scoring formulas
  insights.js      Topics, competitors, gaps and Search Console analysis
  plan.js          Fixes and audit rules
  store.js         Saves projects to disk
  text.js          Text matching for any language
  cli.js           npm run ranks
  doctor.js        npm run doctor
test/              Automated tests with sample data
```

There is no build step. Change a file in `public/` and refresh the page, or restart the app after changing `src/`.
