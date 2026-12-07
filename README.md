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
