// Insider Tape paper-trading bot.
//   ?mode=run    scan for new signals, score old ones, trade (trading only during market hours)
//   ?mode=scan&days=N   detect signals from the last N days of filings
//   ?mode=score  fill in 5/20/60-day returns vs S&P 500 for tracked signals
// All modes need the x-cron-secret header.
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

const EXEC = /^(CEO|CFO|COO|President|Chair)$|chief executive|chief financial|chief operating|president|chair/i;
const EXEC_MIN = 250_000;
const INSIDER_MIN = 25_000; // small buys by repeat insiders did best in the 2-year backtest
const CLUSTER_WINDOW = 30;
const STREAK_DAYS = 5;
const STREAK_MIN = 100_000;

// ---------- time helpers (US/Eastern) ----------
const etDate = (d: Date | string | number) =>
  new Date(d).toLocaleDateString("en-CA", { timeZone: "America/New_York" }); // YYYY-MM-DD
const etParts = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { dow: p.weekday as string, mins: Number(p.hour) % 24 * 60 + Number(p.minute) };
};
const marketOpen = () => {
  const { dow, mins } = etParts();
  return !["Sat", "Sun"].includes(dow) && mins >= 9 * 60 + 35 && mins < 16 * 60;
};
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};
const addTradingDays = (iso: string, n: number) => {
  let d = iso, left = n;
  while (left > 0) {
    d = addDays(d, 1);
    const dow = new Date(d + "T12:00:00Z").getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return d;
};

// ---------- prices (Yahoo chart API, daily bars) ----------
type Bars = { dates: string[]; open: number[]; close: number[]; volume: number[]; last: number | null; lastAt: number | null };
const cache = new Map<string, Promise<Bars | null>>();
function yahoo(ticker: string): Promise<Bars | null> {
  const sym = ticker.replace(/\./g, "-"); // BRK.B -> BRK-B
  if (!cache.has(sym)) {
    cache.set(sym, (async () => {
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1y&interval=1d`, {
        headers: { "User-Agent": "Mozilla/5.0 (InsiderTape)" },
      });
      if (!res.ok) { await res.body?.cancel(); return null; }
      const j = await res.json();
      const r = j?.chart?.result?.[0];
      if (!r?.timestamp) return null;
      const q = r.indicators?.quote?.[0] ?? {};
      const bars: Bars = { dates: [], open: [], close: [], volume: [], last: r.meta?.regularMarketPrice ?? null, lastAt: r.meta?.regularMarketTime ?? null };
      r.timestamp.forEach((t: number, i: number) => {
        if (q.open?.[i] == null || q.close?.[i] == null) return;
        bars.dates.push(etDate(t * 1000)); bars.open.push(q.open[i]); bars.close.push(q.close[i]); bars.volume.push(q.volume?.[i] ?? 0);
      });
      if (r.meta?.currency && r.meta.currency !== "USD") return null; // foreign listings would mis-price
      return bars;
    })().catch(() => null));
  }
  return cache.get(sym)!;
}

// longer history for track records (separate cache so the 1-year bars stay small)
const cacheLong = new Map<string, Promise<Bars | null>>();
function yahooLong(ticker: string): Promise<Bars | null> {
  const sym = ticker.replace(/\./g, "-");
  if (!cacheLong.has(sym)) {
    cacheLong.set(sym, (async () => {
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=2y&interval=1d`, {
        headers: { "User-Agent": "Mozilla/5.0 (InsiderTape)" },
      });
      if (!res.ok) { await res.body?.cancel(); return null; }
      const j = await res.json();
      const r = j?.chart?.result?.[0];
      if (!r?.timestamp || (r.meta?.currency && r.meta.currency !== "USD")) return null;
      const q = r.indicators?.quote?.[0] ?? {};
      const bars: Bars = { dates: [], open: [], close: [], volume: [], last: r.meta?.regularMarketPrice ?? null, lastAt: r.meta?.regularMarketTime ?? null };
      r.timestamp.forEach((t: number, i: number) => {
        if (q.open?.[i] == null || q.close?.[i] == null) return;
        bars.dates.push(etDate(t * 1000)); bars.open.push(q.open[i]); bars.close.push(q.close[i]); bars.volume.push(0);
      });
      return bars;
    })().catch(() => null));
  }
  return cacheLong.get(sym)!;
}

async function log(action: string, message: string, ticker: string | null = null) {
  await db.from("bot_log").insert({ action, message, ticker });
}

// share of a group's dollars that came from its single biggest buyer
const topShare = (fs: { owner_cik: number; value: number }[]) => {
  const by = new Map<number, number>();
  for (const x of fs) by.set(x.owner_cik, (by.get(x.owner_cik) ?? 0) + x.value);
  const tot = [...by.values()].reduce((a, v) => a + v, 0);
  return tot > 0 ? Math.max(...by.values()) / tot : 1;
};
const maxDate = (ds: (string | null | undefined)[]) => ds.filter(Boolean).sort().at(-1) ?? null;
// shares bought as a share of what the insider held before (10 = first stake)
const stakeGrowth = (bought: number, after: number) => {
  if (!(bought > 0)) return null;
  const before = after - bought;
  return before <= 0 ? 10 : bought / before;
};

// ---------- scan: turn filings into signals ----------
type Filing = {
  accession: string; ticker: string; filed_at: string; owner_cik: number; owner_name: string;
  owner_title: string; is_officer: boolean; is_director: boolean; value: number; shares: number; trade_date: string;
  dates: Set<string>;
  after: number;   // shares held after this filing's buys (largest account)
};

async function loadBuys(sinceIso: string): Promise<Filing[]> {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("insider_trades")
      .select("accession,ticker,filed_at,owner_cik,owner_name,owner_title,is_officer,is_director,value,shares,shares_after,trade_date,planned")
      .eq("code", "P").eq("derivative", false).eq("planned", false).eq("suspect", false).not("ticker", "is", null)
      .gte("filed_at", sinceIso).order("filed_at").range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const byAcc = new Map<string, Filing>();
  for (const r of rows) {
    const f = byAcc.get(r.accession);
    if (f) { f.value += Number(r.value ?? 0); f.shares += Number(r.value != null ? r.shares ?? 0 : 0); if (r.trade_date > f.trade_date) f.trade_date = r.trade_date; if (r.trade_date) f.dates.add(r.trade_date); f.after = Math.max(f.after, Number(r.shares_after ?? 0)); }
    else byAcc.set(r.accession, { ...r, value: Number(r.value ?? 0), shares: Number(r.value != null ? r.shares ?? 0 : 0), dates: new Set(r.trade_date ? [r.trade_date] : []), after: Number(r.shares_after ?? 0) });
  }
  return [...byAcc.values()].sort((a, b) => a.filed_at.localeCompare(b.filed_at));
}

async function scan(days: number) {
  const since = new Date(Date.now() - days * 864e5);
  const filings = await loadBuys(new Date(since.getTime() - CLUSTER_WINDOW * 864e5).toISOString());
  const sinceIso = since.toISOString();

  const { data: prior } = await db.from("bot_signals").select("ticker,kind,signal_date")
    .gte("signal_date", addDays(etDate(since), -CLUSTER_WINDOW));
  const lastCluster = new Map<string, string>();
  const lastStreak = new Map<string, string>();
  for (const p of prior ?? []) {
    if (p.kind === "cluster" && (lastCluster.get(p.ticker) ?? "") < p.signal_date) lastCluster.set(p.ticker, p.signal_date);
    if (p.kind === "streak" && (lastStreak.get(p.ticker) ?? "") < p.signal_date) lastStreak.set(p.ticker, p.signal_date);
  }
  // clusters that keep growing after they fire: ticker|signal_date -> latest size
  const grown = new Map<string, { ticker: string; signal_date: string; insiders: number; value: number; top_share: number }>();

  const out = new Map<string, any>();
  const add = (s: any) => {
    const k = `${s.ticker}|${s.kind}|${s.signal_date}`;
    const e = out.get(k);
    if (e) { e.value += s.value; e.accessions.push(...s.accessions); e.insiders = Math.max(e.insiders, s.insiders); e.detail = s.detail; }
    else out.set(k, s);
  };
  const history = new Map<string, Filing[]>();

  for (const f of filings) {
    const insider = f.is_officer || f.is_director;
    const list = history.get(f.ticker) ?? [];
    if (insider) { list.push(f); history.set(f.ticker, list); }
    if (f.filed_at < sinceIso || !insider) continue;
    const day = etDate(f.filed_at);
    const who = `${f.owner_name} (${f.owner_title})`;
    const insider_price = f.shares > 0 ? f.value / f.shares : null;

    if (EXEC.test(f.owner_title ?? "") && f.value >= EXEC_MIN) {
      add({ ticker: f.ticker, kind: "exec_buy", signal_date: day, filed_at: f.filed_at, value: f.value, insiders: 1, insider_price,
            last_trade_date: f.trade_date, top_share: 1, stake_growth: stakeGrowth(f.shares, f.after),
            detail: `${who} bought $${Math.round(f.value).toLocaleString("en-US")}`, accessions: [f.accession] });
    } else if (f.value >= INSIDER_MIN) {
      add({ ticker: f.ticker, kind: "insider_buy", signal_date: day, filed_at: f.filed_at, value: f.value, insiders: 1, insider_price,
            last_trade_date: f.trade_date, top_share: 1, stake_growth: stakeGrowth(f.shares, f.after),
            detail: `${who} bought $${Math.round(f.value).toLocaleString("en-US")}`, accessions: [f.accession] });
    }

    // cluster: 2+ different insiders buying within 30 days of each other
    const windowStart = addDays(f.trade_date ?? day, -CLUSTER_WINDOW);
    const recent = list.filter((x) => (x.trade_date ?? "") >= windowStart);
    const people = new Set(recent.map((x) => x.owner_cik));
    const last = lastCluster.get(f.ticker);
    if (people.size >= 2 && last && last >= addDays(day, -CLUSTER_WINDOW)) {
      // cluster already fired; record that more insiders joined
      const members = list.filter((x) => (x.trade_date ?? "") >= addDays(last, -CLUSTER_WINDOW));
      const ppl = new Set(members.map((x) => x.owner_cik));
      grown.set(`${f.ticker}|${last}`, { ticker: f.ticker, signal_date: last, insiders: ppl.size, value: members.reduce((a, x) => a + x.value, 0), top_share: topShare(members) });
    }
    if (people.size >= 2 && (!last || last < addDays(day, -CLUSTER_WINDOW))) {
      lastCluster.set(f.ticker, day);
      const total = recent.reduce((a, x) => a + x.value, 0);
      add({ ticker: f.ticker, kind: "cluster", signal_date: day, filed_at: f.filed_at, value: total, insiders: people.size, insider_price,
            last_trade_date: maxDate(recent.map((x) => x.trade_date)), top_share: topShare(recent),
            detail: `${people.size} insiders bought $${Math.round(total).toLocaleString("en-US")} within ${CLUSTER_WINDOW} days`,
            accessions: recent.map((x) => x.accession) });
    }

    // streak: the same insider buying on 5+ different days within 30 days
    const mine = list.filter((x) => x.owner_cik === f.owner_cik);
    const days = new Set<string>();
    let streakValue = 0;
    for (const x of mine) {
      const inWin = [...x.dates].filter((d) => d >= windowStart);
      inWin.forEach((d) => days.add(d));
      if (inWin.length) streakValue += x.value;
    }
    const lastS = lastStreak.get(f.ticker);
    if (days.size >= STREAK_DAYS && streakValue >= STREAK_MIN && (!lastS || lastS < addDays(day, -CLUSTER_WINDOW))) {
      lastStreak.set(f.ticker, day);
      add({ ticker: f.ticker, kind: "streak", signal_date: day, filed_at: f.filed_at, value: streakValue, insiders: 1, insider_price,
            last_trade_date: maxDate([...days]), top_share: 1,
            stake_growth: stakeGrowth(mine.filter((x) => [...x.dates].some((d) => d >= windowStart)).reduce((a, x) => a + x.shares, 0), f.after),
            detail: `${who} bought on ${days.size} different days, $${Math.round(streakValue).toLocaleString("en-US")} total`,
            accessions: mine.map((x) => x.accession) });
    }
  }
  const rows = [...out.values()];
  let added = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const { data, error } = await db.from("bot_signals")
      .upsert(rows.slice(i, i + 200), { onConflict: "ticker,kind,signal_date", ignoreDuplicates: true }).select("id,ticker,kind,detail");
    if (error) throw error;
    added += data?.length ?? 0;
  }
  let grew = 0;
  for (const g of grown.values()) {
    const { data } = await db.from("bot_signals")
      .update({ insiders: g.insiders, value: g.value, top_share: g.top_share, detail: `${g.insiders} insiders bought $${Math.round(g.value).toLocaleString("en-US")} within ${CLUSTER_WINDOW} days` })
      .eq("ticker", g.ticker).eq("kind", "cluster").eq("signal_date", g.signal_date).lt("insiders", g.insiders).select("id");
    grew += data?.length ?? 0;
  }
  return { filingsChecked: filings.length, signals: rows.length, added, clustersGrew: grew };
}

// ---------- score: returns after 5/20/60 trading days vs SPY ----------
function retAt(b: Bars, entryIdx: number, n: number) {
  const i = entryIdx + n - 1;
  return i < b.close.length ? b.close[i] / b.open[entryIdx] - 1 : null;
}

async function score(limit: number) {
  const { data: sigs, error } = await db.from("bot_signals").select("*")
    .in("status", ["pending", "tracking"]).order("last_checked", { ascending: true, nullsFirst: true }).limit(limit);
  if (error) throw error;
  const spy = await yahoo("SPY");
  if (!spy) throw new Error("no SPY prices");
  let scored = 0, noPrice = 0;
  const queue = [...(sigs ?? [])];
  const worker = async () => {
    while (queue.length) {
      const s = queue.shift()!;
      const b = await yahoo(s.ticker);
      const now = new Date().toISOString();
      if (!b || !b.dates.length) {
        // give new listings a few days before giving up
        const age = (Date.now() - new Date(s.filed_at).getTime()) / 864e5;
        await db.from("bot_signals").update({ last_checked: now, status: age > 7 ? "no_price" : s.status }).eq("id", s.id);
        noPrice++; continue;
      }
      const idx = b.dates.findIndex((d) => d > s.signal_date);
      const update: Record<string, unknown> = { last_checked: now, last_price: b.last ?? b.close.at(-1) };
      if (idx >= 0) {
        const sIdx = spy.dates.indexOf(b.dates[idx]);
        update.entry_date = b.dates[idx];
        if (idx > 0) {
          // how far below its 1-year high the stock was when the insiders' filing came out
          const hi = Math.max(...b.close.slice(Math.max(0, idx - 252), idx));
          update.drawdown = hi > 0 ? b.close[idx - 1] / hi - 1 : null;
        }
        update.entry_price = b.open[idx];
        update.spy_entry = sIdx >= 0 ? spy.open[sIdx] : null;
        for (const n of [5, 20, 60]) {
          update[`ret_${n}d`] = retAt(b, idx, n);
          update[`spy_${n}d`] = sIdx >= 0 ? retAt(spy, sIdx, n) : null;
        }
        update.status = update.ret_60d != null ? "done" : "tracking";
        scored++;
      }
      await db.from("bot_signals").update(update).eq("id", s.id);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { checked: sigs?.length ?? 0, scored, noPrice };
}

// ---------- track records: how each insider's past buys did after 1, 3 and 6 months ----------
async function track(maxTickers: number) {
  const stale = new Date(Date.now() - 20 * 3600e3).toISOString();
  const { data: peek, error } = await db.from("insider_buy_events").select("ticker")
    .in("status", ["pending", "tracking"]).or(`last_checked.is.null,last_checked.lt.${stale}`)
    .order("last_checked", { ascending: true, nullsFirst: true }).limit(1500);
  if (error) throw error;
  const tickers = [...new Set((peek ?? []).map((r: any) => r.ticker))].slice(0, maxTickers);
  if (!tickers.length) return { tickers: 0, events: 0 };
  const spy = await yahooLong("SPY");
  if (!spy) throw new Error("no SPY prices");
  let events = 0, scored = 0, noPrice = 0;
  const queue = [...tickers];
  const worker = async () => {
    while (queue.length) {
      const t = queue.shift()!;
      const { data: evs } = await db.from("insider_buy_events").select("id,signal_date,filed_at,status")
        .eq("ticker", t).in("status", ["pending", "tracking"]);
      const b = await yahooLong(t);
      const now = new Date().toISOString();
      for (const e of evs ?? []) {
        events++;
        if (!b || !b.dates.length) {
          const age = (Date.now() - new Date(e.filed_at).getTime()) / 864e5;
          await db.from("insider_buy_events").update({ last_checked: now, status: age > 7 ? "no_price" : e.status }).eq("id", e.id);
          noPrice++; continue;
        }
        const idx = b.dates.findIndex((d) => d > e.signal_date);
        const up: Record<string, unknown> = { last_checked: now };
        if (idx > 0) {
          const sIdx = spy.dates.indexOf(b.dates[idx]);
          up.entry_date = b.dates[idx];
          up.entry_price = b.open[idx];
          for (const n of [21, 63, 126]) {
            up[`ret_${n}d`] = retAt(b, idx, n);
            up[`spy_${n}d`] = sIdx >= 0 ? retAt(spy, sIdx, n) : null;
          }
          up.status = up.ret_126d != null ? "done" : "tracking";
          scored++;
        } else {
          // idx 0: price history doesn't reach back to the buy; idx -1: no trading day after it yet (or delisted)
          const age = (Date.now() - new Date(e.filed_at).getTime()) / 864e5;
          if (idx === 0 || age > 7) up.status = "no_price";
        }
        await db.from("insider_buy_events").update(up).eq("id", e.id);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { tickers: tickers.length, events, scored, noPrice };
}

// Log a skip once per signal per reason (the bot re-checks skipped signals every run)
async function skip(s: any, key: string, message: string) {
  if (s.skip_reason === key) return;
  s.skip_reason = key;
  await db.from("bot_signals").update({ skip_reason: key }).eq("id", s.id);
  await log("skip", message, s.ticker);
}

// ---------- industries (SEC industry codes) ----------
const MAJOR: Record<string, string> = {
  "01": "Agriculture", "10": "Mining", "12": "Coal", "13": "Oil & gas", "15": "Construction", "16": "Construction", "17": "Construction",
  "20": "Food & beverage", "22": "Textiles", "23": "Apparel", "24": "Lumber", "25": "Furniture", "26": "Paper", "27": "Publishing",
  "28": "Pharma & chemicals", "29": "Petroleum refining", "30": "Rubber & plastics", "31": "Leather", "32": "Building materials",
  "33": "Metals", "34": "Metal products", "35": "Machinery & computers", "36": "Electronics & chips", "37": "Autos & aerospace",
  "38": "Medical & lab instruments", "39": "Manufacturing", "40": "Railroads", "42": "Trucking", "44": "Shipping", "45": "Airlines",
  "46": "Pipelines", "47": "Transportation services", "48": "Telecom & media", "49": "Utilities", "50": "Wholesale", "51": "Wholesale",
  "52": "Retail", "53": "Retail", "54": "Retail", "55": "Auto dealers", "56": "Retail", "57": "Retail", "58": "Restaurants", "59": "Retail",
  "60": "Banks", "61": "Lenders", "62": "Brokers & exchanges", "63": "Insurance", "64": "Insurance", "65": "Real estate",
  "67": "Holding & investment cos", "70": "Hotels", "72": "Personal services", "73": "Software & services", "75": "Auto services",
  "78": "Entertainment", "79": "Entertainment", "80": "Health services", "82": "Education", "87": "Engineering & research",
};
let SEC_UA = "MiniTerminal/0.1 personal-research";
async function industryOf(ticker: string): Promise<string | null> {
  const { data: hit } = await db.from("sec_industry").select("industry").eq("ticker", ticker).maybeSingle();
  if (hit?.industry) return hit.industry;
  const { data: t } = await db.from("sec_tickers").select("cik").eq("ticker", ticker).maybeSingle();
  if (!t?.cik) return null;
  const res = await fetch(`https://data.sec.gov/submissions/CIK${String(t.cik).padStart(10, "0")}.json`, { headers: { "User-Agent": SEC_UA } });
  if (!res.ok) { await res.body?.cancel(); return null; }
  const j = await res.json();
  const sic = Number(j.sic) || null;
  const industry = sic ? (MAJOR[String(sic).padStart(4, "0").slice(0, 2)] ?? (j.sicDescription || `SIC ${sic}`)) : null;
  await db.from("sec_industry").upsert({ ticker, sic, sic_desc: j.sicDescription ?? null, industry, updated_at: new Date().toISOString() });
  return industry;
}

// How strong a signal is, for choosing between positions in a crowded industry.
// Type (clusters and streaks > CEO/CFO buys) + size of the buy + extra insiders + how much it grew their stake.
function strength(s: any): number {
  const base: Record<string, number> = { cluster: 3, streak: 3, exec_buy: 2, insider_buy: 1 };
  const size = Math.max(-1, Math.min(2, Math.log10(Math.max(Number(s.value) || 1, 1) / 250_000)));
  const people = s.kind === "cluster" && s.insiders >= 3 ? 0.5 : 0;
  const g = Number(s.stake_growth);
  const stake = g >= 1 ? 0.5 : g >= 0.1 ? 0.25 : 0;
  const rec = s.record === "proven" ? 1 : s.record === "poor" ? -0.5 : 0;
  return Math.round(((base[s.kind] ?? 1) + size + people + stake + rec) * 100) / 100;
}

// ---------- phone alerts (ntfy.sh) ----------
async function notify(title: string, message: string, tags = "chart_with_upwards_trend") {
  try {
    const topic = await secret("ntfy_topic");
    if (!topic) return;
    await fetch(`https://ntfy.sh/${topic}`, {
      method: "POST", body: message,
      headers: { Title: title, Tags: tags, Click: "https://paddenkai.github.io/insider-tape/#/bot" },
    });
  } catch { /* alerts are best-effort */ }
}
async function secret(name: string): Promise<string | null> {
  const { data } = await db.rpc("get_service_secret", { p_name: name });
  return (data as string) ?? null;
}

// ---------- trade ----------
const usdShort = (v: number) => v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`;
const slip = (price: number) => (price >= 5 ? 0.002 : 0.01); // spread/impact estimate, each way

// ---------- track records: how each insider's past buys did vs the S&P over 3 months ----------
type Rec = { tier: "proven" | "poor" | "mixed" | "new"; n: number; wins: number; name: string };
async function records(signals: any[]): Promise<Map<number, Rec>> {
  const out = new Map<number, Rec>();
  const accs = [...new Set(signals.flatMap((s) => s.accessions ?? []))];
  const ownersByAcc = new Map<string, Set<number>>();
  for (let i = 0; i < accs.length; i += 200) {
    const { data } = await db.from("insider_trades").select("accession,owner_cik").in("accession", accs.slice(i, i + 200)).eq("code", "P");
    for (const r of data ?? []) { const m = ownersByAcc.get(r.accession) ?? new Set(); m.add(Number(r.owner_cik)); ownersByAcc.set(r.accession, m); }
  }
  const ciks = [...new Set([...ownersByAcc.values()].flatMap((m) => [...m]))];
  const stats = new Map<number, { n: number; wins: number; name: string }>();
  for (let i = 0; i < ciks.length; i += 200) {
    const { data } = await db.from("insider_buy_events").select("owner_cik,owner_name,ret_63d,spy_63d")
      .in("owner_cik", ciks.slice(i, i + 200)).not("ret_63d", "is", null).not("spy_63d", "is", null);
    for (const r of data ?? []) {
      const k = Number(r.owner_cik); const st = stats.get(k) ?? { n: 0, wins: 0, name: r.owner_name };
      st.n++; if (Number(r.ret_63d) - Number(r.spy_63d) > 0) st.wins++; stats.set(k, st);
    }
  }
  const order = { proven: 3, mixed: 2, poor: 1, new: 0 };
  for (const s of signals) {
    let best: Rec = { tier: "new", n: 0, wins: 0, name: "" };
    for (const a of s.accessions ?? []) for (const c of ownersByAcc.get(a) ?? []) {
      const st = stats.get(c); if (!st) continue;
      const hit = st.wins / st.n;
      const tier: Rec["tier"] = st.n < 2 ? "new" : hit >= 0.6 ? "proven" : hit <= 0.34 ? "poor" : "mixed";
      const r = { tier, ...st };
      if (order[r.tier] > order[best.tier] || (r.tier === best.tier && r.n > best.n)) best = r;
    }
    out.set(s.id, best);
  }
  return out;
}

// What the bot would look at next, with each insider's record (no trades)
async function preview() {
  const { data: acct } = await db.from("bot_account").select("*").single();
  const fresh = new Date(Date.now() - 4 * 864e5).toISOString();
  const { data: cands } = await db.from("bot_signals").select("*")
    .in("kind", acct.kinds).gte("filed_at", fresh).gte("value", acct.min_value);
  const recs = await records(cands ?? []);
  return (cands ?? []).map((s: any) => ({ ticker: s.ticker, kind: s.kind, value: Math.round(s.value), ...recs.get(s.id) }))
    .filter((x: any) => x.n >= Number(acct.min_record ?? 2))
    .sort((a: any, b: any) => (b.wins / b.n) - (a.wins / a.n));
}

async function trade() {
  const { data: acct } = await db.from("bot_account").select("*").single();
  if (!acct) throw new Error("no account");
  const today = etDate(new Date());
  // Guardrail 1: only trade when prices are actually moving (skips market holidays and halted feeds)
  const spyNow = await yahoo("SPY");
  const live = !!spyNow?.lastAt && Date.now() / 1000 - spyNow.lastAt < 15 * 60;
  const open = marketOpen() && live;
  if (marketOpen() && !live && etParts().mins < 9 * 60 + 45) await log("skip", "Market looks closed today (prices aren't updating), so no trades.");
  let cash = Number(acct.cash);
  const actions: string[] = [];
  const closePos = async (p: any, price: number, why: string) => {
    const fill = price * (1 - slip(price));
    const proceeds = fill * Number(p.shares);
    cash += proceeds;
    await db.from("bot_positions").update({
      closed_at: new Date().toISOString(), exit_price: fill, proceeds, pnl: proceeds - Number(p.cost), exit_reason: why,
    }).eq("id", p.id);
    const pct = (fill / Number(p.entry_price) * 100 - 100).toFixed(1);
    const msg = `Sold ${p.ticker} at $${fill.toFixed(2)} (${Number(pct) >= 0 ? "+" : ""}${pct}%). ${why}.`;
    await log("sell", msg, p.ticker);
    await notify(`Bot sold ${p.ticker} (${Number(pct) >= 0 ? "+" : ""}${pct}%)`, why, Number(pct) >= 0 ? "white_check_mark" : "small_red_triangle_down");
    actions.push(`sell ${p.ticker}`);
  };

  // mark + exits
  const { data: positions } = await db.from("bot_positions").select("*").is("closed_at", null);
  for (const p of positions ?? []) {
    const b = await yahoo(p.ticker);
    const price = b?.last ?? null;
    if (price == null) continue;
    const patch: Record<string, unknown> = { last_price: price, last_checked: new Date().toISOString() };
    if (!p.industry) patch.industry = await industryOf(p.ticker);
    if (p.strength == null && p.signal_id) {
      const { data: sig } = await db.from("bot_signals").select("*").eq("id", p.signal_id).maybeSingle();
      if (sig) patch.strength = strength(sig);
    }
    await db.from("bot_positions").update(patch).eq("id", p.id);
    Object.assign(p, patch);
    if (!open || acct.paused) continue;

    let why: string | null = null;
    if (price <= Number(p.stop_price)) why = `Stop loss hit at ${(price / Number(p.entry_price) * 100 - 100).toFixed(1)}%`;
    else if (today >= p.exit_after) why = `Held ${acct.hold_days} trading days`;
    else {
      const { data: sells } = await db.from("insider_trades").select("owner_cik")
        .eq("ticker", p.ticker).eq("code", "S").eq("derivative", false).eq("planned", false).gt("filed_at", p.opened_at);
      const sellers = new Set((sells ?? []).map((s: any) => s.owner_cik));
      if (sellers.size >= 2) why = `${sellers.size} insiders started selling`;
    }
    if (why) await closePos(p, price, why);
  }

  // entries
  if (open && !acct.paused) {
    const { data: openNow } = await db.from("bot_positions").select("*").is("closed_at", null);
    const openList: any[] = [...(openNow ?? [])];
    const held = new Set(openList.map((p: any) => p.ticker));
    const { data: everTraded } = await db.from("bot_positions").select("signal_id");
    const used = new Set((everTraded ?? []).map((p: any) => p.signal_id));
    const fresh = new Date(Date.now() - 4 * 864e5).toISOString();
    const { data: cands0 } = await db.from("bot_signals").select("*")
      .in("kind", acct.kinds).gte("filed_at", fresh).gte("filed_at", acct.started_at).gte("value", acct.min_value)
      .order("insiders", { ascending: false }).order("value", { ascending: false });
    const cands = (cands0 ?? []).filter((s: any) => !used.has(s.id) && !held.has(s.ticker));
    // Track record decides the order: insiders whose past buys beat the S&P go first, then by signal strength
    const recs = await records(cands);
    const tierRank: Record<string, number> = { proven: 0, mixed: 1, poor: 2, new: 3 };
    for (const s of cands) {
      const r = recs.get(s.id)!;
      if (s.record !== r.tier) await db.from("bot_signals").update({ record: r.tier }).eq("id", s.id);
      s.record = r.tier;
    }
    cands.sort((a: any, b: any) => tierRank[a.record] - tierRank[b.record] || strength(b) - strength(a));
    // Pacing: a few new buys per day, and keep a cash cushion
    const { data: todays } = await db.from("bot_positions").select("opened_at").gte("opened_at", new Date(Date.now() - 864e5).toISOString());
    let boughtToday = (todays ?? []).filter((p: any) => etDate(p.opened_at) === today).length;
    const equityNow = cash + openList.reduce((a: number, p: any) => a + Number(p.shares ?? 0) * Number(p.last_price ?? 0), 0);
    const reserve = equityNow * Number(acct.cash_reserve ?? 0);
    for (const s of cands) {
      if (held.has(s.ticker)) continue;
      const r = recs.get(s.id)!;
      const recText = r.n ? `${r.name}'s past buys beat the S&P ${r.wins} of ${r.n} times` : "no scored past buys";
      if (r.n < Number(acct.min_record ?? 2)) { await skip(s, "norecord", `Skipped ${s.ticker}: insider has no track record yet (${recText}; need ${acct.min_record}).`); continue; }
      if (boughtToday >= Number(acct.max_new_per_day ?? 99)) { await skip(s, "daily", `Skipped ${s.ticker}: already made ${boughtToday} new buys today.`); continue; }
      used.add(s.id);
      if (held.size >= acct.max_positions) { await skip(s, "full", `Skipped ${s.ticker}: already holding ${acct.max_positions} positions.`); continue; }
      const size = Number(acct.position_size) * (r.tier === "proven" ? Number(acct.proven_size_mult ?? 1) : 1);
      if (cash - size < reserve) { await skip(s, "cash", `Skipped ${s.ticker}: buying would dip into the ${Math.round(Number(acct.cash_reserve) * 100)}% cash cushion.`); continue; }
      const b = await yahoo(s.ticker);
      const price = b?.last;
      if (!price) { await skip(s, "noprice", `Skipped ${s.ticker}: no US price available.`); continue; }
      if (price < Number(acct.min_price)) { await skip(s, "minprice", `Skipped ${s.ticker}: trades at $${price.toFixed(2)}, under the $${acct.min_price} minimum.`); continue; }
      // Guardrail 2: filing price wildly off the market price (foreign currency, bad data) means the $ value is fake
      const ip = Number(s.insider_price);
      if (ip > 0 && (ip > price * 3 || ip < price / 3)) {
        await skip(s, "mismatch", `Skipped ${s.ticker}: the filing says $${ip.toFixed(2)}/share but it trades at $${price.toFixed(2)}, so the dollar size can't be trusted.`); continue;
      }
      // Guardrail 3: thinly traded stocks would give unrealistic paper fills
      const n = Math.min(20, b!.close.length);
      const dollarVol = n ? b!.close.slice(-n).reduce((a, c, i) => a + c * b!.volume[b!.volume.length - n + i], 0) / n : 0;
      if (dollarVol < Number(acct.min_dollar_volume)) {
        await skip(s, "volume", `Skipped ${s.ticker}: only trades about ${usdShort(dollarVol)}/day, under the ${usdShort(Number(acct.min_dollar_volume))} minimum.`); continue;
      }
      // Guardrail 4: don't chase. Measure from what the insiders actually paid (falls back to the filing-day close).
      const refIdx = b!.dates.findLastIndex((d) => d <= s.signal_date);
      const ref = ip > 0 ? ip : refIdx >= 0 ? b!.close[refIdx] : null;
      if (ref && price / ref - 1 > Number(acct.max_runup)) {
        await skip(s, "runup", `Skipped ${s.ticker}: already up ${((price / ref - 1) * 100).toFixed(0)}% from ${ip > 0 ? "what the insiders paid" : "the filing"}.`); continue;
      }
      // Guardrail 5: late filings — the trades are old news and the price may have moved
      if (s.last_trade_date) {
        const lag = Math.round((new Date(s.signal_date + "T12:00:00Z").getTime() - new Date(s.last_trade_date + "T12:00:00Z").getTime()) / 864e5);
        if (lag > Number(acct.max_filing_lag)) {
          await skip(s, "stale", `Skipped ${s.ticker}: filed ${lag} days after the trades, too late to act on.`); continue;
        }
      }
      // Guardrail 6: a "cluster" that's mostly one person isn't really a group
      if (s.kind === "cluster" && Number(s.top_share) > Number(acct.max_top_share)) {
        await skip(s, "concentrated", `Skipped ${s.ticker}: one insider put in ${Math.round(Number(s.top_share) * 100)}% of the group's money.`); continue;
      }
      // Industry cap: keep only the strongest few positions per industry, swapping out the weakest for a clearly better one
      const industry = await industryOf(s.ticker);
      const power = strength(s);
      if (industry) {
        const same = openList.filter((p) => p.industry === industry);
        if (same.length >= Number(acct.max_per_industry)) {
          const weakest = same.reduce((a, p) => (Number(p.strength ?? 0) < Number(a.strength ?? 0) ? p : a));
          if (power < Number(weakest.strength ?? 0) + Number(acct.replace_margin)) {
            await skip(s, "industry", `Skipped ${s.ticker}: already holding ${same.length} ${industry} stocks with signals at least as strong.`); continue;
          }
          const wb = await yahoo(weakest.ticker);
          if (!wb?.last) { await skip(s, "industry", `Skipped ${s.ticker}: ${industry} is full and ${weakest.ticker} couldn't be priced to swap out.`); continue; }
          await closePos(weakest, wb.last, `Replaced by ${s.ticker}, a stronger ${industry} signal (${power} vs ${weakest.strength})`);
          openList.splice(openList.indexOf(weakest), 1);
          held.delete(weakest.ticker);
        }
      }
      const fill = price * (1 + slip(price));
      const shares = size / fill;
      const cost = shares * fill;
      cash -= cost;
      held.add(s.ticker);
      const { error } = await db.from("bot_positions").insert({
        signal_id: s.id, ticker: s.ticker, entry_price: fill, shares, cost,
        stop_price: fill * (1 - Number(acct.stop_pct)), exit_after: addTradingDays(today, acct.hold_days),
        reason: `${s.detail}. ${recText}`, last_price: price, last_checked: new Date().toISOString(), industry, strength: power, record: r.tier,
      });
      if (error) throw error;
      boughtToday++;
      openList.push({ ticker: s.ticker, industry, strength: power, shares, last_price: price });
      await log("buy", `Bought $${cost.toFixed(0)} of ${s.ticker} at $${fill.toFixed(2)}. ${s.detail}. ${recText}.`, s.ticker);
      await notify(`${r.tier === "proven" ? "Proven insider: bot" : "Bot"} bought ${s.ticker}`, `${s.detail}. ${recText}. $${cost.toFixed(0)} at $${fill.toFixed(2)}${industry ? ` (${industry})` : ""}.`, r.tier === "proven" ? "star" : "chart_with_upwards_trend");
      actions.push(`buy ${s.ticker}`);
    }
  }

  await db.from("bot_account").update({ cash }).eq("id", 1);

  // equity snapshot
  const { data: stillOpen } = await db.from("bot_positions").select("shares,last_price").is("closed_at", null);
  const holdings = (stillOpen ?? []).reduce((a: number, p: any) => a + Number(p.shares) * Number(p.last_price ?? 0), 0);
  const spy = await yahoo("SPY");
  const { dow } = etParts();
  if (!["Sat", "Sun"].includes(dow)) {
    await db.from("bot_equity").upsert({ day: today, equity: cash + holdings, cash, spy: spy?.last ?? null }, { onConflict: "day" });
  }
  return { marketOpen: open, cash: Math.round(cash), holdings: Math.round(holdings), actions };
}

Deno.serve(async (req) => {
  const params = new URL(req.url).searchParams;
  const mode = params.get("mode") ?? "run";
  try {
    const cron = await secret("cron_secret");
    if (!cron || req.headers.get("x-cron-secret") !== cron) return json({ error: "Unauthorized" }, 401);
    SEC_UA = (await secret("sec_user_agent")) ?? SEC_UA;
    const out: Record<string, unknown> = { mode };
    if (mode === "ping") { await notify("Insider Tape alerts are on", "You'll get a note like this whenever the paper bot buys or sells."); return json(out); }
    if (mode === "preview") { out.preview = await preview(); return json(out); }
    if (mode === "track") { out.track = await track(Number(params.get("tickers") ?? 40)); return json(out); }
    if (mode === "scan" || mode === "run") out.scan = await scan(Number(params.get("days") ?? 3));
    if (mode === "score" || mode === "run") out.score = await score(Number(params.get("limit") ?? 120));
    if (mode === "run") out.trade = await trade();
    return json(out);
  } catch (e) {
    await log("error", String((e as Error).message ?? e)).catch(() => {});
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
