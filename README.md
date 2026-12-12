# Insider Tape

A personal feed of insider buying and selling, pulled from SEC EDGAR Form 4 filings.

- **Buys**: open-market purchases by officers and directors (the strongest signal)
- **Clusters**: stocks where 2+ different insiders bought in the last 30 days
- **Sells**: open-market sales, with pre-scheduled 10b5-1 plan sales hidden by default
- **Watchlist**: your tickers (saved in this browser)
- **Ticker lookup**: 90-day buy/sell balance, full insider history, and recent SEC filings (8-Ks, 10-Qs, 13Ds, Form 144s) in plain English

## How it works

```
SEC EDGAR ──> Supabase edge function `terminal` ──> Postgres (insider_* tables) ──> index.html (GitHub Pages)
```

Lives in the **Big Kahuna** Supabase project (the free tier is capped at 2 projects). Tables are prefixed `insider_` / `sec_`.

| pg_cron job        | Schedule          | What it does |
|--------------------|-------------------|--------------|
| `terminal-ingest`  | every 3 min       | reads EDGAR's latest-filings feed, parses up to 500 queued Form 4s |
| `terminal-tickers` | daily             | refreshes the ticker → CIK map |
| `terminal-prune`   | weekly            | drops grants/gifts/derivative rows older than 180 days to save space |

Manual triggers (run in the Supabase SQL editor):

```sql
select public.trigger_terminal('mode=backfill&date=2026-12-04');  -- queue a past day
select public.trigger_terminal('mode=process&limit=500');          -- drain the queue now
```

### For the trading bot

The tables are readable with the public key, so the bot can pull signals straight from PostgREST:

```python
import requests
URL = "https://xthugqvchaibpynitfnb.supabase.co/rest/v1"
KEY = "sb_publishable_hLoM-cCCKQMdqcSWo5vOwQ_Q1Wdy4-o"
h = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}
clusters = requests.get(f"{URL}/insider_clusters?order=insiders.desc", headers=h).json()
buys = requests.get(f"{URL}/insider_trades?code=eq.P&derivative=is.false&value=gte.250000"
                    "&or=(is_officer.is.true,is_director.is.true)&order=filed_at.desc&limit=100", headers=h).json()
```

### SEC contact

SEC asks automated clients to identify themselves. Requests currently send a generic name. To add your contact email, run this once in the SQL editor:

```sql
select vault.create_secret('InsiderTape your-email@example.com', 'sec_user_agent');
```

## Paper-trading bot

Edge function `bot`, tables `bot_*`. Paper money only; no broker is connected.

- **Signals** (`bot_signals`): cluster buys (2+ officers/directors within 30 days), big CEO/CFO/President/Chair buys ($250K+), and other officer/director buys ($100K+). Each one is scored at 5/20/60 trading days against the S&P 500 (SPY), buying at the next day's open. See the `bot_scorecard` view.
- **Portfolio** (`bot_account`, `bot_positions`): $10K start, $500 per position, max 20. Buys cluster and CEO/CFO signals worth $250K+ in stocks $1+. Sells after 60 trading days, at -15%, or when 2+ insiders sell. Fills include 0.2% cost ($5+ stocks) or 1% (under $5).
- **Guardrails** (all in `bot_account`): only trades when SPY's price updated in the last 15 min (skips holidays); skips filings whose price is 3x off the market (foreign currency/bad data); skips stocks averaging under $500K/day traded; skips stocks already up 20%+ since the filing.
- **Weekly summary**: a scheduled Claude task runs Fridays at 2:13pm PT and sends a recap.
- **Prices**: Yahoo Finance's public chart endpoint (unofficial).
- **Schedule**: `bot-run` every 10 min, Mon–Fri 9:00am–5pm ET. `bot-nightly` scores after the close.
- **Change rules**: edit the single row in `bot_account` (e.g. `update bot_account set paused = true;`).

## Data cleaning and extra signals (Dec 7)

- **Typo trades**: `insider_trades.suspect` flags filings with obvious data-entry errors: a price 20x away from the same stock's other trades within ±3 days (so stock splits don't trip it), a trade date over 2 years before filing, or a single trade over $2B. Job `terminal-flag-suspect` runs every 6 minutes. The feed, views and bot all ignore suspect rows.
- **Cluster size**: clusters now update their insider count and dollar total as more insiders join within 30 days.
- **Buying streaks** (`kind = 'streak'`): one officer/director buying on 5+ different days within 30 days, $100K+ total, excluding pre-planned 10b5-1 purchases. The portfolio trades streaks worth $250K+ (added Dec 8).
- **Scorecard** (`bot_scorecard`) shows medians and splits each signal type by buy size, number of insiders, and share price.

## Lessons from the first trades (Dec 7)

- **TISI**: the CFO filed 12 days after buying, and the stock had risen 9% by the time the bot bought. The run-up check now measures from the insiders' average price, and filings made more than 10 days after the trades are skipped (`bot_account.max_filing_lag`).
- **BWFG**: one director did most of the "cluster" buying. Clusters where a single insider put in over 80% of the money are skipped (`max_top_share`). In the backfill, those clusters had a median 5-day result of −0.1% vs +0.5% for real groups.
- Scorecard adds a split for on-time vs late filings.

## Dec 8 additions

- **Scorecard splits**: how much the buy grew the insider's stake (`stake_growth`, 10 = first stake), and how far below its 1-year high the stock was at the filing (`drawdown`).
- **Industry cap**: at most 3 positions per industry (SEC industry code, `sec_industry`). Each signal gets a strength score: type (cluster/streak 3, CEO/CFO 2) + size (log of $ vs $250K) + 0.5 for 3+ insiders + up to 0.5 for stake growth. A new signal replaces the weakest position in a full industry only if it beats it by 0.5+ (`bot_account.max_per_industry`, `replace_margin`).
- **Phone alerts**: buys and sells are pushed to ntfy.sh (topic stored in vault as `ntfy_topic`). `?mode=ping` sends a test.

## Prop Tape (`props.html`)

Paper-only scanner for Kalshi live NBA player props. The scanner (`prop_scanner.py`) runs on Kai's Mac and pushes to the `props_*` tables through `props_push(token, payload)`, which checks a token stored in Vault as `props_push_token`. The page only reads.

| Table / view | What's in it |
|---|---|
| `props_status` | one row: scanner heartbeat (last scan, live games, picks today) |
| `props_games` | live games: score, period, clock, Kalshi feed age |
| `props_board` | every live prop with Kalshi price, model chance and edge (rows older than 10 min are dropped) |
| `props_picks` | props the model flagged (edge 8+ points after fees) |
| `props_snapshots` | every prop every 3 min, for calibration (kept 90 days) |
| `props_results` | settled outcomes from Kalshi |
| `props_pick_results` | view: picks + outcome + paper P&L at $15/pick |
| `props_calibration` | view: model vs market vs actual hit rate, Brier scores |

The scanner also keeps an ESPN play-by-play history on the Mac (`pbp_history.py`): each player's minutes and production by quarter, blowout vs close 4th-quarter minutes, and live on-court status from substitutions. Board and pick rows carry `oncourt` (1/0/null) and `qfactor` (season-rate multiplier for the quarters left).

`props_players` (one row per player, refreshed each morning by `prop_scanner.py history` via `props_push_players`) feeds the Players tab: season line, minutes/points by quarter, Q4 minutes in close games vs blowouts, line hit rates, home/away, rest and win/loss splits, and the last 20 games.

## Insider track records (Dec 10, in progress)

- **History load**: `terminal-history` walks back one trading day every 3 minutes (cursor in `insider_history_cursor`, stops at 2024-12-01), queuing that day's Form 4s with `history = true`. History filings keep only open-market buys; filings without buys are deleted after parsing. `terminal-flag-suspect-all` re-runs the typo check nightly over everything.
- **Buy campaigns** (`insider_buy_events`): one row per officer/director buying a stock, with their follow-up buys within 30 days folded in. Rebuilt hourly by `insider_build_events()`.
- **Scoring**: bot `?mode=track` (cron `insider-track`, every 3 min, 60 stocks per run) fills 1/3/6-month returns vs SPY using 2 years of Yahoo daily prices.
- **`insider_track` view**: per insider — buys scored, median 3-month return vs S&P, hit rate (share that beat the S&P), tier: `proven` (3+ buys, 60%+ hits, median > +2%), `poor` (3+ buys, ≤34% hits, median < −2%), else `unproven`.

## Hit list and tighter rules (Dec 11, 2026)

A 2-year backtest (about 13,000 insider buying campaigns since Dec 2024, scored 3 months out against the S&P 500) found that the typical insider buy lagged the market by about 3%. The one group that beat it in both 2025 and 2026: stocks over $20 bought by an insider with 2+ earlier buys on record.

- `insider_track` view: per-insider record. Proven means 2+ scored buys that beat the S&P at least 60% of the time; poor means 34% or less.
- `insider_hitlist_recent` view: buys in the last 45 days by insiders with 2+ scored buys. Powers the **Hit list** tab.
- Bot (v9): only buys stocks at $20+ from insiders with 2+ scored buys. Proven insiders go first, get a 1.5x position and a phone alert. At most 2 new buys a day, and it keeps 30% of the account in cash. Officer/director buys from $25K now count. `?mode=preview` lists what it would consider, with records.
