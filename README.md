# RankPilot 2

Keyword research, competitor analysis, rank tracking, site audits and listing optimization for websites, Google Play and the App Store. Runs on your computer.

## Start

Needs Node.js 20 or newer.

    npm install
    npm run doctor   # checks that every live source answers
    npm start        # then open http://localhost:4321

## Sections

| Section | What it does | Needs a key? |
|---|---|---|
| Keywords | Finds and scores searches, or scores your own list | No (website rank and difficulty: Serper) |
| Topics | Groups keywords one page can rank for, and flags your pages that compete | No (more accurate with Serper) |
| Competitors | Content comparison, share of market, keyword gap | Content: no. The rest, for websites: Serper |
| Rank tracker | History, visibility, daily checks | Websites: Serper |
| Optimizer | Live keyword coverage while you write a title, description or listing | No |
| Site audit / Listing check | Crawls up to 300 pages / checks a store listing | No |
| Search Console | Real clicks and positions from an exported Queries.csv | No |
| Reviews | Complaints and customer wording, for you and competitors | No |

Exact search volume and CPC come from DataForSEO if you save a login. Each research run makes one paid request.

## Scores (0-100, estimates; formulas in `src/score.js`)

- **Demand**: monthly searches on a log scale if DataForSEO is connected, otherwise how early autocomplete suggests the keyword.
- **Difficulty, apps**: keyword in the top 10 titles (40%), popularity of those apps (60%).
- **Difficulty, web**: keyword in titles (45%), very large sites (35%), home pages (20%). Backlinks are not included.
- **Chance, apps**: your popularity against each app in the top 10 (75%), and how many leave the keyword out of their title (25%).
- **Relevance**: your own wording, your starting keywords, and whether the same rivals keep appearing.
- **Opportunity**: demand 40%, chance or low difficulty 35%, relevance 25%, multiplied so one weak factor pulls it down. Plus 8 if you rank 4-20.
- **Visibility**: estimated share of available clicks you get, by position.

Topics share at least 3 of the top 10 results on the web, 5 for apps.

## Daily rank checks

Switch it on in Rank tracker to check while the app is open. To check when it is closed, add this to `crontab -e` with your own paths:

    0 9 * * * cd /path/to/rankpilot && /path/to/npm run ranks

## Limits

- Google Play and autocomplete are read from public pages, not official APIs. If one changes, `npm run doctor` shows which.
- iPhone demand uses Google searches because Apple's data is not public. App Store order comes from Apple's search API and can differ from the phone.
- The crawler reads HTML without running JavaScript.
- Keys and data are in `data/rankpilot.json`. Don't share that folder.
