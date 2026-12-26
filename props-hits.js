// ======================================================================== PLAYER HIT RATES (Prop Tape player pages)
// Every stat, every line, over last 5 / last 10 / this season / last season / vs tonight's opponent, straight from ESPN
// game logs. Plus "every game" lines (the parlay picks), a bar chart of each game against the chosen line, the full
// game log, and tonight's status (injury report, starting or not).
// Uses globals: $, esc, cget, site, nkey, f1, store, ESPN_API, ESPN_WEB.

const HS = {
  nba: [
    ["pts", "Points", 5, (g) => g.pts], ["reb", "Rebounds", 2, (g) => g.reb], ["ast", "Assists", 2, (g) => g.ast],
    ["fg3", "Threes", 1, (g) => g.fg3], ["stl", "Steals", 1, (g) => g.stl], ["blk", "Blocks", 1, (g) => g.blk],
    ["pra", "Pts+Reb+Ast", 5, (g) => g.pts + g.reb + g.ast], ["pr", "Pts+Reb", 5, (g) => g.pts + g.reb],
    ["pa", "Pts+Ast", 5, (g) => g.pts + g.ast], ["ra", "Reb+Ast", 2, (g) => g.reb + g.ast],
    ["sb", "Steals+Blocks", 1, (g) => g.stl + g.blk], ["to", "Turnovers", 1, (g) => g.to], ["ftm", "Free throws", 2, (g) => g.ftm],
  ],
  nfl: [
    ["anytd", "Anytime TD", 1, (g) => g.rushingTouchdowns + g.receivingTouchdowns],
    ["passingYards", "Pass yds", 25, (g) => g.passingYards], ["passingTouchdowns", "Pass TDs", 1, (g) => g.passingTouchdowns],
    ["completions", "Completions", 5, (g) => g.completions], ["passingAttempts", "Pass attempts", 5, (g) => g.passingAttempts],
    ["interceptions", "Interceptions", 1, (g) => g.interceptions],
    ["rushingYards", "Rush yds", 10, (g) => g.rushingYards], ["rushingAttempts", "Carries", 5, (g) => g.rushingAttempts],
    ["rushingTouchdowns", "Rush TDs", 1, (g) => g.rushingTouchdowns],
    ["receptions", "Receptions", 1, (g) => g.receptions], ["receivingYards", "Rec yds", 10, (g) => g.receivingYards],
    ["receivingTargets", "Targets", 1, (g) => g.receivingTargets], ["receivingTouchdowns", "Rec TDs", 1, (g) => g.receivingTouchdowns],
    ["rry", "Rush+Rec yds", 10, (g) => g.rushingYards + g.receivingYards], ["longReception", "Longest catch", 5, (g) => g.longReception],
    ["longRushing", "Longest run", 5, (g) => g.longRushing],
  ],
};
const HS_NUM = ["passingYards", "passingTouchdowns", "completions", "passingAttempts", "interceptions", "rushingYards", "rushingAttempts",
  "rushingTouchdowns", "receptions", "receivingYards", "receivingTargets", "receivingTouchdowns", "longReception", "longRushing"];
let hsStat = { nba: store.get("props.hs.nba", "pts"), nfl: store.get("props.hs.nfl", "") }, hsLine = {};

// ---------- data ----------
async function hsEspnId(lg, name) {
  const k = nkey(name), memo = `props.eid.${lg}.${k}`;
  try { const c = localStorage.getItem(memo); if (c) return c; } catch (e) { /* ignore */ }
  let id = null;
  if (lg === "nba") {
    const sp = await site("nba:players").catch(() => null);
    for (const [pid, p] of Object.entries(sp || {})) if (p && p.n && nkey(p.n) === k) { id = pid; break; }
  }
  if (!id) {
    const r = await cget(`https://site.web.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(name)}&limit=10&type=player`, 86400e3).catch(() => null);
    const it = (r?.items || []).filter((x) => x.league === lg && x.isActive !== false);
    id = (it.find((x) => nkey(x.displayName) === k) || it[0])?.id || null;
  }
  try { if (id) localStorage.setItem(memo, id); } catch (e) { /* ignore */ }
  return id;
}
function hsParse(lg, gl) {
  const out = [];
  if (!gl || !gl.events) return out;
  const names = gl.names || [];
  for (const stp of gl.seasonTypes || []) {
    if (!/regular/i.test(stp.displayName || "")) continue;
    for (const cat of stp.categories || []) for (const e of cat.events || []) {
      const ev = gl.events[e.eventId], s = e.stats || [];
      if (!ev) continue;
      const g = { id: e.eventId, d: ev.gameDate, opp: ev.opponent?.abbreviation, home: ev.atVs !== "@", res: ev.gameResult, score: ev.score };
      if (lg === "nba") {
        const v = (n) => s[names.indexOf(n)];
        const mk = (n) => parseInt(String(v(n) || "0").split("-")[0], 10) || 0;
        g.min = +v("minutes") || 0;
        if (!(g.min > 0)) continue;
        Object.assign(g, { pts: +v("points") || 0, reb: +v("totalRebounds") || 0, ast: +v("assists") || 0, stl: +v("steals") || 0, blk: +v("blocks") || 0,
          to: +v("turnovers") || 0, pf: +v("fouls") || 0, fg3: mk("threePointFieldGoalsMade-threePointFieldGoalsAttempted"),
          fg3a: parseInt(String(v("threePointFieldGoalsMade-threePointFieldGoalsAttempted") || "0-0").split("-")[1], 10) || 0,
          fgm: mk("fieldGoalsMade-fieldGoalsAttempted"), fga: parseInt(String(v("fieldGoalsMade-fieldGoalsAttempted") || "0-0").split("-")[1], 10) || 0,
          ftm: mk("freeThrowsMade-freeThrowsAttempted"), fta: parseInt(String(v("freeThrowsMade-freeThrowsAttempted") || "0-0").split("-")[1], 10) || 0 });
      } else {
        for (const n of HS_NUM) { const i = names.indexOf(n); g[n] = i >= 0 ? (parseFloat(s[i]) || 0) : 0; }
      }
      out.push(g);
    }
  }
  return out.sort((a, b) => (a.d < b.d ? -1 : 1));
}
async function hsLogs(lg, id) {
  const now = new Date(), cur = lg === "nba" ? (now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear()) : (now.getMonth() >= 2 ? now.getFullYear() : now.getFullYear() - 1);
  const [a, b] = await Promise.all([cget(`${ESPN_WEB[lg]}/athletes/${id}/gamelog?season=${cur}`, 1800e3).catch(() => null),
    cget(`${ESPN_WEB[lg]}/athletes/${id}/gamelog?season=${cur - 1}`, 86400e3).catch(() => null)]);
  return { cur: hsParse(lg, a), prev: hsParse(lg, b) };
}
// tonight's (or this week's) game for his team, the injury report, and likely starters
async function hsTonight(lg, team, name) {
  const day = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const sbs = lg === "nba" ? [`${ESPN_API.nba}/scoreboard?dates=${day(new Date())}`, `${ESPN_API.nba}/scoreboard?dates=${day(new Date(Date.now() + 86400e3))}`] : [`${ESPN_API.nfl}/scoreboard`];
  for (const u of sbs) {
    const sb = await cget(u, 120e3).catch(() => null);
    for (const e of sb?.events || []) {
      const c = e.competitions[0], me = c.competitors.find((t) => t.team.abbreviation === team);
      if (!me || c.status?.type?.state === "post") continue;
      const opp = c.competitors.find((t) => t !== me);
      const sum = await cget(`${ESPN_API[lg]}/summary?event=${e.id}`, 300e3).catch(() => null);
      const inj = (sum?.injuries || []).find((t) => t.team?.abbreviation === team)?.injuries || [];
      const mine = inj.find((i) => nkey(i.athlete?.displayName) === nkey(name));
      return { id: e.id, date: e.date, state: c.status?.type?.state, home: me.homeAway === "home", opp: opp.team.abbreviation,
        status: mine ? { s: mine.status, why: mine.details?.type || mine.type?.description || "" } : null };
    }
  }
  return null;
}

// ---------- view helpers ----------
const hsVal = (lg, k) => (HS[lg].find((s) => s[0] === k) || [])[3];
function hsRate(arr, f, L) { if (!arr.length) return null; const h = arr.filter((g) => f(g) >= L).length; return { h, n: arr.length, r: h / arr.length }; }
function hsCell(x) {
  if (!x) return `<td class="hc na">—</td>`;
  const pct = Math.round(x.r * 100);
  return `<td class="hc" style="--r:${x.r}"><b>${pct}%</b><small>${x.h}/${x.n}</small></td>`;
}
function hsLadder(cur, f, step) {
  const vals = cur.map(f), mx = Math.max(0, ...vals);
  const lines = [];
  for (let L = step; L <= Math.max(step, mx + step); L += step) lines.push(L);
  if (step === 1 || step === 2) { if (!lines.includes(1) && step === 2 && Math.min(...vals) < 2) lines.unshift(1); }
  // trim: keep only one line every game clears at the bottom, and one nobody clears at the top
  const full = lines.filter((L) => vals.every((v) => v >= L));
  const lo = full.length ? full[full.length - 1] : lines[0];
  return lines.filter((L) => L >= lo && (L <= mx || L === lines.find((x) => x > mx))).slice(0, 12);
}
// the "every game" lines: highest line he's cleared in every game this season (5+ games), per stat
function hsLocks(lg, cur) {
  if (cur.length < 5) return [];
  const out = [];
  for (const [k, label, step, f] of HS[lg]) {
    const vals = cur.map(f);
    if (Math.max(...vals) <= 0) continue;
    const mn = Math.min(...vals);
    const L = Math.floor(mn / step) * step || (mn >= 1 ? 1 : 0);
    if (L >= 1) out.push({ k, label, L, n: cur.length, l10: vals.slice(-10).every((v) => v >= L) });
    // one notch up, if he's cleared it in 9 of his last 10
    const up = L + step, l10 = vals.slice(-10);
    if (l10.length >= 8 && l10.filter((v) => v >= up).length >= l10.length - 1 && up > 0) out.push({ k, label, L: up, n: vals.length, near: vals.filter((v) => v >= up).length, l10n: l10.filter((v) => v >= up).length, l10len: l10.length });
  }
  return out;
}
function hsBars(games, f, L, label) {
  const gs = games.slice(-20);
  if (!gs.length) return "";
  const vals = gs.map(f), mx = Math.max(L * 1.25, ...vals, 1);
  const W = 100 / gs.length;
  return `<figure class="hbars" aria-label="${esc(label)} in his last ${gs.length} games against the ${L}+ line">
    <div class="hplot"><div class="hline" style="bottom:${L / mx * 100}%"><span>${L}+</span></div>
    ${gs.map((g, i) => { const v = vals[i], hit = v >= L; return `<div class="hb" style="width:${W}%" title="${new Date(g.d).toLocaleDateString([], { month: "short", day: "numeric" })} ${g.home ? "vs" : "@"} ${esc(g.opp || "")}: ${v}"><i class="${hit ? "h" : "m"}" style="height:${Math.max(1.5, v / mx * 100)}%"><em>${v}</em></i></div>`; }).join("")}</div>
    <div class="hx">${gs.map((g) => `<span style="width:${W}%">${esc(g.opp || "")}</span>`).join("")}</div>
    <figcaption>${label}, last ${gs.length} games (oldest → newest). Green cleared ${L}+, red didn't.</figcaption></figure>`;
}
function hsLogTable(lg, cur, role) {
  const rows = cur.slice().reverse();
  const cols = lg === "nba"
    ? [["min", "MIN"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["fg3", "3PM"], ["stl", "STL"], ["blk", "BLK"], ["to", "TO"], ["pra", "PRA"], ["fg", "FG"], ["ft", "FT"]]
    : role === "QB" ? [["completions", "CMP"], ["passingAttempts", "ATT"], ["passingYards", "YDS"], ["passingTouchdowns", "TD"], ["interceptions", "INT"], ["rushingAttempts", "CAR"], ["rushingYards", "RUSH"], ["rushingTouchdowns", "RTD"]]
    : [["receivingTargets", "TGT"], ["receptions", "REC"], ["receivingYards", "REC YDS"], ["longReception", "LNG"], ["receivingTouchdowns", "REC TD"], ["rushingAttempts", "CAR"], ["rushingYards", "RUSH"], ["rushingTouchdowns", "RUSH TD"]];
  const cell = (g, k) => k === "pra" ? g.pts + g.reb + g.ast : k === "fg" ? `${g.fgm}-${g.fga}` : k === "ft" ? `${g.ftm}-${g.fta}` : k === "min" ? Math.round(g.min) : g[k];
  return `<div class="hlogwrap"><table class="hist hlog"><thead><tr><th>Date</th><th>Opp</th><th class="r">Result</th>${cols.map(([, l]) => `<th class="r">${l}</th>`).join("")}</tr></thead><tbody>
    ${rows.map((g) => `<tr><td>${new Date(g.d).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</td><td>${g.home ? "vs" : "@"} ${esc(g.opp || "")}</td><td class="r">${g.res === "W" ? `<span class="res-w">W</span>` : g.res === "L" ? `<span class="res-l">L</span>` : esc(g.res || "")} <span class="sub">${esc(g.score || "")}</span></td>${cols.map(([k]) => `<td class="r">${cell(g, k)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

// ---------- matchups ----------
// defense vs his position, from the site's nightly numbers. rank 1 = allows the most (easiest), last = allows the least
const HM_KEYS = {
  nba: { pts: ["pts"], reb: ["reb"], ast: ["ast"], fg3: ["fg3"], pra: ["pts", "reb", "ast"], pr: ["pts", "reb"], pa: ["pts", "ast"], ra: ["reb", "ast"] },
  nfl: { passingYards: ["pyds"], passingTouchdowns: ["ptd"], rushingYards: ["ryds"], receptions: ["rec"], receivingYards: ["recyds"],
    anytd: ["td"], rry: ["ryds", "recyds"] },
};
async function hmLoad(lg, p) {
  const [dvp, teams, sp] = await Promise.all([site(`${lg}:dvp`).catch(() => null), site(`${lg}:teams`).catch(() => null), site(`${lg}:players`).catch(() => null)]);
  let pos = "";
  for (const q of Object.values(sp || {})) if (q && q.n && nkey(q.n) === nkey(p.name)) { pos = q.p || ""; break; }
  if (lg === "nba") pos = /^C/.test(pos) ? "C" : /^(G|PG|SG)/.test(pos) ? "G" : pos ? "F" : "";
  else pos = ["QB", "RB", "WR", "TE"].includes(pos) ? pos : p.pos && ["QB", "RB", "WR", "TE"].includes(p.pos) ? p.pos : { QB: "QB", RB: "RB", REC: "WR" }[p.role] || "";
  return { dvp, teams, pos };
}
// how team `ab` defends his position on stat `k`: per game allowed, vs league, rank among all teams
const HM_AB = { nfl: { LAR: "LA", WSH: "WAS" } };   // the NFL rankings use nflverse codes
const hmAb = (lg, ab) => HM_AB[lg]?.[ab] || ab;
function hmOne(lg, M, k, ab) {
  ab = hmAb(lg, ab);
  const keys = HM_KEYS[lg][k], T = M?.dvp?.teams, pos = M?.pos;
  if (!keys || !T || !pos || !T[ab]?.[pos]) return null;
  const sum = (t) => { let v = 0; for (const s of keys) { const c = T[t]?.[pos]?.[s]; if (!c) return null; v += c.v; } return v; };
  const all = Object.keys(T).map((t) => [t, sum(t)]).filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]);
  const i = all.findIndex(([t]) => t === ab);
  if (i < 0) return null;
  const avg = all.reduce((a, [, v]) => a + v, 0) / all.length, n = all.length, rk = i + 1;
  return { v: all[i][1], avg, x: all[i][1] / avg, rk, n, tier: rk <= Math.round(n / 3) && all[i][1] / avg >= 1.03 ? "soft" : rk > Math.round(2 * n / 3) && all[i][1] / avg <= 0.97 ? "tough" : "mid" };
}
const hmOrd = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
const HM_TIER = { soft: "Easy matchup", mid: "Average matchup", tough: "Tough matchup" };
const HM_POS = { G: "guards", F: "forwards", C: "centers", QB: "QBs", RB: "RBs", WR: "WRs", TE: "TEs" };
function hmCard(lg, M, k, label, opp) {
  const m = hmOne(lg, M, k, opp);
  if (!m) return "";
  const pctv = Math.round((m.x - 1) * 100), dec = m.v >= 20 ? 0 : 1;
  return `<div class="hmc ${m.tier}"><div class="hmt"><b>${esc(label)}</b><span class="pill ${m.tier === "soft" ? "soft" : m.tier === "tough" ? "tough" : ""}">${HM_TIER[m.tier]}</span></div>
    <div class="hmv"><b>${m.v.toFixed(dec)}</b> allowed a game to ${HM_POS[M.pos]} <span class="${pctv >= 0 ? "pos" : "neg"}">${pctv >= 0 ? "+" : "−"}${Math.abs(pctv)}% vs avg</span></div>
    <div class="hmrank" aria-label="${hmOrd(m.rk)} most allowed of ${m.n}"><i style="left:${(m.rk - 1) / (m.n - 1) * 100}%"></i></div>
    <div class="hmlab"><span>Allows most</span><span>${hmOrd(m.rk)} of ${m.n}</span><span>Allows least</span></div></div>`;
}
// his record at line L against easy / average / tough defenses (current ranks applied to each past opponent)
function hmSplit(lg, M, k, f, L, games) {
  const out = { soft: [], mid: [], tough: [] };
  for (const g of games) { const m = hmOne(lg, M, k, g.opp); if (m) out[m.tier].push(g); }
  return Object.fromEntries(Object.entries(out).map(([t, a]) => [t, { n: a.length, h: a.filter((g) => f(g) >= L).length, avg: a.length ? a.reduce((s, g) => s + f(g), 0) / a.length : null }]));
}
function hmStreak(cur, f, L) { let n = 0; for (let i = cur.length - 1; i >= 0 && f(cur[i]) >= L; i--) n++; let miss = 0; for (let i = cur.length - 1; i >= 0 && f(cur[i]) < L; i--) miss++; return { n, miss }; }
function hmBlock(lg, M, k, label, f, L, cur, prev, tn) {
  const st = hmStreak(cur, f, L), sp = hmSplit(lg, M, k, f, L, [...prev, ...cur]);
  const tonight = tn ? hmOne(lg, M, k, tn.opp) : null;
  const l10 = cur.slice(-10), r10 = l10.filter((g) => f(g) >= L).length;
  const streakTxt = st.n ? `<b>${st.n} straight</b> games at ${L}+` : `missed ${L}+ in his last <b>${st.miss}</b>`;
  const form = r10 >= 9 ? "hot" : r10 <= 4 ? "cold" : "steady";
  let verdict = "";
  if (tonight) {
    const t = sp[tonight.tier], rate = t.n ? t.h / t.n : null;
    const good = tonight.tier === "soft", bad = tonight.tier === "tough";
    verdict = `${form === "hot" ? "Hot streak" : form === "cold" ? "Cold stretch" : "Steady form"} ${good ? "and an easy matchup" : bad ? "into a tough matchup" : "and an average matchup"}: ${esc(tn.opp)} allows the ${hmOrd(tonight.rk)} most ${esc(label.toLowerCase())} to ${HM_POS[M.pos]}.`
      + (t.n ? ` Against ${tonight.tier === "soft" ? "easy" : tonight.tier === "tough" ? "tough" : "average"} defenses he's cleared ${L}+ in <b>${t.h} of ${t.n}</b> (${Math.round(rate * 100)}%), averaging ${f1(t.avg)}.` : "");
  }
  const bar = (t, name) => { const x = sp[t]; const r = x.n ? x.h / x.n : 0; return `<div class="hms ${tonight?.tier === t ? "now" : ""}"><span class="hmsn">${name}${tonight?.tier === t ? " · tonight" : ""}</span><span class="hmst"><i class="${t}" style="width:${r * 100}%"></i></span><span class="hmsv">${x.n ? `<b>${Math.round(r * 100)}%</b> ${x.h}/${x.n} · avg ${f1(x.avg)}` : "no games"}</span></div>`; };
  return `<div class="hmblock"><div class="hmhead"><span class="hmform ${form}">${form === "hot" ? "Hot" : form === "cold" ? "Cold" : "Steady"}</span><span>${streakTxt} · ${r10}/${l10.length} in his last ${l10.length}</span></div>
    ${verdict ? `<p class="hmverdict">${verdict}</p>` : ""}
    <div class="hmsplit"><div class="hmsplit-h">${L}+ ${esc(label.toLowerCase())} by how good the defense is (this season and last)</div>${bar("soft", "Easy defenses")}${bar("mid", "Average")}${bar("tough", "Tough defenses")}</div></div>`;
}

async function dsLoadSafe() { try { return typeof dsLoad === "function" ? await dsLoad() : null; } catch (e) { return null; } }
// consistency: how tightly his games cluster, his floor and ceiling, and how close his misses are
function hsConsistency(lg, cur, f, L, label) {
  const v = cur.map(f).sort((a, b) => a - b), n = v.length;
  if (n < 4 || v[n - 1] <= 2) return "";
  const q = (p) => { const i = (n - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return v[lo] + (v[hi] - v[lo]) * (i - lo); };
  const mean = v.reduce((a, x) => a + x, 0) / n, sd = Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / n), med = q(0.5);
  const band = Math.max(1, med * 0.25), within = cur.filter((g) => Math.abs(f(g) - med) <= band).length;
  const miss = cur.filter((g) => f(g) < L), short = miss.length ? miss.reduce((a, g) => a + (L - f(g)), 0) / miss.length : null;
  const close = miss.filter((g) => L - f(g) <= Math.max(1, L * 0.1)).length;
  let mins = "";
  if (lg === "nba") {
    const m = cur.slice(-10).map((g) => g.min), lo = Math.min(...m), hi = Math.max(...m), low = cur.filter((g) => g.min < 24).length;
    mins = `<span><b>${Math.round(lo)}–${Math.round(hi)}</b>minutes, last 10${low ? ` · ${low} games under 24` : ""}</span>`;
  }
  const steady = within / n, tag = steady >= 0.6 ? "Very steady" : steady >= 0.42 ? "Fairly steady" : "Swingy";
  return `<div class="hcons"><div class="hcons-h"><b>Consistency</b> <span class="hmform ${steady >= 0.6 ? "hot" : steady < 0.42 ? "cold" : ""}">${tag}</span> <span class="sub">${within} of ${n} games within ±${f1(band)} of his median</span></div>
    <div class="havg"><span><b>${f1(med)}</b>median</span><span><b>${f1(q(0.1))}</b>floor (worst 10%)</span><span><b>${f1(q(0.9))}</b>ceiling (best 10%)</span><span><b>±${f1(sd)}</b>typical swing</span>
    <span><b>${miss.length ? `${f1(short)}` : "—"}</b>${miss.length ? `short on misses at ${L}+ (${close} of ${miss.length} close)` : `never missed ${L}+`}</span>${mins}</div></div>`;
}

// ---------- mount ----------
// el: container; lg: nba|nfl; p: the props_players / props_nfl_players row
async function hsMount(el, lg, p) {
  el.innerHTML = `<h2 class="sec">Hit rates <span>loading every game from ESPN…</span></h2><div class="skel" style="height:240px"></div>`;
  let id, logs, tn, M, D = null;
  dsLoadSafe().then((d) => { D = d; }).catch(() => {});
  try {
    id = await hsEspnId(lg, p.name);
    if (!id) throw new Error("couldn't find him on ESPN");
    [logs, tn, M] = await Promise.all([hsLogs(lg, id), hsTonight(lg, p.team, p.name).catch(() => null), hmLoad(lg, p).catch(() => null)]);
  } catch (e) { el.innerHTML = `<h2 class="sec">Hit rates</h2><div class="card note">Couldn't load his game log: ${esc(e.message)}</div>`; return; }
  D = D || await dsLoadSafe();
  const { cur, prev } = logs;
  if (!cur.length) { el.innerHTML = `<h2 class="sec">Hit rates</h2><div class="card note">No games played this season yet.</div>`; return; }
  const stats = HS[lg].filter(([, , , f]) => cur.some((g) => f(g) > 0));
  if (!stats.find((s) => s[0] === hsStat[lg])) hsStat[lg] = stats[0][0];
  const draw = () => {
    const [k, label, step, f] = stats.find((s) => s[0] === hsStat[lg]);
    const ladder = hsLadder(cur, f, step);
    const L = ladder.includes(hsLine[k]) ? hsLine[k] : ladder.find((x) => hsRate(cur, f, x).r < 1) || ladder[0];
    const vsOpp = tn ? [...prev, ...cur].filter((g) => g.opp === tn.opp) : [];
    const locks = hsLocks(lg, cur);
    const avg = (a) => a.length ? a.reduce((s, g) => s + f(g), 0) / a.length : null;
    let h = "";
    if (tn) {
      const st = tn.status, when = new Date(tn.date).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
      h += `<div class="htonight ${st ? (/out/i.test(st.s) ? "out" : "q") : ""}"><b>${tn.state === "in" ? "Playing now" : lg === "nba" ? "Next game" : "This week"}: ${tn.home ? "vs" : "@"} ${esc(tn.opp)}, ${esc(when)}</b>
        <span>${st ? `${esc(st.s)}${st.why ? ` (${esc(st.why)})` : ""} on the injury report` : "Not on the injury report"}</span></div>`;
    }
    const sure = locks.filter((x) => !x.near), near = locks.filter((x) => x.near);
    if (tn && M?.pos) {
      const cards = stats.map(([sk, sl]) => hmCard(lg, M, sk, sl, tn.opp)).filter(Boolean).join("");
      const TM = M.teams?.[hmAb(lg, tn.opp)], R = TM?.rank || {}, nT = Object.keys(M.teams || {}).length;
      const ctx = lg === "nba" ? (TM ? `${esc(tn.opp)} plays at the ${hmOrd(R.pace)} fastest pace and has the ${hmOrd(R.drtg)} best defense (${f1(TM.drtg)} points allowed per 100 possessions).` : "")
        : (TM ? `${esc(tn.opp)} allows ${f1(TM.pass_allowed)} pass yds (${hmOrd(R.pass_allowed)} fewest) and ${f1(TM.rush_allowed)} rush yds (${hmOrd(R.rush_allowed)} fewest) a game.` : "");
      if (cards) h += `<h2 class="sec">Matchup vs ${esc(tn.opp)} <span>how ${esc(tn.opp)} defends ${HM_POS[M.pos]}</span></h2>${ctx ? `<p class="blurb">${ctx}</p>` : ""}<div class="hmgrid">${cards}</div>`;
      const RL = D && typeof dsRole === "function" ? dsRole(D, lg, p.name, p.team) : null;
      const dh = RL ? dsHeadlines(D, lg, tn.opp, RL, 3) : [];
      if (RL) h += `<h3 class="dssub">${esc(tn.opp)}'s streaks against the ${DS_ROLE[RL]} <span class="sub">(his role)</span></h3>${dh.length ? `<div class="dschips">${dh.slice(0, 8).map((x) => dsChip(x, RL, lg)).join("")}</div>` : `<p class="note">No 3+ game streaks allowed to that role right now.</p>`}`;
    }
    h += `<h2 class="sec">Every game this season <span>lines he's cleared in all ${cur.length} games</span></h2>
      ${sure.length ? `<div class="hlocks">${sure.map((x) => { const m = tn ? hmOne(lg, M, x.k, tn.opp) : null; return `<button class="hlock" data-k="${x.k}" data-l="${x.L}"><b>${x.L}+</b> ${esc(x.label)}${m ? ` <span class="hmtag ${m.tier}" title="${HM_TIER[m.tier]}: ${hmOrd(m.rk)} most allowed">${m.tier === "soft" ? "easy" : m.tier === "tough" ? "tough" : "avg"} D</span>` : ""}</button>`; }).join("")}</div>` : `<p class="note">No stat he's cleared every game yet.</p>`}
      ${near.length ? `<p class="hnear-h">One notch higher, hit in nearly every recent game:</p><div class="hlocks near">${near.map((x) => { const m = tn ? hmOne(lg, M, x.k, tn.opp) : null; return `<button class="hlock" data-k="${x.k}" data-l="${x.L}"><b>${x.L}+</b> ${esc(x.label)}${m ? ` <span class="hmtag ${m.tier}">${m.tier === "soft" ? "easy" : m.tier === "tough" ? "tough" : "avg"} D</span>` : ""} <small>${x.l10n}/${x.l10len} last 10 · ${x.near}/${x.n} season</small></button>`; }).join("")}</div>` : ""}`;
    h += `<h2 class="sec">Hit rates <span>${esc(label)} · tap a line to chart it</span></h2>
      <div class="hstats" role="group" aria-label="Stat">${stats.map(([sk, sl]) => `<button data-s="${sk}" aria-pressed="${sk === k}">${esc(sl)}</button>`).join("")}</div>
      <div class="havg"><span><b>${f1(avg(cur.slice(-5)))}</b>last 5 avg</span><span><b>${f1(avg(cur.slice(-10)))}</b>last 10 avg</span><span><b>${f1(avg(cur))}</b>season avg</span>${prev.length ? `<span><b>${f1(avg(prev))}</b>last season</span>` : ""}${vsOpp.length ? `<span><b>${f1(avg(vsOpp))}</b>vs ${esc(tn.opp)} (${vsOpp.length})</span>` : ""}</div>
      ${hsConsistency(lg, cur, f, L, label)}
      <div class="hgridwrap"><table class="hgrid"><thead><tr><th>Line</th><th>Last 5</th><th>Last 10</th><th>Season</th>${prev.length ? "<th>Last season</th>" : ""}${vsOpp.length ? `<th>vs ${esc(tn.opp)}</th>` : ""}</tr></thead><tbody>
      ${ladder.map((x) => `<tr data-l="${x}" class="${x === L ? "on" : ""}" tabindex="0"><th>${x}+</th>${hsCell(hsRate(cur.slice(-5), f, x))}${hsCell(hsRate(cur.slice(-10), f, x))}${hsCell(hsRate(cur, f, x))}${prev.length ? hsCell(hsRate(prev, f, x)) : ""}${vsOpp.length ? hsCell(hsRate(vsOpp, f, x)) : ""}</tr>`).join("")}
      </tbody></table></div>
      ${M?.pos && HM_KEYS[lg][k] ? hmBlock(lg, M, k, label, f, L, cur, prev, tn) : `<div class="hmblock"><div class="hmhead">${(() => { const st = hmStreak(cur, f, L), l10 = cur.slice(-10); return `${st.n ? `<b>${st.n} straight</b> games at ${L}+` : `missed ${L}+ in his last <b>${st.miss}</b>`} · ${l10.filter((g) => f(g) >= L).length}/${l10.length} in his last ${l10.length}`; })()}</div></div>`}
      ${D && tn && typeof dsBlock === "function" && dsRole(D, lg, p.name, p.team) ? dsBlock(D, lg, tn.opp, dsRole(D, lg, p.name, p.team), k, L, hmStreak(cur, f, L).n) : ""}
      ${hsBars(cur, f, L, label)}
      <h2 class="sec">Game log <span>all ${cur.length} games this season, newest first</span></h2>${hsLogTable(lg, cur, p.role)}`;
    el.innerHTML = h;
    el.querySelectorAll("[data-s]").forEach((b) => b.onclick = () => { hsStat[lg] = b.dataset.s; store.set(`props.hs.${lg}`, hsStat[lg]); draw(); });
    el.querySelectorAll("tr[data-l]").forEach((r) => { const go = () => { hsLine[k] = +r.dataset.l; draw(); }; r.onclick = go; r.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }; });
    el.querySelectorAll(".hlock").forEach((b) => b.onclick = () => { hsStat[lg] = b.dataset.k; hsLine[b.dataset.k] = +b.dataset.l; draw(); el.querySelector(".hgridwrap")?.scrollIntoView({ behavior: "smooth", block: "center" }); });
  };
  draw();
}

// ---------- streak chips for the Players tab game cards ----------
// Each player row gets his "every game" lines and active streaks for the stats Kalshi lists, tagged with tonight's matchup.
const HC_STATS = { nba: ["pts", "reb", "ast", "fg3", "pra", "stl", "blk"], nfl: ["passingYards", "passingTouchdowns", "completions", "rushingYards", "rushingAttempts", "receptions", "receivingYards", "anytd"] };
const HC_SHORT = { pts: "PTS", reb: "REB", ast: "AST", fg3: "3PM", pra: "PRA", stl: "STL", blk: "BLK", receptions: "REC", receivingYards: "REC YDS", rushingYards: "RUSH YDS",
  rushingAttempts: "CARRIES", passingYards: "PASS YDS", passingTouchdowns: "PASS TD", completions: "CMP", anytd: "TD" };
async function hcChips(lg, name, team, role, opp) {
  const id = await hsEspnId(lg, name);
  if (!id) return "";
  const now = new Date(), season = lg === "nba" ? (now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear()) : (now.getMonth() >= 2 ? now.getFullYear() : now.getFullYear() - 1);
  const [gl, M] = await Promise.all([cget(`${ESPN_WEB[lg]}/athletes/${id}/gamelog?season=${season}`, 1800e3).catch(() => null), hmLoad(lg, { name, team, role }).catch(() => null)]);
  const cur = hsParse(lg, gl);
  if (cur.length < 4) return `<span class="hc2 none">${cur.length ? `Only ${cur.length} games this season` : "No games yet"}</span>`;
  const chips = [];
  for (const k of HC_STATS[lg]) {
    const def = HS[lg].find((s) => s[0] === k);
    if (!def) continue;
    const [, , step, f] = def, vals = cur.map(f), avg = vals.reduce((a, v) => a + v, 0) / vals.length;
    if (avg <= 0 || avg < step * 0.8) continue;   // a stat he barely records (a WR's rush yards, say)
    const mn = Math.min(...vals), every = Math.max(0, Math.floor(mn / step) * step) || (mn >= 1 ? 1 : 0);
    const m = opp && M ? hmOne(lg, M, k, opp) : null;
    const tag = m && m.tier !== "mid" ? ` <i class="${m.tier}">${m.tier === "soft" ? "easy" : "tough"} D</i>` : "";
    // every-game line, only if it's a real line for him (at least 40% of his average)
    if (every >= 1 && every >= 0.4 * avg) chips.push({ s: every / avg + 1, h: `<span class="hc2 ${m?.tier || ""}"><b>${every}+ ${HC_SHORT[k]}</b> every game${tag}</span>` });
    // best active streak above that: highest line he's cleared in 5+ straight games
    let best = null;
    for (let L = Math.max(step, (every || 0) + step); L <= Math.max(...vals); L += step) {
      let n = 0; for (let i = vals.length - 1; i >= 0 && vals[i] >= L; i--) n++;
      if (n >= 5) best = { L, n }; else if (best) break;
    }
    if (best) chips.push({ s: best.L / avg + best.n / 20 + 1.5, h: `<span class="hc2 hot ${m?.tier || ""}"><b>${best.L}+ ${HC_SHORT[k]}</b> ${best.n} straight${tag}</span>` });
  }
  if (!chips.length) return `<span class="hc2 none">No every-game lines or 5-game streaks</span>`;
  return chips.sort((a, b) => b.s - a.s).slice(0, 4).map((c) => c.h).join("");
}
// fill every .pdchips placeholder under root as it scrolls into view, a few players at a time
function hcFill(lg, root, oppOf) {
  const els = [...root.querySelectorAll(".pdchips[data-n]:not([data-done])")];
  if (!els.length) return;
  let active = 0;
  const queue = [];
  const pump = () => {
    while (active < 6 && queue.length) {
      const el = queue.shift();
      active++;
      hcChips(lg, el.dataset.n, el.dataset.t, el.dataset.r, oppOf(el.dataset.t))
        .then((h) => { el.innerHTML = h; }).catch(() => { el.innerHTML = ""; })
        .finally(() => { active--; pump(); });
    }
  };
  const io = "IntersectionObserver" in window ? new IntersectionObserver((ents) => {
    for (const e of ents) if (e.isIntersecting) { io.unobserve(e.target); queue.push(e.target); }
    pump();
  }, { rootMargin: "400px 0px" }) : null;
  for (const el of els) {
    el.dataset.done = "1";
    el.innerHTML = `<span class="hc2 load">Checking streaks…</span>`;
    if (io) io.observe(el); else queue.push(el);
  }
  if (!io) pump();
}
