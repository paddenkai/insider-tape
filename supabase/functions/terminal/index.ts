// Mini Terminal: pulls SEC EDGAR insider filings (Form 4) into Postgres,
// and proxies per-company filing lists for the ticker lookup page.
//
// Cron modes (x-cron-secret header required):
//   ?mode=ingest            discover new Form 4s from the live feed, then process a batch
//   ?mode=discover&pages=N  only discover
//   ?mode=process&limit=N   only process queued filings
//   ?mode=backfill&date=YYYY-MM-DD   queue every Form 4 from that day's EDGAR index
//   ?mode=tickers           refresh the ticker -> CIK map
// Public mode:
//   ?mode=company&ticker=XYZ   recent SEC filings for one company (no secret needed)
import { createClient } from "npm:@supabase/supabase-js@2";
import { extractXml, parseForm4, roleLabel } from "./form4.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const db = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", ...extra } });

async function secret(name: string): Promise<string | null> {
  const { data, error } = await db.rpc("get_service_secret", { p_name: name });
  if (error) throw error;
  return (data as string) ?? null;
}

// SEC asks every client to identify itself with a name and contact email.
let UA = "MiniTerminal/0.1 personal-research";
async function loadUA() {
  const s = await secret("sec_user_agent").catch(() => null);
  if (s) UA = s;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastStart = 0;
async function sec(url: string, tries = 3): Promise<Response> {
  for (let i = 0; i < tries; i++) {
    // keep well under SEC's 10 requests/second limit
    const wait = lastStart + 130 - Date.now();
    lastStart = Math.max(Date.now(), lastStart + 130);
    if (wait > 0) await sleep(wait);
    const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Encoding": "gzip, deflate" } });
    if (res.status === 429 || res.status >= 500) {
      await res.body?.cancel();
      await sleep(1000 * (i + 1));
      continue;
    }
    return res;
  }
  throw new Error(`SEC ${url} kept failing`);
}

// ---------- discover (live "latest filings" feed) ----------
async function discover(pages = 2) {
  let found = 0, added = 0;
  for (let p = 0; p < pages; p++) {
    const url = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=4&company=&dateb=&owner=include&start=${p * 100}&count=100&output=atom`;
    const res = await sec(url);
    if (!res.ok) throw new Error(`feed HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const xml = await res.text();
    const rows = new Map<string, Record<string, unknown>>();
    for (const entry of xml.split("<entry>").slice(1)) {
      const form = entry.match(/term="([^"]+)"/)?.[1];
      if (form !== "4" && form !== "4/A") continue;
      const acc = entry.match(/accession-number=(\d{10}-\d{2}-\d{6})/)?.[1];
      const cik = entry.match(/edgar\/data\/(\d+)\//)?.[1];
      const updated = entry.match(/<updated>([^<]+)<\/updated>/)?.[1];
      if (!acc || !cik) continue;
      rows.set(acc, { accession: acc, path: `edgar/data/${cik}/${acc}.txt`, form_type: form, filed_at: updated ?? null });
    }
    found += rows.size;
    if (!rows.size) break;
    const { data, error } = await db.from("insider_filings")
      .upsert([...rows.values()], { onConflict: "accession", ignoreDuplicates: true })
      .select("accession");
    if (error) throw error;
    added += data?.length ?? 0;
    if ((data?.length ?? 0) === 0) break; // nothing new on this page, older pages are known too
  }
  return { found, added };
}

// ---------- backfill (daily index) ----------
async function backfill(day: string, history = false) {
  const d = day.replaceAll("-", "");
  const q = Math.floor((Number(d.slice(4, 6)) - 1) / 3) + 1;
  const url = `https://www.sec.gov/Archives/edgar/daily-index/${d.slice(0, 4)}/QTR${q}/form.${d}.idx`;
  const res = await sec(url);
  if (res.status === 404 || res.status === 403) return { day, added: 0, note: `no index (HTTP ${res.status})` };
  if (!res.ok) throw new Error(`index HTTP ${res.status}`);
  const text = await res.text();
  const rows = new Map<string, Record<string, unknown>>();
  for (const line of text.split("\n")) {
    const m = line.match(/^(4|4\/A)\s+.*?\s(\d{8})\s+(edgar\/data\/\d+\/(\d{10}-\d{2}-\d{6})\.txt)\s*$/);
    if (!m) continue;
    const [, form, filed, path, acc] = m;
    if (!rows.has(acc)) {
      rows.set(acc, {
        accession: acc, path, form_type: form, history,
        filed_at: `${filed.slice(0, 4)}-${filed.slice(4, 6)}-${filed.slice(6, 8)}T21:00:00Z`,
      });
    }
  }
  const all = [...rows.values()];
  let added = 0;
  for (let i = 0; i < all.length; i += 500) {
    const { data, error } = await db.from("insider_filings")
      .upsert(all.slice(i, i + 500), { onConflict: "accession", ignoreDuplicates: true })
      .select("accession");
    if (error) throw error;
    added += data?.length ?? 0;
  }
  return { day, found: all.length, added };
}

// ---------- process queued filings ----------
function easternToUtc(stamp: string): string | null {
  // "20261204173012" in America/New_York -> ISO UTC
  const m = stamp.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const guess = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}-05:00`);
  const off = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" })
    .formatToParts(guess).find((p) => p.type === "timeZoneName")?.value; // "GMT-5" or "GMT-4"
  const hours = off?.match(/GMT([+-]\d+)/)?.[1] ?? "-5";
  return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${hours.startsWith("-") ? "-" : "+"}${hours.replace(/[+-]/, "").padStart(2, "0")}:00`).toISOString();
}

async function processOne(f: { accession: string; path: string; form_type: string | null; filed_at: string | null; history?: boolean }) {
  const res = await sec(`https://www.sec.gov/Archives/${f.path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const txt = await res.text();
  const accepted = txt.match(/<ACCEPTANCE-DATETIME>(\d{14})/)?.[1];
  const filedAt = (accepted && easternToUtc(accepted)) ?? f.filed_at;
  const xml = extractXml(txt);
  if (!xml) throw new Error("no XML in submission");
  const p = parseForm4(xml);
  const lead = p.owners[0];
  const others = p.owners.length > 1 ? ` +${p.owners.length - 1}` : "";

  const all = p.trades.map((t) => ({
    accession: f.accession,
    seq: t.seq,
    form_type: p.formType,
    filed_at: filedAt,
    trade_date: t.trade_date,
    ticker: p.ticker,
    issuer_cik: p.issuerCik,
    issuer_name: p.issuerName,
    owner_cik: lead?.cik ?? null,
    owner_name: lead ? lead.name + others : null,
    owner_title: lead ? roleLabel(lead) : null,
    is_director: p.owners.some((o) => o.isDirector),
    is_officer: p.owners.some((o) => o.isOfficer),
    is_ten_pct: p.owners.some((o) => o.isTenPct),
    security: t.security,
    derivative: t.derivative,
    code: t.code,
    acq_disp: t.acq_disp,
    shares: t.shares,
    price: t.price,
    shares_after: t.shares_after,
    ownership: t.ownership,
    planned: p.planned,
  }));
  // History backfill keeps only open-market buys, so two years fit in the free database
  const trades = f.history ? all.filter((t) => t.code === "P" && !t.derivative) : all;
  if (f.history && !trades.length) {
    const { error } = await db.from("insider_filings").delete().eq("accession", f.accession);
    if (error) throw error;
    return 0;
  }
  if (trades.length) {
    const { error } = await db.from("insider_trades").upsert(trades, { onConflict: "accession,seq", ignoreDuplicates: true });
    if (error) throw error;
  }
  const { error } = await db.from("insider_filings").update({
    status: "done", error: null, processed_at: new Date().toISOString(), filed_at: filedAt,
    form_type: p.formType, issuer_cik: p.issuerCik, issuer_name: p.issuerName, ticker: p.ticker,
    owners: p.owners, planned: p.planned,
  }).eq("accession", f.accession);
  if (error) throw error;
  return trades.length;
}

async function processQueue(limit: number, budgetMs: number) {
  const started = Date.now();
  const { data: batch, error } = await db.rpc("insider_claim", { p_limit: limit });
  if (error) throw error;
  let done = 0, failed = 0, trades = 0, released = 0;
  const queue = [...(batch ?? [])];
  const worker = async () => {
    while (queue.length) {
      const f = queue.shift()!;
      if (Date.now() - started > budgetMs) {
        await db.from("insider_filings").update({ status: "queued", attempts: Math.max(0, f.attempts - 1) }).eq("accession", f.accession);
        released++;
        continue;
      }
      try {
        const n = await processOne(f);
        trades += n;
        done++;
      } catch (e) {
        failed++;
        await db.from("insider_filings").update({
          status: f.attempts >= 3 ? "error" : "queued",
          error: String((e as Error).message ?? e).slice(0, 300),
        }).eq("accession", f.accession);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const { count } = await db.from("insider_filings").select("accession", { count: "exact", head: true }).eq("status", "queued");
  return { claimed: batch?.length ?? 0, done, failed, released, trades, stillQueued: count };
}

// ---------- tickers ----------
async function refreshTickers() {
  const res = await sec("https://www.sec.gov/files/company_tickers.json");
  if (!res.ok) throw new Error(`tickers HTTP ${res.status}`);
  const data = await res.json() as Record<string, { cik_str: number; ticker: string; title: string }>;
  const byTicker = new Map<string, Record<string, unknown>>();
  for (const r of Object.values(data)) {
    const t = r.ticker.toUpperCase();
    if (!byTicker.has(t)) byTicker.set(t, { ticker: t, cik: r.cik_str, name: r.title, updated_at: new Date().toISOString() });
  }
  const rows = [...byTicker.values()];
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await db.from("sec_tickers").upsert(rows.slice(i, i + 1000), { onConflict: "ticker" });
    if (error) throw error;
  }
  return { tickers: rows.length };
}

// ---------- company filings (public) ----------
const SKIP_FORMS = new Set(["3", "4", "5", "3/A", "4/A", "5/A"]);
async function company(ticker: string) {
  const t = ticker.toUpperCase().trim();
  const { data: row } = await db.from("sec_tickers").select("cik, name").eq("ticker", t).maybeSingle();
  let cik = row?.cik as number | undefined;
  if (!cik) {
    const { data: tr } = await db.from("insider_trades").select("issuer_cik").eq("ticker", t).not("issuer_cik", "is", null).limit(1).maybeSingle();
    cik = tr?.issuer_cik ?? undefined;
  }
  if (!cik) return { ticker: t, error: "not found" };
  const res = await sec(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`);
  if (!res.ok) throw new Error(`submissions HTTP ${res.status}`);
  const s = await res.json();
  const r = s.filings?.recent ?? {};
  const filings = [];
  for (let i = 0; i < (r.form?.length ?? 0) && filings.length < 60; i++) {
    if (SKIP_FORMS.has(r.form[i])) continue;
    const acc: string = r.accessionNumber[i];
    filings.push({
      form: r.form[i],
      filed: r.filingDate[i],
      accepted: r.acceptanceDateTime?.[i] ?? null,
      items: r.items?.[i] || null,
      description: r.primaryDocDescription?.[i] || null,
      url: r.primaryDocument?.[i]
        ? `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replaceAll("-", "")}/${r.primaryDocument[i]}`
        : `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replaceAll("-", "")}/${acc}-index.htm`,
    });
  }
  return {
    ticker: t,
    cik,
    name: s.name ?? row?.name,
    sic: s.sicDescription ?? null,
    exchanges: s.exchanges ?? [],
    stateOfIncorporation: s.stateOfIncorporation ?? null,
    fiscalYearEnd: s.fiscalYearEnd ?? null,
    website: s.website || null,
    filings,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const params = new URL(req.url).searchParams;
  const mode = params.get("mode") ?? "ingest";
  try {
    await loadUA();
    if (mode === "company") {
      const ticker = params.get("ticker");
      if (!ticker || !/^[A-Za-z0-9.\-]{1,10}$/.test(ticker)) return json({ error: "bad ticker" }, 400);
      return json(await company(ticker), 200, { "Cache-Control": "public, max-age=300" });
    }

    const cron = req.headers.get("x-cron-secret");
    if (!cron || cron !== (await secret("cron_secret"))) return json({ error: "Unauthorized" }, 401);

    const out: Record<string, unknown> = { mode };
    if (mode === "discover" || mode === "ingest") out.discover = await discover(Number(params.get("pages") ?? 2));
    if (mode === "process" || mode === "ingest") {
      out.process = await processQueue(Number(params.get("limit") ?? 150), Number(params.get("budget") ?? 100_000));
    }
    if (mode === "backfill") {
      const day = params.get("date");
      if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: "date=YYYY-MM-DD required" }, 400);
      out.backfill = await backfill(day, params.get("history") === "1");
    }
    if (mode === "tickers") out.tickers = await refreshTickers();
    return json(out);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e), mode }, 500);
  }
});
