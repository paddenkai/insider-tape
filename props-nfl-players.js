// ======================================================================== NFL PLAYERS DIRECTORY (Prop Tape)
// Same layout as the NBA directory: This week (each game's QB, backs and receivers, with the defense they face),
// Teams (by conference and division, tap for a depth list), Leaders (sortable by position), Defenses.
// Uses globals from props.html / props-games.js / props-players.js: $, esc, rest, cget, nkey, f1, chip, skeleton,
// store, errorBox, leagueSeg, wireLeague, playerQ, nflCache, nflDef, nflRole, NROLE, ESPN_API, pdChip.

const ND_COLORS = {"ARI":["a40227","ffffff"],"ATL":["a71930","000000"],"BAL":["29126f","000000"],"BUF":["00338d","d50a0a"],"CAR":["0085ca","000000"],"CHI":["0b1c3a","e64100"],"CIN":["fb4f14","000000"],"CLE":["472a08","ff3c00"],"DAL":["002a5c","b0b7bc"],"DEN":["0a2343","fc4c02"],"DET":["0076b6","bbbbbb"],"GB":["204e32","ffb612"],"HOU":["021018","eb0028"],"IND":["003b75","ffffff"],"JAX":["007487","d7a22a"],"KC":["e31837","ffb612"],"LV":["000000","a5acaf"],"LAC":["0080c6","ffc20e"],"LAR":["003594","ffd100"],"MIA":["008e97","fc4c02"],"MIN":["4f2683","ffc62f"],"NE":["002a5c","c60c30"],"NO":["d3bc8d","000000"],"NYG":["003c7f","c9243f"],"NYJ":["115740","ffffff"],"PHI":["06424d","000000"],"PIT":["000000","ffb612"],"SF":["aa0000","b3995d"],"SEA":["002a5c","69be28"],"TB":["bd1c36","3e3a35"],"TEN":["4495d2","001532"],"WSH":["5a1414","ffb612"]};   // ESPN team colors (ESPN's /teams endpoint can't be read from a browser)
let _ndDs = null;
let ndView = store.get("props.nview", "week"), ndTeam = store.get("props.nteam", "");
let _ndTeams = null, _ndWeek = null;
const ND_STATS = {
  QB: [["pyds", "PASS YDS"], ["ptd", "PASS TD"], ["ryds", "RUSH YDS"]],
  RB: [["ryds", "RUSH YDS"], ["recyds", "REC YDS"], ["td", "TD"]],
  REC: [["rec", "REC"], ["recyds", "REC YDS"], ["td", "TD"]],
};
const ND_ROLE = { QB: "QB", RB: "RB", REC: "WR/TE" };

async function ndTeamsInfo() {
  if (_ndTeams) return _ndTeams;
  const g = await cget(`${ESPN_API.nfl}/groups`, 86400e3);
  const by = {}, confs = [];
  for (const c of g.groups || []) {
    const conf = { name: c.abbreviation || c.name, divs: [] };
    for (const d of c.children || []) {
      for (const x of d.teams || []) { const [c1, c2] = ND_COLORS[x.abbreviation] || ["555555", "ffffff"]; by[x.abbreviation] = { ab: x.abbreviation, name: x.displayName, short: x.shortDisplayName || x.name, c1, c2 }; }
      conf.divs.push({ name: d.name.replace(/^(AFC|NFC) /, ""), teams: (d.teams || []).map((x) => x.abbreviation) });
    }
    confs.push(conf);
  }
  _ndTeams = { by, confs };
  return _ndTeams;
}
async function ndWeek() {
  if (_ndWeek && Date.now() - _ndWeek.at < 5 * 60e3) return _ndWeek;
  const sb = await cget(`${ESPN_API.nfl}/scoreboard`, 120e3);
  const games = (sb.events || []).map((e) => {
    const c = e.competitions[0], H = c.competitors.find((t) => t.homeAway === "home"), A = c.competitors.find((t) => t.homeAway === "away");
    return { id: e.id, date: e.date, state: c.status?.type?.state, detail: c.status?.type?.shortDetail, A: A.team.abbreviation, H: H.team.abbreviation, as: A.score, hs: H.score };
  }).sort((a, b) => (a.state === "post") - (b.state === "post") || (a.date < b.date ? -1 : 1));
  const opp = {};
  for (const g of games) { opp[g.A] = { vs: g.H, home: false, g }; opp[g.H] = { vs: g.A, home: true, g }; }
  _ndWeek = { at: Date.now(), games, opp, label: sb.week?.number ? `Week ${sb.week.number}` : "This week" };
  return _ndWeek;
}
const ndWhen = (g) => g.state === "pre" ? new Date(g.date).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : g.state === "in" ? `Live · ${g.detail || ""}` : "Final";
const ndVs = (o) => o ? `${o.home ? "vs" : "@"} ${esc(o.vs)}` : "";
function ndRow(r, T, wk, showTeam, ex = null) {
  const o = wk?.opp[r.team], tags = ex ? pdTags(ex, r.team, r.name) : "";
  return `<a class="pdrow" href="#/n/${encodeURIComponent(r.key)}">
    ${showTeam ? pdChip(T, r.team) : ""}
    <span class="pdn"><b>${esc(r.name)}</b>${tags ? `<span class="pdtags">${tags}</span>` : ""}<small>${ND_ROLE[r.role] || ""} · ${r.gp} games${o && showTeam ? ` · ${ndVs(o)} ${esc(ndWhen(o.g))}` : ""}</small></span>
    <span class="pdst">${(ND_STATS[r.role] || []).map(([k, l]) => `<span><b>${f1(r.avg?.[k])}</b>${l}</span>`).join("")}</span>${o && o.g.state !== "post" ? `<span class="pdchips" data-n="${esc(r.name)}" data-t="${esc(r.team)}" data-r="${esc(r.role || "")}"></span>` : ""}</a>`;
}
// a team's likely starters: top QB by attempts, top 2 backs by carries, top 4 receivers by targets
function ndCore(rows, team, ex = null) {
  const t = rows.filter((r) => r.team === team && !/out|injured reserve/i.test(ex?.inj?.[team]?.[nkey(r.name)]?.s || "")), by = (role, k, n) => t.filter((r) => r.role === role).sort((a, b) => (b.avg?.[k] ?? 0) - (a.avg?.[k] ?? 0)).slice(0, n);
  return [...by("QB", "patt", 1), ...by("RB", "ratt", 2), ...by("REC", "tgt", 4)];
}
function ndDefLine(ab) {
  const d = (nflDef || []).find((x) => x.team === ab)?.row;
  return d ? `<span class="nddef">${esc(ab)} defense: pass #${d.rank_pass} · run #${d.rank_rush} · TDs #${d.rank_td}</span>` : "";
}

let ndGame = "";
function ndWeekView(rows, T, wk, extras = {}) {
  if (!wk.games.length) return `<div class="empty"><h3>No NFL games on the schedule this week</h3><p>Use Teams to browse rosters.</p></div>`;
  const sel = wk.games.find((g) => g.id === ndGame) ? ndGame : "";
  const side = (ab, oppAb, ex) => {
    const outs = rows.filter((r) => r.team === ab && r.gp >= 2 && /out|injured reserve|doubtful/i.test(ex?.inj?.[ab]?.[nkey(r.name)]?.s || ""));
    const dh = _ndDs && typeof dsHeadlines === "function" ? DS_CARD_ROLES.nfl.flatMap((pp) => dsHeadlines(_ndDs, "nfl", oppAb, pp, 3).slice(0, 2).map((x) => ({ ...x, pp }))).sort((a, b) => b.score - a.score).slice(0, 3) : [];
    const dline = dh.length ? `<div class="dschips card-ds"><span class="dslead">${esc(oppAb)} D has allowed</span>${dh.map((x) => dsChip(x, x.pp, "nfl")).join("")}</div>` : "";
    return `<h4 class="pdside">${pdChip(T, ab)} ${esc(T.by[ab]?.name || ab)}</h4>${ndDefLine(oppAb).replace("nddef", "nddef faces")}${dline}`
      + (ndCore(rows, ab, ex).map((r) => ndRow(r, T, wk, false, ex)).join("") || `<p class="note">No player numbers yet.</p>`)
      + (outs.length ? `<p class="pdout"><b>Out or doubtful:</b> ${outs.map((r) => `<a href="#/n/${encodeURIComponent(r.key)}">${esc(r.name)}</a> (${esc(ex.inj[ab][nkey(r.name)].s.toLowerCase())})`).join(", ")}</p>` : "");
  };
  const games = sel ? wk.games.filter((g) => g.id === sel) : wk.games;
  const strip = `<nav class="pdstrip" aria-label="Pick a game"><button data-g="" aria-pressed="${!sel}">All games</button>${wk.games.map((g) => `<button data-g="${g.id}" aria-pressed="${sel === g.id}"><span>${pdChip(T, g.A)} ${pdChip(T, g.H)}</span><small>${esc(ndWhen(g))}</small></button>`).join("")}</nav>`;
  return strip + `<p class="blurb">${wk.label}: each team's quarterback, top two backs and top four receivers, with the defense they face (rank 1 = allows the least). Players ruled out are dropped from the list; tags come from ESPN's injury report.</p>` + games.map((g) => `
    <section class="pdgame card open">
      <a class="pdhead" href="#/g/nfl/${g.id}" aria-label="Open the ${esc(g.A)} @ ${esc(g.H)} game page"><span>${pdChip(T, g.A, "")} <b>${esc(T.by[g.A]?.short || g.A)}</b></span><span class="at">${g.state === "pre" ? "@" : `${g.as ?? ""}–${g.hs ?? ""}`}<small>${esc(ndWhen(g))}</small></span><span class="r"><b>${esc(T.by[g.H]?.short || g.H)}</b> ${pdChip(T, g.H, "")}</span></a>
      <div class="pdsides"><div>${side(g.A, g.H, extras[g.id])}</div><div>${side(g.H, g.A, extras[g.id])}</div></div>
      <div class="pdfoot"><span></span><a class="pdmore" href="#/g/nfl/${g.id}">Open game page</a></div>
    </section>`).join("");
}
function ndTeamsView(rows, T, wk, extras = {}) {
  const tile = (ab) => {
    const t = T.by[ab], o = wk.opp[ab];
    return `<button class="pdteam ${ab === ndTeam ? "on" : ""}" data-t="${ab}" style="--tc:#${t.c1}">${pdChip(T, ab, "")}<span><b>${esc(t.short)}</b><small>${o ? `${ndVs(o)}, ${esc(ndWhen(o.g))}` : "bye week"}</small></span></button>`;
  };
  let h = `<div class="pdconfs">${T.confs.map((c) => `<div class="pdconf"><h3>${esc(c.name)}</h3>${c.divs.map((d) => `<div class="pddiv"><h4>${esc(d.name)}</h4><div class="pdtiles">${d.teams.map(tile).join("")}</div></div>`).join("")}</div>`).join("")}</div>`;
  if (ndTeam && T.by[ndTeam]) {
    const t = T.by[ndTeam], o = wk.opp[ndTeam], ros = rows.filter((r) => r.team === ndTeam);
    const grp = (role, k) => { const g = ros.filter((r) => r.role === role).sort((a, b) => (b.avg?.[k] ?? 0) - (a.avg?.[k] ?? 0)); return g.length ? `<h4 class="ndgrp">${ND_ROLE[role]}</h4>${g.map((r) => ndRow(r, T, wk, false, o ? extras[o.g.id] : null)).join("")}` : ""; };
    h = `<section class="pdroster card" id="pdroster" style="--tc:#${t.c1}">
      <header>${pdChip(T, ndTeam, "lg")}<div><h2>${esc(t.name)}</h2><small>${ros.length} players${o ? ` · ${wk.label.toLowerCase()} ${o.home ? "vs" : "@"} ${esc(T.by[o.vs]?.name || o.vs)}, ${esc(ndWhen(o.g))}` : ""}</small>${o ? `<div>${ndDefLine(o.vs)}</div>` : ""}</div><button class="pdclose" data-t="" aria-label="Close roster">×</button></header>
      ${grp("QB", "patt")}${grp("RB", "ratt")}${grp("REC", "tgt")}</section>` + h;
  }
  return h;
}
function ndLeaders(rows) {
  const R = NROLE[nflRole];
  rows = rows.filter((r) => r.role === nflRole).sort((a, b) => (b.avg?.[R.sort] ?? -1) - (a.avg?.[R.sort] ?? -1)).slice(0, 60);
  return `<div class="controls" style="padding-top:0"><span class="seg" role="group" aria-label="Position">${Object.entries(NROLE).map(([k, r]) => `<button data-r="${k}" aria-pressed="${nflRole === k}">${r.label}</button>`).join("")}</span></div>
    <table class="pl lead"><thead><tr><th></th><th>Player</th><th class="hide-sm">GP</th>${R.cols.map(([k, l], i) => `<th class="${k === R.sort ? "sort" : ""} ${i === 0 || i === 4 ? "hide-sm" : ""}">${l}</th>`).join("")}</tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td class="rk">${i + 1}</td><td><a href="#/n/${encodeURIComponent(r.key)}">${esc(r.name)}</a><span class="tm">${esc(r.team || "")}</span></td><td class="hide-sm">${r.gp}</td>${R.cols.map(([k], i) => `<td class="${k === R.sort ? "sort" : ""} ${i === 0 || i === 4 ? "hide-sm" : ""}">${f1(r.avg?.[k])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
let ndDefSort = "rank_pass";
function ndDefenses(T) {
  if (!nflDef?.length) return `<div class="empty"><h3>No defense numbers yet</h3><p>They fill in after the scanner's morning run.</p></div>`;
  const D = nflDef.map((d) => ({ team: d.team, ...d.row })).sort((a, b) => a[ndDefSort] - b[ndDefSort]);
  const cols = [["rank_pass", "Pass yds allowed"], ["rank_rush", "Rush yds allowed"], ["rank_td", "TDs allowed"]];
  return `<div class="controls" style="padding-top:0"><span class="seg" role="group" aria-label="Sort defenses by">${cols.map(([k, l]) => `<button data-d="${k}" aria-pressed="${ndDefSort === k}">${l.replace(" allowed", "")}</button>`).join("")}</span></div>
    <p class="blurb">What each defense gives up per game. Rank 1 = allows the least; the bottom of this list is where offenses feast.</p>
    <table class="pl lead"><thead><tr><th></th><th>Team</th><th class="${ndDefSort === "rank_pass" ? "sort" : ""}">PASS YDS</th><th class="${ndDefSort === "rank_rush" ? "sort" : ""}">RUSH YDS</th><th class="hide-sm">CATCHES</th><th class="${ndDefSort === "rank_td" ? "sort" : ""}">TDS</th></tr></thead><tbody>
    ${D.map((d, i) => `<tr><td class="rk">${i + 1}</td><td>${pdChip(T, d.team)} <span class="tm hide-sm" style="margin-left:4px">${esc(T.by[d.team]?.short || "")}</span></td><td>${f1(d.pyds_pg)} <span class="sub">#${d.rank_pass}</span></td><td>${f1(d.ryds_pg)} <span class="sub">#${d.rank_rush}</span></td><td class="hide-sm">${f1(d.rec_pg)}</td><td>${f1(d.td_pg)} <span class="sub">#${d.rank_td}</span></td></tr>`).join("")}</tbody></table>
    <p class="blurb">The model nudges a player's own estimate by his opponent's numbers here (shrunk toward average, at most ±15%). Kalshi's pregame line already prices the matchup, so this only moves the part of the estimate that's his own history.</p>`;
}
function ndSearch(rows, T, wk, q) {
  const k = nkey(q), up = q.trim().toUpperCase();
  const teams = Object.values(T.by).filter((t) => t.ab === up || nkey(t.name).includes(k)).slice(0, 4);
  const ps = rows.filter((r) => r.key.includes(k)).sort((a, b) => b.gp - a.gp).slice(0, 30);
  if (!teams.length && !ps.length) return `<div class="empty"><h3>No players or teams match "${esc(q)}"</h3><p>Try a last name or a team like Chiefs or KC.</p></div>`;
  return `${teams.length ? `<div class="pdtiles" style="margin-bottom:14px">${teams.map((t) => `<button class="pdteam" data-t="${t.ab}" data-go="1" style="--tc:#${t.c1}">${pdChip(T, t.ab, "")}<span><b>${esc(t.short)}</b><small>See roster</small></span></button>`).join("")}</div>` : ""}
    ${ps.length ? `<div class="card pdlist">${ps.map((r) => ndRow(r, T, wk, true)).join("")}</div>` : ""}`;
}

async function renderNflPlayersDir() {
  const main = $("#main");
  const tabs = [["week", "This week"], ["teams", "Teams"], ["leaders", "Leaders"], ["def", "Defenses"]];
  main.innerHTML = `<div class="controls">${leagueSeg()}<div class="psearch"><input id="pq" type="search" placeholder="Search a player or team" aria-label="Search a player or team" value="${esc(playerQ)}" spellcheck="false" autocomplete="off"></div></div>
    <nav class="pdtabs" aria-label="Browse players">${tabs.map(([k, l]) => `<button data-v="${k}" aria-pressed="${ndView === k}">${l}</button>`).join("")}</nav>
    <div id="plist">${skeleton(6)}</div>`;
  wireLeague(main);
  let T, wk, rows;
  try {
    let pl, df;
    [pl, df, T, wk] = await Promise.all([
      nflCache || rest("props_nfl_players?select=key,name,team,pos,role,gp,avg&limit=3000"),
      nflDef || rest("props_nfl_defense?select=team,row&order=team").catch(() => []),
      ndTeamsInfo(), ndWeek().catch(() => ({ games: [], opp: {}, label: "This week" }))]);
    nflCache = pl; nflDef = df;
    rows = nflCache.filter((r) => r.gp >= 1);
  } catch (e) { $("#plist").innerHTML = errorBox(e); return; }
  _ndDs = typeof dsLoad === "function" ? await dsLoad().catch(() => null) : null;
  const extras = {};
  await Promise.all(wk.games.filter((g) => g.state !== "post").map(async (g) => { extras[g.id] = await pdGameExtra("nfl", g).catch(() => null); }));
  const draw = () => {
    main.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", String(!playerQ.trim() && b.dataset.v === ndView)));
    const el = $("#plist");
    el.innerHTML = playerQ.trim() ? ndSearch(rows, T, wk, playerQ) : ndView === "teams" ? ndTeamsView(rows, T, wk, extras) : ndView === "leaders" ? ndLeaders(rows.filter((r) => r.gp >= 3)) : ndView === "def" ? ndDefenses(T) : ndWeekView(rows, T, wk, extras);
    el.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => {
      ndTeam = b.dataset.t; store.set("props.nteam", ndTeam);
      if (b.dataset.go) { playerQ = ""; $("#pq").value = ""; ndView = "teams"; store.set("props.nview", "teams"); }
      draw();
      if (ndTeam) $("#pdroster")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    el.querySelectorAll(".pdstrip [data-g]").forEach((b) => b.onclick = () => { ndGame = b.dataset.g; draw(); });
    if (typeof hcFill === "function") hcFill("nfl", el, (t) => wk.opp[t]?.vs);
    el.querySelectorAll("[data-r]").forEach((b) => b.onclick = () => { nflRole = b.dataset.r; store.set("props.nrole", nflRole); draw(); });
    el.querySelectorAll("[data-d]").forEach((b) => b.onclick = () => { ndDefSort = b.dataset.d; draw(); });
  };
  main.querySelectorAll("[data-v]").forEach((b) => b.onclick = () => { ndView = b.dataset.v; store.set("props.nview", ndView); playerQ = ""; $("#pq").value = ""; draw(); });
  $("#pq").addEventListener("input", (e) => { playerQ = e.target.value; draw(); });
  draw();
}
