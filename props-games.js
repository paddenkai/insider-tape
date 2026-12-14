// Prop Tape — broadcast layer: Games (tonight's slate), game / matchup pages, player pages, badges on the live board.
// Uses helpers from props.html's main script ($, esc, rest, num, cents, pctp, usd, skeleton, errorBox, nkey, propRow,
// pickRow, statLabel, when, ago, store) — they exist by the time any of these functions run.
// Live game data comes straight from ESPN (it allows browsers); season / defense-vs-position numbers come from the
// props_site table that site_data.py fills each morning.

const ESPN_API = { nba: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba", nfl: "https://site.api.espn.com/apis/site/v2/sports/football/nfl" };
const ESPN_WEB = { nba: "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba", nfl: "https://site.web.api.espn.com/apis/common/v3/sports/football/nfl" };
const NFL_COLORS = { ARI: ["97233F", "000000"], ATL: ["A71930", "000000"], BAL: ["241773", "9E7C0C"], BUF: ["00338D", "C60C30"],
  CAR: ["0085CA", "101820"], CHI: ["0B162A", "C83803"], CIN: ["FB4F14", "000000"], CLE: ["311D00", "FF3C00"], DAL: ["003594", "869397"],
  DEN: ["FB4F14", "002244"], DET: ["0076B6", "B0B7BC"], GB: ["203731", "FFB612"], HOU: ["03202F", "A71930"], IND: ["002C5F", "A2AAAD"],
  JAX: ["006778", "D7A22A"], KC: ["E31837", "FFB81C"], LV: ["000000", "A5ACAF"], LAC: ["0080C6", "FFC20E"], LA: ["003594", "FFA300"],
  MIA: ["008E97", "FC4C02"], MIN: ["4F2683", "FFC62F"], NE: ["002244", "C60C30"], NO: ["D3BC8D", "101820"], NYG: ["0B2265", "A71930"],
  NYJ: ["125740", "000000"], PHI: ["004C54", "A5ACAF"], PIT: ["FFB612", "101820"], SF: ["AA0000", "B3995D"], SEA: ["002244", "69BE28"],
  TB: ["D50A0A", "34302B"], TEN: ["0C2340", "4B92DB"], WAS: ["5A1414", "FFB612"] };
const NFLV = { LAR: "LA", WSH: "WAS" };                    // ESPN → nflverse abbreviations
const nv = (lg, a) => lg === "nfl" ? (NFLV[a] || a) : a;
// Kalshi's game codes sometimes spell teams differently from ESPN
const KAL = { GS: ["GSW"], NY: ["NYK"], SA: ["SAS"], NO: ["NOP", "NO"], UTAH: ["UTA"], WSH: ["WAS", "WSH"], LAR: ["LA", "LAR"], BKN: ["BKN", "BRK"], PHX: ["PHX", "PHO"] };
const codeHas = (code, ab) => [ab, ...(KAL[ab] || [])].some((a) => String(code || "").toUpperCase().includes(a));

// ---------- fetch with a small cache ----------
const _gc = new Map();
async function cget(url, ttl = 60000) {
  const hit = _gc.get(url);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = fetch(url).then((r) => { if (!r.ok) throw new Error(`ESPN ${r.status}`); return r.json(); });
  _gc.set(url, { t: Date.now(), p });
  p.catch(() => _gc.delete(url));
  return p;
}
async function site(key) {
  const k = "site:" + key, hit = _gc.get(k);
  if (hit && Date.now() - hit.t < 600000) return hit.p;
  const p = rest(`props_site?select=data,updated_at&key=eq.${encodeURIComponent(key)}`).then((r) => r.length ? { ...r[0].data, _at: r[0].updated_at } : null);
  _gc.set(k, { t: Date.now(), p });
  p.catch(() => _gc.delete(k));
  return p;
}

// ---------- colors ----------
const hx = (c, d = "44506A") => "#" + (/^[0-9a-f]{6}$/i.test(c || "") ? c : d);
function lum(h) { const n = parseInt(h.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }
const onc = (h) => lum(h) > .45 ? "#0D1321" : "#FFFFFF";
// a team color that shows up on the current background (dark navy/green teams swap to their alt color in dark mode)
function vis(c1, c2) {
  const dark = document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  const a = hx(c1), b = hx(c2, "FFFFFF");
  if (dark && lum(a) < .06 && lum(b) > .06) return b;
  if (!dark && lum(a) > .7 && lum(b) < .7) return b;
  return a;
}
function tvars(color, alt) { const c = hx(color), a = hx(alt, "FFFFFF"); return `--tc:${c};--to:${onc(c)};--ta:${a};--tcx:${c}`; }
function teamColors(lg, ab, siteTeams) {
  if (lg === "nfl") { const c = NFL_COLORS[nv("nfl", ab)] || []; return [c[0], c[1]]; }
  const t = siteTeams && siteTeams[ab]; return t ? [t.color, t.alt] : [null, null];
}
const chip = (ab, color, alt, cls = "") => `<span class="chip ${cls}" style="${tvars(color, alt)}">${esc(ab)}</span>`;
const badge = (j, color, alt, pos, cls = "") => `<span class="badge ${cls}" style="${tvars(color, alt)}">${esc(j ?? "–")}${pos ? `<small>${esc(pos)}</small>` : ""}</span>`;
const ord = (n) => n == null ? "" : n + (["th", "st", "nd", "rd"][(n % 100 >> 3 ^ 1) && n % 10] || "th");
const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
const tlocal = (iso) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const dlocal = (iso) => new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

// ---------- player index (name → site player) for badges + links ----------
const PIDX = { nba: null, nfl: null };
async function playerIndex(lg) {
  if (PIDX[lg]) return PIDX[lg];
  const d = await site(`${lg}:players`).catch(() => null);
  const idx = {};
  if (d) for (const [id, p] of Object.entries(d)) if (id !== "_at") { const k = nkey(p.n); if (!idx[k] || (p.gp > idx[k].gp)) idx[k] = { ...p, id }; }
  return (PIDX[lg] = idx);
}
const ppLink = (lg, name) => `#/pp/${lg}/${encodeURIComponent(nkey(name))}`;

// ---------- status helpers ----------
function gstatus(comp) {
  const st = comp.status || {}, ty = st.type || {};
  if (ty.state === "in") return `<span class="pill live">${esc(ty.shortDetail || "Live")}</span>`;
  if (ty.state === "post") return `<b>${esc(ty.shortDetail || "Final")}</b>`;
  return `<b>${tlocal(comp.date)}</b>`;
}

// ======================================================================== GAMES LIST
let gamesDay = store.get("props.gamesDay", 0);
async function renderGames() {
  const main = $("#main");
  main.innerHTML = `<div id="gl-nba">${skeleton(3)}</div><div id="gl-nfl"></div>`;
  const d = new Date(); d.setDate(d.getDate() + gamesDay);
  const [nba, nfl, nbaT] = await Promise.allSettled([cget(`${ESPN_API.nba}/scoreboard?dates=${ymd(d)}`), cget(`${ESPN_API.nfl}/scoreboard`), site("nba:teams")]);
  const sec = (lg, title, sub, evs, extra = "") => {
    let h = `<div class="lgsec"><h2>${title}</h2><span class="sub">${sub}</span>${extra}</div>`;
    if (!evs.length) return h + `<div class="card empty"><p>No ${title} games ${lg === "nba" ? (gamesDay ? "tomorrow" : "today") : "this week"}.</p></div>`;
    h += `<div class="gcards">`;
    let lastDay = "";
    for (const ev of evs) {
      const day = dlocal(ev.date);
      if (lg === "nfl" && day !== lastDay) { h += `<div class="dayhd">${day}</div>`; lastDay = day; }
      h += gameCard(lg, ev, nbaT.value);
    }
    return h + `</div>`;
  };
  const dayseg = `<span class="seg" role="group" aria-label="Day"><button data-d="0" aria-pressed="${gamesDay === 0}">Today</button><button data-d="1" aria-pressed="${gamesDay === 1}">Tomorrow</button></span>`;
  $("#gl-nba").innerHTML = nba.status === "fulfilled" ? sec("nba", "NBA", dlocal(d.toISOString()), nba.value.events || [], dayseg) : errorBox(nba.reason);
  $("#gl-nba").querySelectorAll(".seg button").forEach((b) => b.onclick = () => { gamesDay = +b.dataset.d; store.set("props.gamesDay", gamesDay); renderGames(); });
  const nflEv = nfl.status === "fulfilled" ? (nfl.value.events || []).slice().sort((a, b) => new Date(a.date) - new Date(b.date)) : [];
  $("#gl-nfl").innerHTML = nfl.status === "fulfilled" ? sec("nfl", "NFL", `Week ${nfl.value.week?.number ?? ""}`, nflEv) : errorBox(nfl.reason);
}
function gameCard(lg, ev, nbaT) {
  const c = ev.competitions[0], tm = (s) => c.competitors.find((x) => x.homeAway === s);
  const a = tm("away"), h = tm("home"), started = c.status?.type?.state !== "pre";
  const odds = (c.odds || [])[0];
  const row = (t) => {
    const [col, alt] = [t.team.color, t.team.alternateColor];
    const lose = c.status?.type?.state === "post" && !t.winner;
    return `<div class="tm ${lose ? "lose" : ""}">${chip(t.team.abbreviation, col, alt)}<div class="nm">${esc(t.team.shortDisplayName || t.team.name)}<small>${esc((t.records || [])[0]?.summary || "")}</small></div>${started ? `<span class="sc">${esc(t.score ?? "")}</span>` : ""}</div>`;
  };
  const tv = (c.broadcasts || []).flatMap((b) => b.names || [])[0];
  return `<a class="gcard" href="#/g/${lg}/${ev.id}"><div class="stripe"><i style="background:${hx(a.team.color)}"></i><i style="background:${hx(h.team.color)}"></i></div>
    <div class="tms">${row(a)}${row(h)}</div>
    <div class="ft">${gstatus(c)}${tv ? `<span>${esc(tv)}</span>` : ""}${odds?.details ? `<span>${esc(odds.details)}${odds.overUnder ? ` · O/U ${odds.overUnder}` : ""}</span>` : ""}<span class="go">Matchup →</span></div></a>`;
}

// ======================================================================== GAME PAGE
async function renderGame(lg, id) {
  const main = $("#main");
  main.innerHTML = `<a class="back" href="#/games">← All games</a>${skeleton(6)}`;
  let sum;
  try { sum = await cget(`${ESPN_API[lg]}/summary?event=${id}`, 30000); } catch (e) { main.innerHTML = errorBox(e); return; }
  const comp = sum.header.competitions[0];
  const A = comp.competitors.find((x) => x.homeAway === "away"), H = comp.competitors.find((x) => x.homeAway === "home");
  const ab = (t) => t.team.abbreviation, col = (t) => [t.team.color, t.team.alternateColor];
  document.title = `${ab(A)} at ${ab(H)} · Prop Tape`;
  const [teams, dvp, players] = await Promise.all([site(`${lg}:teams`), site(`${lg}:dvp`), site(`${lg}:players`)].map((p) => p.catch(() => null)));
  const st = comp.status?.type || {};
  const live = st.state === "in", pre = st.state === "pre";
  const pc = (sum.pickcenter || [])[0];
  // win probability: live feed when playing, ESPN's predictor before
  let pH = null;
  const wpl = sum.winprobability;
  if (live && wpl && wpl.length) pH = wpl[wpl.length - 1].homeWinPercentage;
  else if (sum.predictor?.homeTeam?.gameProjection) pH = Number(sum.predictor.homeTeam.gameProjection) / 100;
  const side = (t, cls) => `<div class="side ${cls}" style="${tvars(...col(t))}"><div class="ab">${esc(ab(t))}</div><div class="full">${esc(t.team.displayName)}</div><div class="rec">${esc((t.record || [])[0]?.summary || "")}${(t.record || [])[1] ? ` · ${esc(t.record[1].summary)} ${cls === "h" ? "home" : "away"}` : ""}</div></div>`;
  const venue = sum.gameInfo?.venue;
  const tv = (comp.broadcasts || []).map((b) => b.media?.shortName).filter(Boolean)[0];
  let h = `<a class="back" href="#/games">← All games</a>
  <section class="hero"><div class="top">${side(A, "a")}
    <div class="mid">${pre ? `<div class="sc">${tlocal(comp.date)}</div><div class="st">${esc(dlocal(comp.date))}</div>` : `<div class="sc">${esc(A.score ?? 0)} – ${esc(H.score ?? 0)}</div><div class="st">${live ? `<span class="pill live">${esc(st.shortDetail)}</span>` : esc(st.shortDetail || "")}</div>`}
      ${venue ? `<div class="vn">${esc(venue.fullName || "")}${tv ? ` · ${esc(tv)}` : ""}</div>` : ""}</div>
    ${side(H, "h")}</div>
    <div class="strip">${pH != null ? `<div class="wp"><div class="lab"><span>${esc(ab(A))} ${Math.round((1 - pH) * 100)}%</span><span style="color:var(--ink-3);font-weight:600">${live ? "Live win chance" : "ESPN win chance"}</span><span>${esc(ab(H))} ${Math.round(pH * 100)}%</span></div><div class="bar"><i style="width:${(1 - pH) * 100}%;background:${vis(A.team.color, A.team.alternateColor)}"></i><i style="width:${pH * 100}%;background:${vis(H.team.color, H.team.alternateColor)}"></i></div></div>` : ""}
      ${pc ? `<span>Line <b>${esc(pc.details || "—")}</b></span>${pc.overUnder ? `<span>Total <b>${pc.overUnder}</b></span>` : ""}${pc.awayTeamOdds?.moneyLine != null ? `<span>Moneyline <b>${esc(ab(A))} ${fmtML(pc.awayTeamOdds.moneyLine)} / ${esc(ab(H))} ${fmtML(pc.homeTeamOdds?.moneyLine)}</b></span>` : ""}` : ""}
    </div></section>
  <nav class="jump" aria-label="Sections">${lg === "nba" ? `<a href="javascript:void 0" data-to="s-read">Model's read</a><a href="javascript:void 0" data-to="s-watch">Watch list</a>` : ""}<a href="javascript:void 0" data-to="s-props">Props &amp; bets</a><a href="javascript:void 0" data-to="s-match">Matchup</a><a href="javascript:void 0" data-to="s-dvp">Defense vs position</a><a href="javascript:void 0" data-to="s-play">Players</a><a href="javascript:void 0" data-to="s-h2h">Head to head</a><a href="javascript:void 0" data-to="s-form">Form</a><a href="javascript:void 0" data-to="s-inj">Injuries</a></nav>
  ${lg === "nba" ? `<h2 class="sec" id="s-read">The model's read <span>its own forecast for this matchup, before any Kalshi prices</span></h2><div id="g-read">${skeleton(3)}</div>` : ""}
  ${lg === "nba" ? `<h2 class="sec" id="s-watch">The bot's watch list <span>what it's hunting for in this game, and the price that triggers it</span></h2><div id="g-watch">${skeleton(2)}</div>` : ""}
  <h2 class="sec" id="s-props">Props &amp; bets <span>Kalshi prices and what the bot did in this game</span></h2><div id="g-props">${skeleton(2)}</div>
  <h2 class="sec" id="s-match">Matchup <span>season numbers${teams?._at ? `, updated ${ago(teams._at)}` : ""}</span></h2>${matchupCard(lg, A, H, teams)}
  <h2 class="sec" id="s-dvp">Defense vs position <span>what each defense gives up, vs league average</span></h2>${dvpCards(lg, A, H, dvp)}
  <h2 class="sec" id="s-play">Players <span>season averages, last 10 games, tonight's matchup</span></h2>${rosterCards(lg, A, H, players, dvp, sum.injuries)}
  <h2 class="sec" id="s-h2h">Head to head</h2><div id="g-h2h">${seriesCard(lg, sum, A, H)}<div class="card" id="g-h2hp">${skeleton(3)}</div></div>
  <h2 class="sec" id="s-form">Form <span>last five games</span></h2>${formCard(sum, A, H)}
  <h2 class="sec" id="s-inj">Injuries</h2>${injuryCard(sum, A, H)}`;
  main.innerHTML = h;
  // section buttons scroll in place (a "#s-…" link would change the route and bounce back to Games)
  main.querySelectorAll(".jump a").forEach((a) => a.onclick = (e) => {
    e.preventDefault();
    const el = document.getElementById(a.dataset.to);
    if (el) el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  });
  if (lg === "nba") modelRead(comp, A, H, players, dvp, teams, sum, pc).then((x) => { const el = $("#g-read"); if (el) el.innerHTML = x; }).catch((e) => { const el = $("#g-read"); if (el) el.innerHTML = `<div class="card note">Couldn't build the model's read: ${esc(e.message)}</div>`; });
  if (lg === "nba") watchList(comp, A, H).then((x) => { const el = $("#g-watch"); if (el) el.innerHTML = x; }).catch(() => { const el = $("#g-watch"); if (el) el.innerHTML = `<div class="card note">Couldn't load the watch list right now.</div>`; });
  gameProps(lg, comp, A, H).then((x) => { const el = $("#g-props"); if (el) el.innerHTML = x; }).catch((e) => { const el = $("#g-props"); if (el) el.innerHTML = errorBox(e); });
  h2hPlayers(lg, A, H, players).then((x) => { const el = $("#g-h2hp"); if (el) el.innerHTML = x; }).catch(() => { const el = $("#g-h2hp"); if (el) el.innerHTML = `<p class="note">Couldn't load player history right now.</p>`; });
}
const fmtML = (v) => v == null ? "—" : v > 0 ? `+${v}` : `${v}`;

async function gameProps(lg, comp, A, H) {
  const a = A.team.abbreviation, h = H.team.abbreviation;
  const t0 = new Date(new Date(comp.date) - 12 * 3600e3).toISOString(), t1 = new Date(+new Date(comp.date) + 12 * 3600e3).toISOString();
  const since = new Date(Date.now() - 10 * 60000).toISOString();
  const [board, picks] = await Promise.all([
    rest(`props_board?select=*&updated_at=gte.${since}&limit=2000`).catch(() => []),
    rest(`props_pick_results?select=*&ts=gte.${t0}&ts=lte.${t1}&order=ts.desc&limit=1000`).catch(() => []),
  ]);
  const mine = (code) => codeHas(code, a) && codeHas(code, h);
  const rows = board.filter((r) => mine(r.code)).map((r) => ({ ...r, best: Math.max(num(r.edge_yes) ?? -1, num(r.edge_no) ?? -1) }))
    .sort((x, y) => (!!y.flagged_side - !!x.flagged_side) || y.best - x.best).slice(0, 15);
  const ps = picks.filter((p) => mine(p.event_ticker || p.ticker));
  const bets = ps.filter((p) => num(p.stake) > 0);
  let out = "";
  const pnl = bets.reduce((s, p) => s + (num(p.pnl) || 0), 0);
  if (ps.length) out += `<div class="sumrow" style="margin-bottom:12px"><div><b>${bets.length}</b>bets</div><div><b>${ps.length - bets.length}</b>tracked picks</div><div><b class="${pnl >= 0 ? "pos" : "neg"}">${usd(pnl)}</b>settled P&amp;L</div><div><b>${bets.filter((p) => p.result == null).length}</b>still open</div></div>`;
  if (rows.length) out += `<div class="game" style="margin-top:0"><div class="gamehead"><h2>Live board</h2><span class="n">best ${rows.length} edges right now</span></div><ul class="tape">${rows.map(propRow).join("")}</ul></div>`;
  if (bets.length) out += `<div class="game"><div class="gamehead"><h2>The bot's bets</h2></div><ul class="tape">${bets.map(pickRow).join("")}</ul></div>`;
  if (!out) out = `<div class="card empty" style="padding:24px"><p>${comp.status?.type?.state === "pre" ? "Kalshi's live props show up here once the game tips off and the scanner is running." : "No props or bets recorded for this game."}${lg === "nfl" ? ` NFL pregame picks are on the <a href="#/pre">Pregame</a> tab.` : ""}</p></div>`;
  return out;
}

// ---------- team comparison ----------
const CMP = {
  nba: [["pace", "Pace", "possessions / 48", true, 1], ["ortg", "Offense", "pts / 100 poss", true, 1], ["drtg", "Defense", "pts allowed / 100", false, 1],
        ["net", "Net rating", "per 100 poss", true, 1], ["ppg", "Points", "per game", true, 1], ["opp_ppg", "Points allowed", "per game", false, 1]],
  nfl: [["ppg", "Points", "per game", true, 1], ["opp_ppg", "Points allowed", "per game", false, 1], ["pass_ypg", "Passing yards", "per game", true, 0],
        ["rush_ypg", "Rushing yards", "per game", true, 0], ["pass_allowed", "Pass yds allowed", "per game", false, 0], ["rush_allowed", "Rush yds allowed", "per game", false, 0]],
};
function matchupCard(lg, A, H, teams) {
  if (!teams) return `<div class="card note">Season numbers load once the morning data job has run.</div>`;
  const ta = teams[nv(lg, A.team.abbreviation)], th = teams[nv(lg, H.team.abbreviation)];
  if (!ta || !th) return `<div class="card note">No season numbers for one of these teams yet.</div>`;
  let r = `<div class="card"><div class="cmp"><div class="hd">${chip(A.team.abbreviation, A.team.color, A.team.alternateColor)}<span></span>${chip(H.team.abbreviation, H.team.color, H.team.alternateColor)}</div>`;
  for (const [k, lab, sub, hi, dp] of CMP[lg]) {
    const va = num(ta[k]), vh = num(th[k]);
    if (va == null || vh == null) continue;
    const all = Object.values(teams).filter((t) => t && t[k] != null).map((t) => num(t[k]));
    const lo = Math.min(...all), top = Math.max(...all), w = (v) => 12 + 88 * (top === lo ? .5 : (v - lo) / (top - lo));
    const aw = hi ? va >= vh : va <= vh;
    const rk = (t) => t.rank && t.rank[k] ? `<small>${ord(t.rank[k])}</small>` : "";
    r += `<div class="r"><div class="b a ${aw ? "win" : ""}" style="--tc:${vis(A.team.color, A.team.alternateColor)}"><i style="width:${w(va)}%"></i><span>${rk(ta)}${va.toFixed(dp)}</span></div>
      <div class="k">${lab}<small>${sub}</small></div>
      <div class="b ${!aw ? "win" : ""}" style="--tc:${vis(H.team.color, H.team.alternateColor)}"><i style="width:${w(vh)}%"></i><span>${vh.toFixed(dp)}${rk(th)}</span></div></div>`;
  }
  return r + `</div><p class="note">Bar length is where each team sits between the league's lowest and highest. Small number = league rank (1st = best).${lg === "nba" ? " Pace is possessions per 48 minutes — more possessions, more counting stats for everyone." : ""}</p></div>`;
}

// ---------- defense vs position ----------
const DVP_COLS = {
  nba: { pos: { G: "Guards", F: "Forwards", C: "Centers" }, cols: [["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["fg3", "3PM"]] },
  nfl: { pos: { QB: "QBs", RB: "RBs", WR: "WRs", TE: "TEs" }, cols: [["pyds", "Pass yds"], ["ptd", "Pass TD"], ["ryds", "Rush yds"], ["rec", "Catches"], ["recyds", "Rec yds"], ["td", "TDs"]] },
};
function heatColor(x) {
  if (x == null) return "";
  const d = Math.max(-1, Math.min(1, (x - 1) / 0.3));          // ±30% vs league = full color
  const pct = Math.round(Math.abs(d) * 55);
  return `--hc:color-mix(in srgb, var(${d >= 0 ? "--buy" : "--sell"}) ${pct}%, var(--paper))`;
}
function dvpTable(lg, def, label, n) {
  const C = DVP_COLS[lg];
  let t = `<table class="heat"><thead><tr><th>${esc(label)}</th>${C.cols.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>`;
  for (const [p, pl] of Object.entries(C.pos)) {
    const row = def[p] || {};
    t += `<tr><td>${pl}</td>${C.cols.map(([k]) => { const c = row[k]; if (!c) return `<td class="na">·</td>`;
      return `<td style="${heatColor(c.x)}" title="${esc(`${c.v} a game — ${Math.round((c.x - 1) * 100)}% vs league average, ${ord(c.rk)}-most of ${n}`)}"><b>${num(c.v) >= 10 ? num(c.v).toFixed(1) : num(c.v).toFixed(lg === "nfl" ? 2 : 1)}</b><small>${ord(c.rk)}</small></td>`; }).join("")}</tr>`;
  }
  return t + `</tbody></table>`;
}
function dvpCards(lg, A, H, dvp) {
  if (!dvp) return `<div class="card note">Defense-vs-position numbers load once the morning data job has run.</div>`;
  const n = Object.keys(dvp.teams || {}).length;
  const da = dvp.teams[nv(lg, A.team.abbreviation)], dh = dvp.teams[nv(lg, H.team.abbreviation)];
  const one = (def, t, opp) => def ? `<div class="card"><div style="display:flex;gap:10px;align-items:center;margin-bottom:8px">${chip(t.team.abbreviation, t.team.color, t.team.alternateColor)}<b>${esc(t.team.shortDisplayName || t.team.name)} defense</b><span class="note" style="margin:0">— what ${esc(opp.team.abbreviation)} players face</span></div>${dvpTable(lg, def, "Allows to", n)}</div>` : "";
  return `<div class="cols2">${one(dh, H, A)}${one(da, A, H)}</div><div class="legend"><span>Gives up less</span><span class="ramp"></span><span>Gives up more (good for overs)</span><span>· small number = rank, 1st = gives up the most</span></div>`;
}

// ---------- players ----------
const NBA_PRIMARY = (p) => ["pts", "Points"];
function nflPrimary(p) { return p.p === "QB" ? ["pyds", "Pass yds", 2] : p.p === "RB" ? ["ryds", "Rush yds", 4] : ["recyds", "Rec yds", 7]; }
function spark(vals, avg, color) {
  if (!vals.length) return "";
  vals = vals.map((v) => Math.max(0, v));
  const W = 120, H = 30, mx = Math.max(...vals, avg || 0, 1), bw = W / vals.length;
  const bars = vals.map((v, i) => `<rect x="${(i * bw + 1).toFixed(1)}" y="${(H - (v / mx) * (H - 2)).toFixed(1)}" width="${Math.max(2, bw - 2).toFixed(1)}" height="${((v / mx) * (H - 2)).toFixed(1)}" rx="1.5" fill="${v >= avg ? color : "var(--rule)"}"/>`).join("");
  const y = (H - (avg / mx) * (H - 2)).toFixed(1);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="last ${vals.length} games">${bars}<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="var(--ink)" stroke-dasharray="3 2" stroke-width="1"/></svg>`;
}
function matchupPill(lg, p, oppDef, n) {
  if (!oppDef) return "";
  const pos = lg === "nba" ? (/^C/.test(p.p || "") ? "C" : /^(G|PG|SG)/.test(p.p || "") ? "G" : "F") : p.p;
  const k = lg === "nba" ? "pts" : nflPrimary(p)[0];
  const c = oppDef[pos] && oppDef[pos][k];
  if (!c) return "";
  const cls = c.rk <= Math.round(n / 3) ? "soft" : c.rk > n - Math.round(n / 3) ? "tough" : "";
  return `<span class="pill ${cls}" title="${esc(`Opponent allows ${c.v} ${k} a game to ${pos}s (${ord(c.rk)}-most)`)}">${cls === "soft" ? "Soft" : cls === "tough" ? "Tough" : "Avg"} · ${ord(c.rk)}</span>`;
}
function injStatus(injuries, name) {
  for (const t of injuries || []) for (const i of t.injuries || []) if (nkey(i.athlete?.displayName) === nkey(name)) return i.status;
  return null;
}
function rosterCards(lg, A, H, players, dvp, injuries) {
  if (!players) return `<div class="card note">Player numbers load once the morning data job has run.</div>`;
  const n = Object.keys(dvp?.teams || {}).length || 30;
  const one = (t, opp) => {
    const ab = nv(lg, t.team.abbreviation), [c1, c2] = [t.team.color, t.team.alternateColor];
    let list = Object.entries(players).filter(([id, p]) => id !== "_at" && p.t === ab && p.gp >= 2);
    list = lg === "nba" ? list.sort((x, y) => y[1].min - x[1].min).slice(0, 9)
      : list.filter(([, p]) => p.p === "QB" ? p.pyds > 50 : (p.tgt + p.car) >= 2).sort((x, y) => (y[1].p === "QB") - (x[1].p === "QB") || (y[1].tgt + y[1].car) - (x[1].tgt + x[1].car)).slice(0, 8);
    const oppDef = dvp?.teams?.[nv(lg, opp.team.abbreviation)];
    const cards = list.map(([id, p]) => {
      const [k, lab, ix] = lg === "nba" ? ["pts", "PTS", 4] : nflPrimary(p);
      const vals = p.log.slice(-10).map((g) => g[lg === "nba" ? ix : ix]);
      const st = injStatus(injuries, p.n);
      const line = lg === "nba"
        ? `<span><b>${p.pts}</b>PTS</span><span><b>${p.reb}</b>REB</span><span><b>${p.ast}</b>AST</span><span><b>${p.fg3}</b>3PM</span><span><b>${p.min}</b>MIN</span>`
        : p.p === "QB" ? `<span><b>${Math.round(p.pyds)}</b>PASS YDS</span><span><b>${p.ptd}</b>PASS TD</span><span><b>${Math.round(p.ryds)}</b>RUSH YDS</span>`
        : p.p === "RB" ? `<span><b>${p.car}</b>CAR</span><span><b>${Math.round(p.ryds)}</b>RUSH YDS</span><span><b>${p.rec}</b>REC</span><span><b>${Math.round(p.recyds)}</b>REC YDS</span>`
        : `<span><b>${p.tgt}</b>TGT</span><span><b>${p.rec}</b>REC</span><span><b>${Math.round(p.recyds)}</b>REC YDS</span><span><b>${p.td}</b>TD</span>`;
      return `<a class="pcard" href="${ppLink(lg, p.n)}">${badge(p.j, c1, c2, p.p)}<div class="nm">${esc(p.n)}<small>${esc(p.p || "")} · ${p.gp} games${st ? ` · <span class="pill ${/out/i.test(st) ? "out" : "q"}">${esc(st)}</span>` : ""}</small></div>
        <div class="ln">${line}</div><div class="sp">${spark(vals, num(p[k]), vis(c1, c2))}${matchupPill(lg, p, oppDef, n)}</div></a>`;
    }).join("");
    return `<div class="card"><div style="display:flex;gap:10px;align-items:center;margin-bottom:10px">${chip(t.team.abbreviation, c1, c2)}<b>${esc(t.team.displayName)}</b></div><div class="roster">${cards || `<p class="note">No player data yet.</p>`}</div></div>`;
  };
  return `${one(A, H)}${one(H, A)}<p class="note">Bars = last 10 games of ${lg === "nba" ? "points" : "his main stat"}; colored when above his season average (dashed line). Matchup pill = how the other defense ranks against his position.</p>`;
}

// ---------- head to head ----------
function seriesCard(lg, sum, A, H) {
  const ss = (sum.seasonseries || [])[0];
  if (!ss || !(ss.events || []).length) return "";
  const g = ss.events.map((e) => {
    const cs = e.competitors || [], w = cs.find((c) => c.winner);
    const done = e.statusType?.completed;
    return `<div class="g"><span class="d">${new Date(e.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span><span>${cs.map((c) => `${chip(c.team.abbreviation, c.team.abbreviation === A.team.abbreviation ? A.team.color : H.team.color, null, "sm")} <b>${esc(c.score ?? "")}</b>`).join(" &nbsp; ")}</span><span class="note" style="margin:0">${done ? (w ? `${esc(w.team.abbreviation)} won` : "") : "upcoming"}</span></div>`;
  }).join("");
  return `<div class="card"><div style="font-weight:750;margin-bottom:8px">${esc(ss.summary || "Season series")}</div><div class="series">${g}</div></div>`;
}
async function h2hPlayers(lg, A, H, players) {
  if (!players) return `<p class="note">Player history loads once the morning data job has run.</p>`;
  const pickTop = (t) => Object.entries(players).filter(([id, p]) => id !== "_at" && p.t === nv(lg, t.team.abbreviation) && p.gp >= 2)
    .filter(([, p]) => lg === "nba" || (p.p === "QB" ? p.pyds > 120 : p.tgt + p.car >= 3))
    .sort((x, y) => lg === "nba" ? y[1].min - x[1].min : (y[1].tgt + y[1].car + (y[1].p === "QB" ? 30 : 0)) - (x[1].tgt + x[1].car + (x[1].p === "QB" ? 30 : 0))).slice(0, 5);
  const now = new Date(), season = lg === "nba" ? (now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear()) : (now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1);
  const rows = [];
  for (const [t, opp] of [[A, H], [H, A]]) {
    for (const [id, p] of pickTop(t)) {
      const espnId = lg === "nba" ? id : p.espn;
      if (!espnId) continue;
      rows.push(Promise.all([season, season - 1].map((s) => cget(`${ESPN_WEB[lg]}/athletes/${espnId}/gamelog?season=${s}`, 3600e3).catch(() => null)))
        .then((logs) => ({ p, t, opp, games: gamesVs(logs, opp.team.abbreviation) })));
    }
  }
  const res = await Promise.all(rows);
  const cols = lg === "nba" ? [["PTS", "pts"], ["REB", "reb"], ["AST", "ast"], ["3PT", "fg3"]] : null;
  let h = `<div style="font-weight:750;margin-bottom:6px">Key players vs this opponent <span class="note">(this season + last)</span></div><div style="overflow-x:auto"><table class="h2h"><thead><tr><th>Player</th><th>Games</th>`;
  h += lg === "nba" ? cols.map(([l]) => `<th>${l}</th>`).join("") : `<th>Pass yds</th><th>Rush yds</th><th>Rec</th><th>Rec yds</th>`;
  h += `</tr></thead><tbody>`;
  let any = false;
  for (const r of res) {
    const g = r.games;
    const cell = (v, base) => { if (v == null) return "<td>—</td>"; const d = base ? v - base : 0; return `<td>${v.toFixed(1)}${base ? `<small class="${d >= 0 ? "up" : "dn"}">${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(1)} vs avg</small>` : ""}</td>`; };
    if (g.n) any = true;
    h += `<tr><td>${chip(r.t.team.abbreviation, r.t.team.color, r.t.team.alternateColor, "sm")} <a href="${ppLink(lg, r.p.n)}">${esc(r.p.n)}</a></td><td>${g.n || "—"}</td>`;
    if (lg === "nba") h += cols.map(([l, k]) => g.n ? cell(g.avg[l], num(r.p[k])) : "<td>—</td>").join("");
    else h += g.n ? [cell(g.avg.passingYards, r.p.pyds), cell(g.avg.rushingYards, r.p.ryds), cell(g.avg.receptions, r.p.rec), cell(g.avg.receivingYards, r.p.recyds)].join("") : "<td>—</td><td>—</td><td>—</td><td>—</td>";
    h += `</tr>`;
  }
  h += `</tbody></table></div>`;
  return any ? h + `<p class="note">Small samples — a couple of games vs one team is mostly noise. Use it as color, not a reason to bet.</p>` : `<p class="note">None of the key players have faced this opponent in the last two seasons.</p>`;
}
function gamesVs(logs, oppAb) {
  const tot = {}; let n = 0;
  for (const gl of logs) {
    if (!gl || !gl.events) continue;
    const names = gl.names || [], labels = gl.labels || [];
    for (const stp of gl.seasonTypes || []) {
      if (!/regular|post/i.test(stp.displayName || "")) continue;
      for (const cat of stp.categories || []) for (const e of cat.events || []) {
        const ev = gl.events[e.eventId];
        if (!ev || (ev.opponent?.abbreviation !== oppAb)) continue;
        n++;
        (e.stats || []).forEach((v, i) => {
          const key = labels[i] === "3PT" ? "3PT" : (names[i] || labels[i]);
          const x = key === "3PT" ? parseFloat(String(v).split("-")[0]) : parseFloat(v);
          if (!isNaN(x)) { tot[key] = (tot[key] || 0) + x; if (labels[i]) tot["L:" + labels[i]] = (tot["L:" + labels[i]] || 0) + x; }
        });
      }
    }
  }
  const avg = {};
  for (const k in tot) avg[k.replace(/^L:/, "")] = tot[k] / n;
  return { n, avg };
}

// ---------- form + injuries ----------
function formCard(sum, A, H) {
  const lf = sum.lastFiveGames || [];
  if (!lf.length) return `<div class="card note">No recent games listed.</div>`;
  const one = (t) => {
    const f = lf.find((x) => x.team?.abbreviation === t.team.abbreviation);
    if (!f) return "";
    const ev = (f.events || []).slice(0, 5);
    const w = ev.filter((e) => e.gameResult === "W").length;
    return `<div class="card"><div style="display:flex;gap:10px;align-items:center;margin-bottom:10px">${chip(t.team.abbreviation, t.team.color, t.team.alternateColor)}<b>${w}-${ev.length - w} in last ${ev.length}</b></div><div class="form5">${ev.map((e) => `<span class="${esc(e.gameResult || "")}"><span class="r">${esc(e.gameResult || "–")}</span>${esc(e.atVs || "")} ${esc(e.opponent?.abbreviation || "")}<span>${esc(e.score || "")}</span></span>`).join("")}</div></div>`;
  };
  return `<div class="cols2">${one(A)}${one(H)}</div>`;
}
function injuryCard(sum, A, H) {
  const one = (t) => {
    const f = (sum.injuries || []).find((x) => x.team?.abbreviation === t.team.abbreviation);
    const list = (f?.injuries || []);
    return `<div class="card"><div style="display:flex;gap:10px;align-items:center;margin-bottom:6px">${chip(t.team.abbreviation, t.team.color, t.team.alternateColor)}<b>${list.length ? `${list.length} listed` : "No injuries listed"}</b></div>
      ${list.length ? `<ul class="injl">${list.map((i) => `<li>${badge(i.athlete?.jersey, t.team.color, t.team.alternateColor, null)}<div><a href="${ppLink(sum.header?.league?.abbreviation?.toLowerCase() === "nfl" ? "nfl" : "nba", i.athlete?.displayName || "")}" style="text-decoration:none;font-weight:700">${esc(i.athlete?.displayName || "")}</a> <span class="pos">${esc(i.athlete?.position?.abbreviation || "")}</span><div class="note" style="margin:0">${esc(i.details?.type || i.type?.description || "")}${i.details?.returnDate ? ` · return ${esc(i.details.returnDate)}` : ""}</div></div><span class="pill ${/out|ir/i.test(i.status || "") ? "out" : "q"}">${esc(i.status || "")}</span></li>`).join("")}</ul>` : ""}</div>`;
  };
  return `<div class="cols2">${one(A)}${one(H)}</div>`;
}

// ======================================================================== PLAYER PAGE
let ppStat = store.get("props.ppStat", {});
async function renderPP(lg, key) {
  const main = $("#main");
  main.innerHTML = `<a class="back" href="javascript:history.back()">← Back</a>${skeleton(5)}`;
  const [idx, teams, dvp] = await Promise.all([playerIndex(lg), site(`${lg}:teams`).catch(() => null), site(`${lg}:dvp`).catch(() => null)]);
  const p = idx[key];
  if (!p) { main.innerHTML = `<a class="back" href="javascript:history.back()">← Back</a><div class="card empty"><h3>No season data for this player yet</h3><p>He may not have played this season, or the morning data job hasn't run.</p></div>`; return; }
  document.title = `${p.n} · Prop Tape`;
  const [c1, c2] = teamColors(lg, p.t, teams);
  const tiles = lg === "nba"
    ? [["PTS", p.pts], ["REB", p.reb], ["AST", p.ast], ["3PM", p.fg3], ["MIN", p.min], ["Games", `${p.gp}${p.st != null ? `<small style="font-size:12px;font-weight:700"> · ${p.st} starts</small>` : ""}`]]
    : p.p === "QB" ? [["Pass yds", Math.round(p.pyds)], ["Pass TD", p.ptd], ["Rush yds", Math.round(p.ryds)], ["Games", p.gp]]
    : [["Targets", p.tgt], ["Catches", p.rec], ["Rec yds", Math.round(p.recyds)], ["Carries", p.car], ["Rush yds", Math.round(p.ryds)], ["TDs", p.td], ["Games", p.gp]];
  const STATS = lg === "nba" ? [["pts", "Points", 4], ["reb", "Rebounds", 5], ["ast", "Assists", 6], ["fg3", "3PM", 7], ["min", "Minutes", 3]]
    : p.p === "QB" ? [["pyds", "Pass yds", 2], ["ryds", "Rush yds", 4]] : [["recyds", "Rec yds", 7], ["rec", "Catches", 6], ["tgt", "Targets", 5], ["ryds", "Rush yds", 4], ["car", "Carries", 3]];
  let sk = ppStat[lg + p.p] && STATS.find((s) => s[0] === ppStat[lg + p.p]) ? ppStat[lg + p.p] : STATS[0][0];
  const tn = teams && teams[p.t] ? teams[p.t].name || p.t : p.t;
  let h = `<a class="back" href="javascript:history.back()">← Back</a>
    <section class="phero" style="${tvars(c1, c2)}"><div class="in">${badge(p.j, c1, c2, null, "lg")}<div><h1>${esc(p.n)}</h1><div class="meta">${chip(p.t, c2 || c1, c1, "sm")} ${esc(tn)} · ${esc(p.p || "")}${p.j ? ` · #${esc(p.j)}` : ""}</div></div></div>
    <div class="tiles">${tiles.map(([l, v]) => `<div><b>${v ?? "—"}</b>${l}</div>`).join("")}</div></section>
    <h2 class="sec">Game log <span>last ${p.log.length} games · dashed line = season average</span></h2>
    <div class="card"><span class="seg" role="group" aria-label="Stat">${STATS.map(([k, l]) => `<button data-k="${k}" aria-pressed="${k === sk}">${l}</button>`).join("")}</span><div class="glog" id="pp-chart"></div></div>
    <h2 class="sec">Splits <span>from his last ${p.log.length} games</span></h2><div class="card" id="pp-splits"></div>
    <div class="cols2" style="margin-top:14px"><div><h2 class="sec" style="margin-top:18px">By opponent <span>this season + last</span></h2><div class="card" id="pp-opp">${skeleton(3)}</div></div>
    <div><h2 class="sec" style="margin-top:18px">The bot on ${esc(p.n.split(" ").slice(-1)[0])}</h2><div class="card" id="pp-bot">${skeleton(2)}</div></div></div>`;
  main.innerHTML = h;
  const draw = () => {
    const s = STATS.find((x) => x[0] === sk);
    $("#pp-chart").innerHTML = logChart(lg, p, s, vis(c1, c2));
    $("#pp-splits").innerHTML = splitsTable(lg, p, STATS);
  };
  main.querySelectorAll(".seg button").forEach((b) => b.onclick = () => { sk = b.dataset.k; ppStat[lg + p.p] = sk; store.set("props.ppStat", ppStat); main.querySelectorAll(".seg button").forEach((x) => x.setAttribute("aria-pressed", x === b)); draw(); });
  draw();
  ppOpp(lg, p, STATS, c1, c2).then((x) => { const el = $("#pp-opp"); if (el) el.innerHTML = x; }).catch(() => { const el = $("#pp-opp"); if (el) el.innerHTML = `<p class="note">Couldn't load his history right now.</p>`; });
  ppBot(p).then((x) => { const el = $("#pp-bot"); if (el) el.innerHTML = x; }).catch((e) => { const el = $("#pp-bot"); if (el) el.innerHTML = errorBox(e); });
}
function logChart(lg, p, s, color) {
  const [k, lab, ix] = s, L = p.log, vals = L.map((g) => g[ix]);
  const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length), seasonAvg = num(p[k]) ?? avg;
  const W = 720, H = 230, padL = 30, padB = 40, padT = 18, mx = Math.max(...vals, seasonAvg, 1) * 1.12;
  const bw = (W - padL) / Math.max(1, L.length), y = (v) => padT + (H - padT - padB) * (1 - v / mx);
  let g = "";
  for (let t = 0; t <= 4; t++) { const v = mx * t / 4, yy = y(v); g += `<line x1="${padL}" x2="${W}" y1="${yy}" y2="${yy}" stroke="var(--rule)" stroke-width="1"/><text x="${padL - 6}" y="${yy + 4}" text-anchor="end" font-size="11" fill="var(--ink-3)">${Math.round(v)}</text>`; }
  L.forEach((gm, i) => {
    const v = gm[ix], x = padL + i * bw + 3, hgt = (H - padT - padB) * (Math.max(0, v) / mx);
    g += `<rect x="${x}" y="${y(Math.max(0, v))}" width="${Math.max(4, bw - 6)}" height="${Math.max(0, hgt)}" rx="4" fill="${v >= seasonAvg ? color : "var(--ink-3)"}" opacity="${v >= seasonAvg ? 1 : .45}"><title>${lg === "nba" ? gm[0] : "Week " + gm[0]} vs ${gm[1]}: ${v} ${lab}</title></rect>`;
    g += `<text x="${x + (bw - 6) / 2}" y="${y(Math.max(0, v)) - 5}" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--ink)">${v}</text>`;
    g += `<text x="${x + (bw - 6) / 2}" y="${H - padB + 15}" text-anchor="middle" font-size="10.5" fill="var(--ink-2)">${lg === "nba" ? (gm[2] ? "" : "@") : ""}${esc(gm[1])}</text>`;
    g += `<text x="${x + (bw - 6) / 2}" y="${H - padB + 28}" text-anchor="middle" font-size="9.5" fill="var(--ink-3)">${lg === "nba" ? new Date(gm[0] + "T12:00").toLocaleDateString("en-US", { month: "numeric", day: "numeric" }) : "W" + gm[0]}</text>`;
  });
  const ya = y(seasonAvg);
  g += `<line x1="${padL}" x2="${W}" y1="${ya}" y2="${ya}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${W - 2}" y="${ya - 5}" text-anchor="end" font-size="11" font-weight="700" fill="var(--ink)">avg ${seasonAvg.toFixed(1)}</text>`;
  const over = vals.filter((v) => v >= seasonAvg).length;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(lab)} game log">${g}</svg><p class="note">Above his average in ${over} of ${vals.length}. Highest ${Math.max(...vals)}, lowest ${Math.min(...vals)}.</p>`;
}
function splitsTable(lg, p, STATS) {
  const L = p.log;
  const avg = (rows, ix) => rows.length ? (rows.reduce((a, g) => a + g[ix], 0) / rows.length).toFixed(1) : "—";
  const sets = [["Last 5", L.slice(-5)], ["Last 10", L.slice(-10)], [`Last ${L.length}`, L]];
  if (lg === "nba") sets.push(["Home", L.filter((g) => g[2])], ["Away", L.filter((g) => !g[2])]);
  return `<div style="overflow-x:auto"><table class="splits"><thead><tr><th></th><th>G</th>${STATS.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>${sets.map(([l, rows]) => `<tr><td>${l}</td><td>${rows.length}</td>${STATS.map(([, , ix]) => `<td>${avg(rows, ix)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
async function ppOpp(lg, p, STATS, c1, c2) {
  const espnId = lg === "nba" ? p.id : p.espn;
  if (!espnId) return `<p class="note">No ESPN id for him yet.</p>`;
  const now = new Date(), season = lg === "nba" ? (now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear()) : (now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1);
  const logs = await Promise.all([season, season - 1].map((s) => cget(`${ESPN_WEB[lg]}/athletes/${espnId}/gamelog?season=${s}`, 3600e3).catch(() => null)));
  const key = lg === "nba" ? "PTS" : p.p === "QB" ? "passingYards" : p.p === "RB" ? "rushingYards" : "receivingYards";
  const lab = lg === "nba" ? "points" : p.p === "QB" ? "pass yds" : p.p === "RB" ? "rush yds" : "rec yds";
  const by = {};
  for (const gl of logs) {
    if (!gl || !gl.events) continue;
    const names = gl.names || [], labels = gl.labels || [];
    const ix = Math.max(labels.indexOf(key), names.indexOf(key));
    if (ix < 0) continue;
    for (const stp of gl.seasonTypes || []) for (const cat of stp.categories || []) for (const e of cat.events || []) {
      const ev = gl.events[e.eventId], v = parseFloat((e.stats || [])[ix]);
      if (!ev || isNaN(v)) continue;
      const o = ev.opponent?.abbreviation || "?";
      (by[o] = by[o] || []).push(v);
    }
  }
  const rows = Object.entries(by).map(([o, v]) => [o, v.reduce((a, b) => a + b, 0) / v.length, v.length]).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return `<p class="note">No games found.</p>`;
  const all = Object.values(by).flat(), avg = all.reduce((a, b) => a + b, 0) / all.length, mx = Math.max(...rows.map((r) => r[1]), avg) * 1.05;
  return `<div class="oppbars" style="--tc:${vis(c1, c2)}">${rows.slice(0, 30).map(([o, v, n]) => `<div class="o"><b>${esc(o)}</b><div class="t"><i style="width:${(v / mx) * 100}%"></i><s style="left:${(avg / mx) * 100}%"></s></div><div class="v"><b>${v.toFixed(1)}</b> · ${n}g</div></div>`).join("")}</div><p class="note">Average ${lab} vs each team (black tick = his overall ${avg.toFixed(1)}). Few games per team — treat as color.</p>`;
}
async function ppBot(p) {
  const r = await rest(`props_pick_results?select=*&player=eq.${encodeURIComponent(p.n)}&order=ts.desc&limit=1000`);
  const model = `<p class="note"><a href="#/${/^KXNFL/.test((r[0] || {}).series || "") || p.p === "QB" || p.p === "WR" || p.p === "TE" || p.p === "RB" ? "n/" + encodeURIComponent(nkey(p.n)) : "p/" + encodeURIComponent(pkey(p.n))}">The model's view of him — quarter splits, hit rates →</a></p>`;
  if (!r.length) return `<p class="note">The bot hasn't priced a prop on him yet.</p>` + model;
  const bets = r.filter((x) => num(x.stake) > 0), done = bets.filter((x) => x.won != null);
  const w = done.filter((x) => x.won).length, pnl = done.reduce((a, x) => a + (num(x.pnl) || 0), 0);
  const all = r.filter((x) => x.won != null && !(x.adj && x.adj.void)), aw = all.filter((x) => x.won).length;
  const flat = all.reduce((a, x) => a + (num(x.pnl_flat) || 0), 0);
  const bySt = {};
  all.forEach((x) => { const k = statLabel(x.stat), g = bySt[k] || (bySt[k] = { n: 0, w: 0, f: 0 }); g.n++; g.w += x.won ? 1 : 0; g.f += num(x.pnl_flat) || 0; });
  const stl = Object.entries(bySt).sort((a, b) => b[1].n - a[1].n).map(([k, g]) => `<span><b>${esc(k)}</b> ${g.w}-${g.n - g.w} <span class="${g.f >= 0 ? "pos" : "neg"}">${usd(g.f)}</span></span>`).join("");
  return `<div class="sumrow" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div><b>${aw}-${all.length - aw}</b>all picks W-L</div><div><b class="${flat >= 0 ? "pos" : "neg"}">${usd(flat)}</b>at $15 a pick</div><div><b class="${pnl >= 0 ? "pos" : "neg"}">${usd(pnl)}</b>money bets ${w}-${done.length - w}</div></div>
    ${stl ? `<p class="bystat">${stl}</p>` : ""}${all.length && all.length < 20 ? `<p class="note">${all.length} settled picks is a small sample. Treat this as color, not a pattern.</p>` : ""}<ul class="botl">${r.slice(0, 8).map((x) => { const bet = num(x.stake) > 0, res = x.adj && x.adj.void ? ["Voided", ""] : x.result == null ? ["Pending", ""] : x.result === "scalar" ? ["Fair price", ""] : x.won ? [bet ? `Won ${usd(x.pnl)}` : "Would've won", "pos"] : [bet ? `Lost ${usd(x.pnl)}` : "Would've lost", "neg"];
    return `<li><span class="side ${x.side}">${x.side.toUpperCase()}</span><div><b>${x.line}+ ${esc(statLabel(x.stat))}</b><small>${bet ? `Bet $${Math.round(x.stake)}` : "Tracked"} @ ${cents(x.ask)} · model ${pctp(x.model_prob)} · ${new Date(x.ts).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</small></div><span class="${res[1]}">${res[0]}</span></li>`; }).join("")}</ul>${model}`;
}

// ======================================================================== LIVE BOARD: badges + game links
(async () => {
  const [nba, nfl, nbaT] = await Promise.all([playerIndex("nba"), playerIndex("nfl"), site("nba:teams").catch(() => null)]);
  window.__PT_READY = { nba, nfl, nbaT };
})();
function boardBadge(r, name) {
  const R = window.__PT_READY;
  if (!R) return "";
  const lg = isNFL(r) ? "nfl" : "nba", p = R[lg][nkey(name)];
  if (!p) return "";
  const [c1, c2] = teamColors(lg, p.t, R.nbaT);
  return badge(p.j, c1, c2, p.p);
}

// ======================================================================== BANKROLL: where the money comes from
function bankBreakdown(settled) {
  const real = settled.filter((p) => p.result !== "scalar" && !(p.adj && p.adj.void));
  if (real.length < 6) return "";
  const groups = (fn) => { const m = new Map(); for (const p of real) { const k = fn(p); if (k == null) continue; const g = m.get(k) || { n: 0, w: 0, pnl: 0, st: 0 }; g.n++; g.w += p.won ? 1 : 0; g.pnl += num(p.pnl) || 0; g.st += num(p.stake) || 0; m.set(k, g); } return [...m.entries()]; };
  const bars = (title, entries, order) => {
    if (!entries.length) return "";
    if (order) entries.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])); else entries.sort((a, b) => b[1].pnl - a[1].pnl);
    const mx = Math.max(...entries.map(([, g]) => Math.abs(g.pnl)), 1);
    return `<div class="card"><div style="font-weight:800;margin-bottom:4px">${title}</div><div class="dbars">${entries.map(([k, g]) => {
      const w = Math.max(2, (Math.abs(g.pnl) / mx) * 100), lab = `${usd(g.pnl)}`;
      return `<div class="dbar"><div class="lab">${esc(k)}<span>${g.w}–${g.n - g.w} · ${Math.round((g.w / g.n) * 100)}% won</span></div>
        <div class="neg">${g.pnl < 0 ? `<i style="width:${w}%"></i><b>${lab}</b>` : ""}</div><div class="pos">${g.pnl >= 0 ? `<i style="width:${w}%"></i><b>${lab}</b>` : ""}</div></div>`;
    }).join("")}</div></div>`;
  };
  const price = (p) => { const a = num(p.ask); return a < .2 ? "Under 20¢" : a < .4 ? "20–40¢" : a < .6 ? "40–60¢" : a < .8 ? "60–80¢" : "80¢+"; };
  const left = (p) => { const m = num(p.game_min_left), nfl = isNFL(p); const f = m / (nfl ? 60 : 48); return f > .75 ? "1st quarter" : f > .5 ? "2nd quarter" : f > .25 ? "3rd quarter" : "4th quarter"; };
  return `<h2 class="sec">Where the money comes from <span>settled bets, profit after fees</span></h2><div class="cols2">
    ${bars("By stat", groups((p) => `${isNFL(p) ? "NFL" : "NBA"} ${statLabel(p.stat)}`).slice(0, 12))}
    ${bars("By side", groups((p) => p.side === "yes" ? "YES (overs)" : "NO (unders)"))}
    ${bars("By price paid", groups(price), ["Under 20¢", "20–40¢", "40–60¢", "60–80¢", "80¢+"])}
    ${bars("By when we bet", groups(left), ["1st quarter", "2nd quarter", "3rd quarter", "4th quarter"])}
    ${bars("Late-game locks vs model bets", groups((p) => p.adj && p.adj.lock ? "🔒 Locks" : "Model edges"))}
  </div>`;
}

// ======================================================================== REASONS on every pick
// adj.why = [[reason, effect toward YES], …] from the bot's tested reasons; adj.conv = stake multiplier they earned.
function whyHtml(a, side) {
  if (!a || !Array.isArray(a.why) || !a.why.length) return "";
  const sg = side === "no" ? -1 : 1;
  const chips = a.why.map(([txt, e]) => {
    const toward = side ? e * sg : e, cls = toward >= 0.02 ? "pro" : toward <= -0.02 ? "con" : "";
    const pct = `${e >= 0 ? "+" : "−"}${Math.abs(Math.round(e * 100))}%`;
    return `<span class="${cls}" title="${esc(side ? (cls === "pro" ? "Supports this bet" : cls === "con" ? "Works against this bet" : "Too small to count") : "")}">${cls === "pro" ? "▲" : cls === "con" ? "▼" : "•"} ${esc(txt)} <b>${pct}</b></span>`;
  }).join("");
  const c = num(a.conv);
  const conv = c && side ? `<span class="cv ${c > 1 ? "pro" : c < 1 ? "con" : ""}">${c > 1 ? "Conviction" : c < 1 ? "Reasons disagree" : "Mixed reasons"} · ${c.toFixed(2).replace(/0$/, "")}× stake</span>` : "";
  return `<div class="why">${conv}${chips}</div>`;
}

// ======================================================================== POST-MORTEMS
// Settled money bets get a short "why it won / lost" from postmortem.py on the Mac. Rows that carry data-pm get it
// filled in wherever they appear (Picks, Bankroll, player pages).
const _pmSeen = new Set();
async function attachPostmortems() {
  const els = [...document.querySelectorAll("li[data-pm]:not([data-pmd])")];
  if (!els.length) return;
  els.forEach((e) => e.setAttribute("data-pmd", "1"));
  const keys = [...new Set(els.map((e) => e.dataset.pm))].filter((k) => !_pmSeen.has(k));
  const tks = [...new Set(keys.map((k) => k.split("|")[0]))];
  const got = new Map();
  for (let i = 0; i < tks.length; i += 80) {
    const part = tks.slice(i, i + 80).map((t) => `"${encodeURIComponent(t)}"`).join(",");
    try { (await rest(`props_postmortems?select=ticker,side,summary,tags,clv&ticker=in.(${part})`)).forEach((r) => got.set(r.ticker + "|" + r.side, r)); } catch {}
  }
  for (const e of els) {
    const r = got.get(e.dataset.pm);
    if (!r) continue;
    const where = e.querySelector(".sit") || e;
    where.insertAdjacentHTML("beforeend", pmHtml(r));
  }
}
const PM_GOOD = new Set(["market agreed", "as planned", "got hot", "minutes long", "big finish"]);
const PM_BAD = new Set(["minutes short", "left game", "went cold", "volume short", "production short", "market disagreed", "script flipped", "blowout", "foul trouble"]);
function pmHtml(r) {
  const tags = (r.tags || []).map((t) => `<span class="${PM_GOOD.has(t) ? "pro" : PM_BAD.has(t) ? "con" : ""}">${esc(t)}</span>`).join("");
  return `<div class="pm"><b>Post-mortem</b> ${esc(r.summary)}${tags ? `<div class="why">${tags}</div>` : ""}</div>`;
}
new MutationObserver(() => { clearTimeout(window.__pmT); window.__pmT = setTimeout(attachPostmortems, 150); })
  .observe(document.getElementById("main"), { childList: true, subtree: true });

// Model report: which outcomes keep repeating, and does Kalshi's price move our way after we bet?
async function fillLessons() {
  const el = $("#lessons");
  if (!el) return;
  site("review").then((r) => {     // weekly learning loop (weekly_review.py on the Mac, Mondays)
    if (!r || !$("#lessons-h")) return;
    const ch = r.changes || [], notes = r.notes || [];
    $("#lessons-h").insertAdjacentHTML("beforebegin", `<h2 class="sec">This week's review <span>what the bot re-learned ${r.ran ? "· " + ago(r.ran) : ""}</span></h2>
      <div class="card">${ch.length ? `<ul class="rvl">${ch.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : `<p style="margin:0">No changes — not enough new evidence to move anything.</p>`}
      ${notes.length ? `<p class="note">${notes.map(esc).join(" · ")}</p>` : ""}
      ${r.postmortems && r.postmortems.avg_clv_c != null ? `<p class="note">Closing-line value over the window: <b>${r.postmortems.avg_clv_c >= 0 ? "+" : ""}${r.postmortems.avg_clv_c}¢</b> per bet.</p>` : ""}
      <p class="note">Every Monday the bot refits its edge calibration and Kalshi's leans from its own record. A number only moves with enough evidence, at most halfway per week, inside fixed limits — and every change is logged so it can be undone.</p></div>`);
  }).catch(() => {});
  try {
    const [pms, picks] = await Promise.all([rest("props_postmortems?select=ticker,side,tags,clv&limit=3000"),
      rest("props_pick_results?select=ticker,side,pnl,won,stake,ask&stake=gt.0&result=not.is.null&limit=3000")]);
    const P = new Map(picks.map((p) => [p.ticker + "|" + p.side, p]));
    const rows = pms.map((m) => ({ ...m, p: P.get(m.ticker + "|" + m.side) })).filter((m) => m.p);
    if (rows.length < 5) { el.innerHTML = `<div class="card note">Post-mortems start with bets settled from now on (older ones are backfilled with what's on record). Check back after a night or two.</div>`; return; }
    const by = new Map();
    for (const r of rows) for (const t of (r.tags || []).length ? r.tags : [r.p.won ? "won, nothing notable" : "lost, no cause on record"]) {
      const g = by.get(t) || { n: 0, w: 0, pnl: 0 }; g.n++; g.w += r.p.won ? 1 : 0; g.pnl += num(r.p.pnl) || 0; by.set(t, g);
    }
    const list = [...by.entries()].sort((a, b) => b[1].n - a[1].n);
    const mx = Math.max(...list.map(([, g]) => Math.abs(g.pnl)), 1);
    const clvs = rows.filter((r) => r.clv != null).map((r) => num(r.clv));
    const avgClv = clvs.length ? clvs.reduce((a, b) => a + b, 0) / clvs.length : null;
    const pos = clvs.filter((c) => c > 0).length;
    el.innerHTML = `<div class="cols2"><div class="card"><div style="font-weight:800;margin-bottom:4px">What happened, by cause</div><div class="dbars">${list.map(([k, g]) => {
        const w = Math.max(2, Math.abs(g.pnl) / mx * 100);
        return `<div class="dbar"><div class="lab">${esc(k)}<span>${g.n} bets · ${g.w}–${g.n - g.w}</span></div><div class="neg">${g.pnl < 0 ? `<i style="width:${w}%"></i><b>${usd(g.pnl)}</b>` : ""}</div><div class="pos">${g.pnl >= 0 ? `<i style="width:${w}%"></i><b>${usd(g.pnl)}</b>` : ""}</div></div>`;
      }).join("")}</div><p class="note">A bet can have several causes. Patterns that repeat across many bets are what recalibration acts on — one result is mostly luck.</p></div>
      <div class="card"><div style="font-weight:800;margin-bottom:8px">Did the market agree with us?</div>
        ${avgClv == null ? `<p class="note">Not enough price history yet.</p>` : `<div class="sumrow" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div><b class="${avgClv >= 0 ? "pos" : "neg"}">${avgClv >= 0 ? "+" : "−"}${Math.abs(avgClv * 100).toFixed(1)}¢</b>avg price move our way, ~10 min after betting</div><div><b>${Math.round(pos / clvs.length * 100)}%</b>of ${clvs.length} bets moved our way</div></div>
        <p class="note">Closing-line value: when Kalshi's price for our side rises after we bet, the bet was good even if it lost. Over many bets, positive = real edge; negative = we're buying what the market is about to mark down.</p>`}</div></div>`;
  } catch (e) { el.innerHTML = errorBox(e); }
}


// ======================================================================== WATCH LIST (game page, NBA)
// Built on the Mac by watchlist.py before tip: the bot's live model run on likely in-game situations. Each trigger is the
// highest price at which the bot would take that side if the situation happens (every other betting rule still applies).
async function watchList(comp, A, H) {
  const a = A.team.abbreviation, h = H.team.abbreviation;
  const W = await site("watch").catch(() => null);
  const code = W && Object.keys(W).find((k) => !k.startsWith("_") && codeHas(k, a) && codeHas(k, h));
  const g = code && W[code];
  const pre = comp.status?.type?.state === "pre";
  if (!g || !(g.items || []).length) return `<div class="card note">${pre ? "The watch list is built on game day once Kalshi lists this game's player props and the scanner is running. Check back a few hours before tip-off." : "No watch list was built for this game."}</div>`;
  const tks = g.items.map((i) => i.ticker);
  const since = new Date(Date.now() - 10 * 60000).toISOString();
  const [board, picks] = await Promise.all([
    pre ? [] : rest(`props_board?select=ticker,yes_ask,no_ask,current&ticker=in.(${tks.map((t) => `"${t}"`).join(",")})&updated_at=gte.${since}`).catch(() => []),
    rest(`props_pick_results?select=ticker,side,ask,stake,won,result&ticker=in.(${tks.map((t) => `"${t}"`).join(",")})`).catch(() => []),
  ]);
  const B = new Map(board.map((b) => [b.ticker, b])), P = new Map(picks.map((p) => [p.ticker + "|" + p.side, p]));
  const scen = { hot: "Hot first half", cold: "Cold first half", fouls: "Foul trouble", anytime: "Any time" };
  const rows = g.items.map((it) => {
    const pk = P.get(it.ticker + "|" + it.side), b = B.get(it.ticker);
    const ask = b ? num(it.side === "yes" ? b.yes_ask : b.no_ask) : null;
    let st = "";
    if (pk) st = `<span class="wst took">${num(pk.stake) > 0 ? `Bet $${Math.round(pk.stake)}` : "Tracked"} at ${cents(pk.ask)}${pk.won != null ? (pk.won ? " · won" : " · lost") : ""}</span>`;
    else if (ask != null) st = ask <= it.max ? `<span class="wst hot">In range now: ${cents(ask)}</span>` : `<span class="wst">Now ${cents(ask)}</span>`;
    return `<li><span class="side ${it.side}">${it.side.toUpperCase()}</span>
      <div><b>${esc(it.player)} ${it.side === "yes" ? `${it.line}+` : `under ${it.line}`} ${esc(it.word || statLabel(it.stat))}</b>
        <small>${scen[it.scenario] || ""}: if he has ${esc(it.cond)}, the bot takes ${it.side.toUpperCase()} at ${cents(it.max)} or less. Model ${pctp(it.p)}, pregame price ${cents(it.side === "yes" ? it.now : 1 - it.now)}</small></div>
      <div class="wr"><b>≤${cents(it.max)}</b>${st}</div></li>`;
  }).join("");
  return `<div class="card"><ul class="watch">${rows}</ul>
    <p class="note">Before tip-off the bot's numbers sit close to Kalshi's, so it doesn't bet early. Its bets come from what happens in the game. This list runs its live model on likely situations and shows the price where each becomes a bet. All its other rules still apply in the moment (fresh data, enough contracts offered, per-game limits). Built ${ago(g.built)}.</p></div>`;
}

// ======================================================================== BY PLAYER (Model report)
// Every settled pick grouped by player. Flat-$15 results so tracked picks count too. Dec 13 test: players' early records
// didn't predict their later ones (best early → −15¢ a bet later, worst → +9.5¢), so this is for spotting problems,
// not for sizing bets.
let plbAll = false;
async function fillPlayers() {
  const el = $("#plb");
  if (!el) return;
  try {
    const rows = await rest("props_pick_results?select=player,series,won,pnl_flat,stake,pnl,v:adj->void&result=in.(yes,no)&limit=20000");
    const by = new Map();
    for (const r of rows) {
      if (r.v || r.won == null || !r.player) continue;
      const g = by.get(r.player) || { n: 0, w: 0, flat: 0, bets: 0, pnl: 0, nfl: /^KXNFL/.test(r.series || "") };
      g.n++; g.w += r.won ? 1 : 0; g.flat += num(r.pnl_flat) || 0;
      if (num(r.stake) > 0) { g.bets++; g.pnl += num(r.pnl) || 0; }
      by.set(r.player, g);
    }
    const list = [...by.entries()].filter(([, g]) => g.n >= 8).sort((a, b) => b[1].flat - a[1].flat);
    if (list.length < 6) { el.innerHTML = `<div class="card note">Players show up here once they have 8+ settled picks.</div>`; return; }
    const show = plbAll ? list : [...list.slice(0, 8), null, ...list.slice(-8)];
    const mx = Math.max(...list.map(([, g]) => Math.abs(g.flat)), 1);
    const row = (e) => {
      if (!e) return `<li class="gap" aria-hidden="true"></li>`;
      const [name, g] = e, w = Math.abs(g.flat) / mx * 50;
      return `<li><a href="${ppLink(g.nfl ? "nfl" : "nba", name)}">${esc(name)}</a>
        <span class="track"><i class="${g.flat >= 0 ? "up" : "dn"}" style="${g.flat >= 0 ? "left:50%" : `left:${50 - w}%`};width:${w}%"></i></span>
        <span class="v"><b class="${g.flat >= 0 ? "pos" : "neg"}">${usd(g.flat)}</b> ${g.w}-${g.n - g.w}</span></li>`;
    };
    el.innerHTML = `<div class="card"><ul class="plb">${show.map(row).join("")}</ul>
      <p class="note">Every settled pick at $15 each, money bets and tracked picks alike. Players with 8+ picks: ${list.length}. ${plbAll ? "" : "Showing the best 8 and worst 8."}
      <button class="linkbtn" id="plbMore">${plbAll ? "Show best and worst only" : "Show all players"}</button></p>
      <p class="note">A player's record is mostly luck at these sample sizes. When we split each player's picks into earlier and later halves, the best early players lost money later and the worst ones made money, so the bot doesn't size bets by player. Use this to spot players the model keeps misreading, then check their post-mortems.</p></div>`;
    $("#plbMore").onclick = () => { plbAll = !plbAll; fillPlayers(); };
  } catch (e) { el.innerHTML = `<div class="card note">Couldn't load player records. ${esc(e.message)}</div>`; }
}


// ======================================================================== THE MODEL'S READ (game page, NBA)
// Pregame projections from the site's own data: per-minute rates (season 70% / last 10 games 30%) × minutes (last 10)
// × how the opponent defends his position (betas validated on play-by-play: rebounds and assists move with matchup,
// points barely, threes not at all). Odds of clearing a line come from how actual results spread around projections
// across ~26,000 player-games (2025-26 and 2026-27).
// Tested Dec 14 on 2,837 settled Kalshi props: on its own the model is LESS accurate than Kalshi's pregame price
// (Brier .178 vs .167). Unders it liked lost; overs it liked by 10+ points ran +7¢ (66 props), 15+ points +30¢ (24),
// too few to trust yet. So these are leans, shown with Kalshi's price when the Mac has it, not bets.
const PROJ_CURVES = {"pts":{"edges":[3.15,4.62,5.92,7.13,8.41,9.68,11.16,12.74,14.66,17.32,21.23],"q":[[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.559,0.683,0.766,0.885,0.963,1.034,1.124,1.27,1.359,1.504,1.627,1.748,1.915,2.05,2.282,2.541,2.724,2.997,3.327,3.717,4.253,4.885,5.787,7.275,27.288],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.433,0.46,0.483,0.512,0.55,0.608,0.673,0.746,0.802,0.887,0.941,1.032,1.118,1.198,1.3,1.372,1.466,1.561,1.652,1.769,1.87,2.002,2.153,2.316,2.522,2.81,3.117,3.59,4.395,9.488],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.194,0.354,0.375,0.391,0.414,0.511,0.547,0.588,0.646,0.725,0.773,0.833,0.872,0.946,1.014,1.042,1.076,1.136,1.201,1.256,1.353,1.425,1.495,1.59,1.691,1.783,1.885,2.015,2.178,2.347,2.526,2.827,3.318,7.225],[0.0,0.0,0.0,0.0,0.0,0.164,0.293,0.311,0.327,0.431,0.455,0.484,0.575,0.613,0.65,0.709,0.748,0.789,0.833,0.878,0.936,0.988,1.017,1.098,1.152,1.199,1.273,1.319,1.376,1.435,1.507,1.586,1.665,1.766,1.869,1.974,2.114,2.312,2.581,2.957,5.657],[0.0,0.0,0.0,0.125,0.249,0.261,0.275,0.374,0.402,0.482,0.512,0.547,0.613,0.641,0.672,0.727,0.774,0.827,0.874,0.927,0.968,1.001,1.058,1.102,1.153,1.21,1.255,1.319,1.362,1.433,1.49,1.551,1.621,1.68,1.763,1.872,1.989,2.125,2.353,2.721,4.779],[0.0,0.0,0.0,0.217,0.228,0.315,0.336,0.416,0.443,0.518,0.552,0.587,0.643,0.679,0.71,0.762,0.804,0.849,0.89,0.932,0.955,0.997,1.04,1.067,1.131,1.165,1.222,1.264,1.312,1.364,1.406,1.479,1.551,1.63,1.692,1.775,1.929,2.081,2.231,2.48,5.255],[0.0,0.0,0.194,0.205,0.293,0.369,0.396,0.459,0.491,0.544,0.578,0.613,0.659,0.71,0.744,0.774,0.802,0.826,0.869,0.908,0.929,0.978,1.011,1.05,1.099,1.13,1.174,1.21,1.267,1.306,1.358,1.411,1.467,1.534,1.599,1.672,1.751,1.882,2.034,2.288,3.391],[0.0,0.164,0.239,0.267,0.352,0.417,0.48,0.512,0.557,0.59,0.63,0.672,0.71,0.745,0.791,0.811,0.849,0.88,0.903,0.949,0.97,1.002,1.037,1.064,1.103,1.138,1.181,1.215,1.243,1.286,1.34,1.389,1.44,1.497,1.553,1.611,1.697,1.788,1.902,2.143,3.256],[0.0,0.151,0.278,0.345,0.389,0.449,0.493,0.539,0.579,0.621,0.669,0.703,0.752,0.776,0.806,0.833,0.86,0.894,0.926,0.954,0.981,1.01,1.033,1.063,1.091,1.13,1.167,1.195,1.232,1.271,1.309,1.364,1.399,1.446,1.489,1.56,1.634,1.731,1.835,2.025,2.953],[0.0,0.185,0.299,0.366,0.407,0.475,0.53,0.578,0.604,0.643,0.672,0.705,0.732,0.757,0.795,0.82,0.856,0.882,0.914,0.941,0.963,0.989,1.016,1.047,1.075,1.105,1.143,1.169,1.208,1.246,1.283,1.318,1.353,1.403,1.442,1.492,1.577,1.673,1.788,1.984,3.274],[0.0,0.268,0.349,0.437,0.499,0.551,0.591,0.625,0.662,0.689,0.72,0.737,0.767,0.797,0.819,0.842,0.866,0.897,0.912,0.942,0.966,0.99,1.013,1.037,1.064,1.09,1.121,1.148,1.179,1.211,1.242,1.279,1.315,1.349,1.385,1.44,1.499,1.567,1.683,1.849,4.056],[0.0,0.266,0.402,0.476,0.537,0.592,0.638,0.668,0.704,0.727,0.748,0.773,0.8,0.823,0.84,0.858,0.879,0.897,0.917,0.935,0.954,0.974,0.993,1.015,1.035,1.052,1.071,1.096,1.114,1.139,1.171,1.201,1.23,1.258,1.28,1.319,1.379,1.425,1.499,1.63,2.325]]},"reb":{"edges":[1.44,1.99,2.44,2.86,3.27,3.7,4.18,4.72,5.35,6.23,7.73],"q":[[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.706,0.749,0.798,0.843,0.901,0.997,1.126,1.257,1.391,1.465,1.543,1.646,1.78,1.969,2.132,2.264,2.396,2.587,2.829,3.056,3.412,3.765,4.255,4.957,6.324,30.203],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.503,0.513,0.527,0.544,0.558,0.571,0.583,0.6,0.617,0.639,0.666,1.016,1.046,1.084,1.122,1.163,1.203,1.26,1.33,1.537,1.626,1.708,1.804,1.906,2.046,2.175,2.363,2.637,2.926,3.279,3.807,7.489],[0.0,0.0,0.0,0.0,0.0,0.0,0.411,0.419,0.428,0.437,0.449,0.459,0.47,0.481,0.494,0.822,0.839,0.858,0.875,0.892,0.911,0.937,0.958,0.984,1.232,1.26,1.292,1.329,1.374,1.44,1.475,1.657,1.731,1.822,1.932,2.104,2.259,2.485,2.818,3.337,6.989],[0.0,0.0,0.0,0.0,0.0,0.356,0.364,0.372,0.382,0.39,0.398,0.406,0.703,0.715,0.727,0.738,0.753,0.768,0.786,0.8,0.817,1.068,1.091,1.113,1.137,1.159,1.188,1.216,1.417,1.466,1.511,1.555,1.606,1.776,1.847,1.953,2.13,2.327,2.574,3.048,5.762],[0.0,0.0,0.0,0.0,0.31,0.316,0.323,0.33,0.339,0.346,0.616,0.626,0.635,0.646,0.656,0.668,0.679,0.691,0.923,0.941,0.959,0.978,0.997,1.015,1.032,1.225,1.251,1.276,1.315,1.346,1.388,1.564,1.616,1.666,1.73,1.896,2.023,2.185,2.353,2.715,5.412],[0.0,0.0,0.0,0.273,0.279,0.287,0.295,0.301,0.542,0.552,0.562,0.572,0.579,0.588,0.6,0.611,0.821,0.837,0.851,0.866,0.882,0.896,0.913,1.097,1.116,1.134,1.158,1.182,1.217,1.378,1.416,1.458,1.498,1.65,1.716,1.795,1.938,2.041,2.256,2.596,4.961],[0.0,0.0,0.241,0.248,0.256,0.262,0.479,0.489,0.499,0.508,0.519,0.529,0.536,0.725,0.739,0.748,0.761,0.774,0.788,0.803,0.965,0.982,1.001,1.019,1.039,1.061,1.201,1.226,1.255,1.284,1.314,1.348,1.482,1.521,1.589,1.707,1.798,1.955,2.096,2.396,4.171],[0.0,0.0,0.218,0.227,0.236,0.431,0.445,0.457,0.466,0.478,0.646,0.658,0.675,0.69,0.702,0.713,0.855,0.873,0.889,0.902,0.921,0.939,1.049,1.08,1.101,1.124,1.149,1.177,1.277,1.316,1.342,1.386,1.42,1.521,1.589,1.665,1.773,1.886,2.089,2.326,3.623],[0.0,0.191,0.201,0.212,0.386,0.398,0.406,0.415,0.565,0.577,0.592,0.606,0.617,0.633,0.764,0.781,0.8,0.817,0.832,0.934,0.956,0.98,1.004,1.025,1.045,1.131,1.156,1.187,1.214,1.242,1.31,1.355,1.396,1.44,1.523,1.59,1.668,1.795,1.965,2.169,3.378],[0.0,0.168,0.184,0.341,0.359,0.372,0.502,0.52,0.544,0.644,0.667,0.685,0.702,0.717,0.732,0.747,0.831,0.856,0.875,0.901,0.92,0.97,1.003,1.028,1.048,1.073,1.099,1.139,1.192,1.238,1.287,1.315,1.377,1.431,1.468,1.522,1.632,1.721,1.875,2.159,3.356],[0.0,0.153,0.29,0.32,0.422,0.451,0.479,0.555,0.584,0.611,0.641,0.684,0.711,0.742,0.778,0.796,0.825,0.864,0.898,0.923,0.943,0.96,1.0,1.037,1.06,1.086,1.113,1.162,1.192,1.218,1.245,1.284,1.35,1.393,1.438,1.496,1.58,1.665,1.75,1.995,3.188],[0.0,0.256,0.37,0.451,0.484,0.519,0.572,0.605,0.628,0.663,0.692,0.721,0.748,0.768,0.794,0.826,0.858,0.885,0.91,0.94,0.966,0.987,1.008,1.031,1.059,1.085,1.107,1.129,1.153,1.183,1.224,1.252,1.289,1.326,1.374,1.424,1.479,1.534,1.631,1.782,3.16]]},"ast":{"edges":[0.56,0.85,1.14,1.39,1.66,1.96,2.35,2.82,3.39,4.21,5.59],"q":[[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.812,1.934,2.043,2.16,2.357,2.677,3.098,3.333,3.333,3.333,3.834,4.413,5.746,6.667,8.077,16.667],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.204,1.249,1.282,1.318,1.351,1.395,1.452,1.504,1.556,1.614,1.68,1.76,2.445,2.606,2.813,3.083,3.374,3.719,4.27,5.121,10.799],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.887,0.906,0.928,0.947,0.968,0.99,1.014,1.036,1.061,1.096,1.127,1.161,1.794,1.853,1.916,2.0,2.077,2.17,2.282,2.744,2.969,3.306,3.679,4.301,8.955],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.724,0.733,0.744,0.76,0.771,0.784,0.797,0.81,0.823,0.835,0.852,0.871,1.455,1.488,1.527,1.567,1.599,1.643,1.681,1.72,2.176,2.263,2.359,2.47,2.614,3.082,3.786,7.015],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.605,0.615,0.626,0.637,0.647,0.656,0.664,0.674,0.685,0.694,0.706,0.715,1.218,1.238,1.261,1.288,1.314,1.346,1.377,1.4,1.436,1.855,1.921,1.99,2.076,2.15,2.571,2.801,3.431,7.062],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.516,0.524,0.532,0.541,0.548,0.558,0.57,0.579,0.588,0.597,1.022,1.04,1.057,1.083,1.105,1.129,1.149,1.166,1.183,1.203,1.557,1.603,1.64,1.691,1.743,1.777,2.084,2.209,2.322,2.634,2.999,6.95],[0.0,0.0,0.0,0.0,0.0,0.0,0.426,0.435,0.444,0.452,0.459,0.469,0.478,0.485,0.495,0.504,0.855,0.873,0.894,0.908,0.925,0.944,0.96,0.978,0.995,1.014,1.295,1.325,1.364,1.4,1.432,1.47,1.512,1.742,1.808,1.886,1.98,2.191,2.412,2.817,7.406],[0.0,0.0,0.0,0.0,0.0,0.363,0.37,0.379,0.387,0.396,0.405,0.413,0.422,0.721,0.737,0.752,0.765,0.783,0.8,0.816,0.833,0.849,1.091,1.117,1.146,1.17,1.205,1.231,1.257,1.43,1.481,1.525,1.567,1.617,1.688,1.861,1.971,2.14,2.347,2.669,4.846],[0.0,0.0,0.0,0.297,0.306,0.315,0.329,0.34,0.349,0.596,0.606,0.622,0.635,0.649,0.664,0.678,0.692,0.886,0.905,0.924,0.95,0.967,0.989,1.015,1.042,1.187,1.217,1.251,1.295,1.329,1.372,1.484,1.546,1.603,1.682,1.78,1.901,2.07,2.275,2.517,4.936],[0.0,0.0,0.238,0.256,0.267,0.278,0.291,0.491,0.508,0.524,0.544,0.565,0.58,0.72,0.742,0.775,0.795,0.817,0.841,0.866,0.885,0.984,1.016,1.046,1.08,1.113,1.145,1.191,1.244,1.295,1.344,1.408,1.449,1.506,1.599,1.689,1.784,1.946,2.131,2.355,4.386],[0.0,0.193,0.221,0.366,0.396,0.424,0.454,0.484,0.562,0.597,0.633,0.662,0.693,0.722,0.75,0.782,0.819,0.859,0.894,0.918,0.936,0.962,1.002,1.049,1.09,1.123,1.151,1.186,1.255,1.294,1.335,1.374,1.415,1.488,1.544,1.607,1.67,1.765,1.887,2.184,3.967],[0.0,0.17,0.313,0.374,0.456,0.497,0.527,0.571,0.614,0.638,0.667,0.691,0.71,0.747,0.776,0.807,0.831,0.857,0.882,0.903,0.933,0.967,0.997,1.022,1.06,1.082,1.111,1.139,1.177,1.214,1.242,1.278,1.318,1.359,1.413,1.469,1.547,1.612,1.747,1.945,3.926]]},"fg3":{"edges":[0.04,0.31,0.53,0.75,0.96,1.15,1.36,1.6,1.87,2.2,2.67],"q":[[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,20.0],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,3.333,3.333,3.333,3.333,3.333,3.333,6.667,6.667,16.225],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.956,2.0,2.084,2.184,2.261,2.403,2.541,2.686,2.936,3.162,4.135,4.768,5.736,6.976,13.896],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.335,1.37,1.428,1.466,1.501,1.551,1.6,1.644,1.686,1.752,1.808,2.674,2.857,3.009,3.274,3.565,4.078,5.281,9.023],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.053,1.076,1.092,1.112,1.125,1.143,1.162,1.184,1.213,1.245,1.275,1.314,2.108,2.185,2.248,2.308,2.419,2.525,2.652,3.386,3.663,4.488,10.0],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.874,0.886,0.896,0.906,0.916,0.929,0.94,0.954,0.967,0.986,0.999,1.005,1.026,1.751,1.798,1.821,1.883,1.931,1.99,2.026,2.651,2.758,2.956,3.098,3.95,9.55],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.744,0.75,0.76,0.769,0.779,0.792,0.802,0.813,0.826,0.837,0.851,0.863,1.487,1.515,1.539,1.568,1.6,1.634,1.667,1.709,2.224,2.316,2.436,2.524,3.035,3.445,8.073],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.631,0.643,0.652,0.661,0.669,0.676,0.685,0.695,0.706,0.714,0.723,0.732,1.264,1.289,1.314,1.337,1.366,1.396,1.429,1.455,1.892,1.95,2.023,2.109,2.182,2.636,2.814,3.332,6.999],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.537,0.544,0.55,0.557,0.563,0.571,0.58,0.588,0.597,0.604,0.612,0.619,1.081,1.094,1.111,1.127,1.143,1.163,1.182,1.202,1.225,1.246,1.641,1.687,1.733,1.787,1.841,2.18,2.309,2.449,2.945,4.766],[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.457,0.468,0.474,0.482,0.49,0.499,0.505,0.514,0.522,0.528,0.533,0.92,0.938,0.953,0.971,0.99,1.003,1.027,1.043,1.059,1.369,1.399,1.429,1.476,1.506,1.537,1.579,1.856,1.944,2.026,2.119,2.404,2.636,4.258],[0.0,0.0,0.0,0.0,0.0,0.38,0.389,0.4,0.406,0.417,0.425,0.434,0.443,0.449,0.756,0.773,0.789,0.803,0.82,0.834,0.852,0.869,0.887,0.9,1.129,1.159,1.199,1.227,1.258,1.294,1.333,1.511,1.575,1.636,1.712,1.773,1.936,2.105,2.259,2.614,4.019],[0.0,0.0,0.0,0.0,0.282,0.305,0.325,0.34,0.352,0.363,0.375,0.545,0.593,0.619,0.647,0.67,0.693,0.714,0.731,0.75,0.857,0.908,0.961,0.998,1.024,1.058,1.081,1.11,1.17,1.241,1.295,1.345,1.392,1.437,1.481,1.572,1.688,1.82,1.945,2.186,4.07]]}};
const PROJ_BETA = { pts: 0.078, reb: 0.204, ast: 0.265, fg3: 0 };
const PROJ_IX = { pts: 4, reb: 5, ast: 6, fg3: 7 };
const PROJ_WORD = { pts: "points", reb: "rebounds", ast: "assists", fg3: "threes" };
const LADDER = { pts: [10, 15, 20, 25, 30, 35, 40], reb: [4, 6, 8, 10, 12, 14], ast: [2, 4, 6, 8, 10, 12], fg3: [1, 2, 3, 4, 5] };
const LEAN_GAP = 0.10;
const posOf = (p) => /^C/.test(p.p || "") ? "C" : /^(G|PG|SG)/.test(p.p || "") ? "G" : "F";
function projPlayer(p, oppDef) {
  const log = (p.log || []).slice(-10);
  const lm = log.reduce((a, g) => a + g[3], 0);
  const mins = log.length >= 5 ? lm / log.length : p.min;
  const out = { mins, f: {} };
  for (const k of ["pts", "reb", "ast", "fg3"]) {
    const season = p.min > 0 ? num(p[k]) / p.min : 0;
    const recent = lm > 0 ? log.reduce((a, g) => a + g[PROJ_IX[k]], 0) / lm : season;
    const c = oppDef && oppDef[posOf(p)] && oppDef[posOf(p)][k];
    const f = c && c.x ? Math.pow(c.x, PROJ_BETA[k]) : 1;
    out[k] = (0.7 * season + 0.3 * recent) * mins * f;
    out.f[k] = { f, rk: c ? c.rk : null };
  }
  return out;
}
function probOver(k, proj, line) {
  const C = PROJ_CURVES[k];
  let b = 0;
  while (b < C.edges.length && proj > C.edges[b]) b++;
  const q = C.q[b];
  return q.filter((r) => r * proj >= line - 1e-9).length / q.length;
}
async function modelRead(comp, A, H, players, dvp, teams, sum, pc) {
  if (!players || !dvp) return `<div class="card note">The model's read needs the morning data job (season stats and defense vs position).</div>`;
  const W = await site("watch").catch(() => null);
  const a = A.team.abbreviation, h = H.team.abbreviation;
  const code = W && Object.keys(W).find((k) => !k.startsWith("_") && codeHas(k, a) && codeHas(k, h));
  const prices = new Map(((code && W[code].prices) || []).map(([n, k, l, m]) => [`${nkey(n)}|${k}|${l}`, m]));
  const rows = [], outs = [];
  for (const [t, opp] of [[A, H], [H, A]]) {
    const ab = nv("nba", t.team.abbreviation), oppDef = dvp.teams?.[nv("nba", opp.team.abbreviation)];
    const list = Object.entries(players).filter(([id, p]) => id !== "_at" && p.t === ab && p.gp >= 3 && p.min >= 12)
      .sort((x, y) => y[1].min - x[1].min).slice(0, 9);
    for (const [, p] of list) {
      const st = injStatus(sum.injuries, p.n);
      if (st && /out|doubtful/i.test(st)) { outs.push({ p, st, team: t }); continue; }
      rows.push({ p, team: t, st, pr: projPlayer(p, oppDef) });
    }
  }
  if (!rows.length) return `<div class="card note">No player numbers for this matchup yet.</div>`;
  // game projection from team ratings
  let game = "";
  const ta = teams && teams[nv("nba", a)], th = teams && teams[nv("nba", h)];
  if (ta && th && ta.pace && th.pace) {
    const pace = (ta.pace + th.pace) / 2;
    const sa = pace / 100 * (ta.ortg + th.drtg) / 2 - 1.2, sh = pace / 100 * (th.ortg + ta.drtg) / 2 + 1.2;
    const tot = sa + sh, mar = sh - sa;
    game = `<div class="sumrow" style="margin-bottom:12px"><div><b>${Math.round(sa)}–${Math.round(sh)}</b>projected score, ${esc(a)}–${esc(h)}</div>
      <div><b>${tot.toFixed(0)}</b>projected total${pc && pc.overUnder ? `, line ${pc.overUnder}` : ""}</div>
      <div><b>${mar >= 0 ? esc(h) : esc(a)} by ${Math.abs(mar).toFixed(1)}</b>projected margin${pc && pc.details ? `, line ${esc(pc.details)}` : ""}</div>
      <div><b>${pace.toFixed(1)}</b>expected possessions</div></div>${outs.length ? `<p class="note" style="margin:-4px 0 12px">Score projection uses season team ratings, so it doesn't account for tonight's absences (${outs.map((o) => esc(o.p.n)).join(", ")}). The betting line does.</p>` : ""}`;
  }
  // best looks: overs only (the unders it liked lost in testing)
  const looks = [];
  for (const r of rows) for (const k of ["pts", "reb", "ast", "fg3"]) {
    const avg = num(r.p[k]);
    if (avg == null || (k === "fg3" && avg < 1) || (k === "ast" && avg < 2) || (k === "reb" && avg < 3)) continue;
    for (const L of LADDER[k]) {
      if (L <= avg * 0.75) continue;
      const pm = probOver(k, r.pr[k], L);
      if (pm < 0.35 || pm > 0.85) continue;
      const mid = prices.get(`${nkey(r.p.n)}|${k}|${L}`);
      looks.push({ r, k, L, pm, mid, edge: mid != null ? pm - mid : null, boost: r.pr[k] / Math.max(avg, 0.5) });
    }
  }
  const priced = looks.filter((x) => x.mid != null);
  let best;
  if (priced.length) best = priced.sort((x, y) => y.edge - x.edge).slice(0, 6);
  else {
    const seen = new Set();
    const score = (x) => (x.boost - 1) * Math.sqrt(num(x.r.p[x.k]) || 1) * (x.k === "pts" ? 1 : 1.6);
    best = looks.filter((x) => x.pm >= 0.55 && x.pm <= 0.8 && !(x.k === "fg3" && x.L === 1)).sort((x, y) => score(y) - score(x))
      .filter((x) => { const kk = x.r.p.n; if (seen.has(kk)) return false; seen.add(kk); return x.boost > 1.02; }).slice(0, 6);
  }
  const lookRow = (x) => {
    const worth = Math.max(0.05, x.pm - LEAN_GAP);
    const lean = x.mid != null && x.edge >= LEAN_GAP;
    const why = x.r.pr.f[x.k].rk ? `${esc(nv("nba", (x.r.team === A ? H : A).team.abbreviation))} allows the ${ord(x.r.pr.f[x.k].rk)}-most ${PROJ_WORD[x.k]} to ${posOf(x.r.p) === "G" ? "guards" : posOf(x.r.p) === "C" ? "centers" : "forwards"}` : "";
    return `<li><span class="side yes">${lean ? "LEAN" : "YES"}</span><div><b>${esc(x.r.p.n)} ${x.L}+ ${PROJ_WORD[x.k]}</b>
      <small>Projects ${x.r.pr[x.k].toFixed(1)} (season ${num(x.r.p[x.k]).toFixed(1)}) in ~${Math.round(x.r.pr.mins)} min${why ? `. ${why}` : ""}</small></div>
      <div class="wr"><b>${pctp(x.pm)}</b><span class="wst ${lean ? "hot" : ""}">${x.mid != null ? `Kalshi ${cents(x.mid)}${lean ? " · lean" : ""}` : `worth up to ${cents(worth)}`}</span></div></li>`;
  };
  // storylines: biggest matchup boosts / drops on main stats
  const story = [];
  for (const r of rows) for (const k of ["reb", "ast", "pts"]) {
    const avg = num(r.p[k]); if (!avg || avg < (k === "pts" ? 10 : 3)) continue;
    const d = r.pr[k] - avg; story.push({ r, k, d, rel: d / avg });
  }
  story.sort((x, y) => Math.abs(y.rel) - Math.abs(x.rel));
  const st = story.slice(0, 4).map((x) => `<li><b>${esc(x.r.p.n)}</b>: projects <b>${x.r.pr[x.k].toFixed(1)} ${PROJ_WORD[x.k]}</b>, ${x.d >= 0 ? "up" : "down"} from his ${num(x.r.p[x.k]).toFixed(1)} average${x.r.pr.f[x.k].rk ? ` (${esc(nv("nba", (x.r.team === A ? H : A).team.abbreviation))} allows the ${ord(x.r.pr.f[x.k].rk)}-most ${PROJ_WORD[x.k]} to his position)` : ""}${Math.abs(x.r.pr.mins - x.r.p.min) >= 3 ? `, ${x.r.pr.mins > x.r.p.min ? "more" : "fewer"} minutes lately (${Math.round(x.r.pr.mins)} vs ${Math.round(x.r.p.min)})` : ""}.</li>`)
    .concat(outs.map((o) => `<li><b>${esc(o.p.n)}</b> (${esc(o.team.team.abbreviation)}) is listed ${esc(o.st)}. He averages ${o.p.pts} points in ${o.p.min} minutes; those shots and minutes go to teammates.</li>`)).join("");
  // projections table
  const cell = (r, k) => { const v = r.pr[k], avg = num(r.p[k]) || 0, d = v - avg, big = Math.abs(d) >= Math.max(0.6, avg * 0.06);
    return `<td class="r">${v.toFixed(1)}${big ? `<small class="${d > 0 ? "pos" : "neg"}"> ${d > 0 ? "▲" : "▼"}</small>` : ""}</td>`; };
  const table = [A, H].map((t) => `<tr class="tm"><td colspan="6">${chip(t.team.abbreviation, t.team.color, t.team.alternateColor, "sm")} ${esc(t.team.displayName)}</td></tr>` +
    rows.filter((r) => r.team === t).map((r) => `<tr><td><a href="${ppLink("nba", r.p.n)}">${esc(r.p.n)}</a>${r.st ? ` <span class="pill q">${esc(r.st)}</span>` : ""}</td><td class="r hide-sm">${Math.round(r.pr.mins)}</td>${cell(r, "pts")}${cell(r, "reb")}${cell(r, "ast")}${cell(r, "fg3")}</tr>`).join("")).join("");
  return `${game}<div class="cols2"><div class="card"><div style="font-weight:800;margin-bottom:6px">Best looks</div><ul class="watch">${best.map(lookRow).join("") || `<li><div class="note">Nothing stands out for this matchup.</div></li>`}</ul>
      <p class="note">${priced.length ? `Ranked by how far the model's odds sit above Kalshi's pregame price. LEAN = 10+ points above.` : `Kalshi hasn't posted this game's player props yet, so these are the model's biggest matchup boosts. "Worth up to" is the most it would pay: its odds minus a 10-point cushion.`} Overs only: in testing, the unders it liked lost money.</p></div>
    <div class="card"><div style="font-weight:800;margin-bottom:6px">What it expects</div><ul class="rvl">${st}</ul></div></div>
    <div class="card" style="margin-top:14px"><div style="font-weight:800;margin-bottom:6px">Projections</div><table class="hist proj"><thead><tr><th>Player</th><th class="r hide-sm">MIN</th><th class="r">PTS</th><th class="r">REB</th><th class="r">AST</th><th class="r">3PM</th></tr></thead><tbody>${table}</tbody></table>
      <p class="note">▲▼ = projection differs from his season average (recent minutes, recent form, tonight's matchup).</p></div>
    <p class="note">How much to trust this: tested on 2,837 settled Kalshi props this season, the model on its own was less accurate than Kalshi's pregame prices. The overs it liked by 10+ points did make money (+7¢ a bet), but on only 66 props. So these are leans to watch, not bets. The bot still only bets live, when the game gives it something Kalshi hasn't priced yet.</p>`;
}
