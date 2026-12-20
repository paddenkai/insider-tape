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

// ---------- mount ----------
// el: container; lg: nba|nfl; p: the props_players / props_nfl_players row
async function hsMount(el, lg, p) {
  el.innerHTML = `<h2 class="sec">Hit rates <span>loading every game from ESPN…</span></h2><div class="skel" style="height:240px"></div>`;
  let id, logs, tn;
  try {
    id = await hsEspnId(lg, p.name);
    if (!id) throw new Error("couldn't find him on ESPN");
    [logs, tn] = await Promise.all([hsLogs(lg, id), hsTonight(lg, p.team, p.name).catch(() => null)]);
  } catch (e) { el.innerHTML = `<h2 class="sec">Hit rates</h2><div class="card note">Couldn't load his game log: ${esc(e.message)}</div>`; return; }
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
    h += `<h2 class="sec">Every game this season <span>lines he's cleared in all ${cur.length} games</span></h2>
      ${sure.length ? `<div class="hlocks">${sure.map((x) => `<button class="hlock" data-k="${x.k}" data-l="${x.L}"><b>${x.L}+</b> ${esc(x.label)}</button>`).join("")}</div>` : `<p class="note">No stat he's cleared every game yet.</p>`}
      ${near.length ? `<p class="hnear-h">One notch higher, hit in nearly every recent game:</p><div class="hlocks near">${near.map((x) => `<button class="hlock" data-k="${x.k}" data-l="${x.L}"><b>${x.L}+</b> ${esc(x.label)} <small>${x.l10n}/${x.l10len} last 10 · ${x.near}/${x.n} season</small></button>`).join("")}</div>` : ""}`;
    h += `<h2 class="sec">Hit rates <span>${esc(label)} · tap a line to chart it</span></h2>
      <div class="hstats" role="group" aria-label="Stat">${stats.map(([sk, sl]) => `<button data-s="${sk}" aria-pressed="${sk === k}">${esc(sl)}</button>`).join("")}</div>
      <div class="havg"><span><b>${f1(avg(cur.slice(-5)))}</b>last 5 avg</span><span><b>${f1(avg(cur.slice(-10)))}</b>last 10 avg</span><span><b>${f1(avg(cur))}</b>season avg</span>${prev.length ? `<span><b>${f1(avg(prev))}</b>last season</span>` : ""}${vsOpp.length ? `<span><b>${f1(avg(vsOpp))}</b>vs ${esc(tn.opp)} (${vsOpp.length})</span>` : ""}</div>
      <div class="hgridwrap"><table class="hgrid"><thead><tr><th>Line</th><th>Last 5</th><th>Last 10</th><th>Season</th>${prev.length ? "<th>Last season</th>" : ""}${vsOpp.length ? `<th>vs ${esc(tn.opp)}</th>` : ""}</tr></thead><tbody>
      ${ladder.map((x) => `<tr data-l="${x}" class="${x === L ? "on" : ""}" tabindex="0"><th>${x}+</th>${hsCell(hsRate(cur.slice(-5), f, x))}${hsCell(hsRate(cur.slice(-10), f, x))}${hsCell(hsRate(cur, f, x))}${prev.length ? hsCell(hsRate(prev, f, x)) : ""}${vsOpp.length ? hsCell(hsRate(vsOpp, f, x)) : ""}</tr>`).join("")}
      </tbody></table></div>
      ${hsBars(cur, f, L, label)}
      <h2 class="sec">Game log <span>all ${cur.length} games this season, newest first</span></h2>${hsLogTable(lg, cur, p.role)}`;
    el.innerHTML = h;
    el.querySelectorAll("[data-s]").forEach((b) => b.onclick = () => { hsStat[lg] = b.dataset.s; store.set(`props.hs.${lg}`, hsStat[lg]); draw(); });
    el.querySelectorAll("tr[data-l]").forEach((r) => { const go = () => { hsLine[k] = +r.dataset.l; draw(); }; r.onclick = go; r.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }; });
    el.querySelectorAll(".hlock").forEach((b) => b.onclick = () => { hsStat[lg] = b.dataset.k; hsLine[b.dataset.k] = +b.dataset.l; draw(); el.querySelector(".hgridwrap")?.scrollIntoView({ behavior: "smooth", block: "center" }); });
  };
  draw();
}
