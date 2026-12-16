// ======================================================================== PLAYERS DIRECTORY (Prop Tape, NBA)
// Three ways in: Tonight (players grouped by tonight's games), Teams (by conference and division, tap for a roster),
// Leaders (the sortable list). Search sits on top of all three and jumps straight to players or a team.
// Uses globals from props.html / props-games.js: $, esc, rest, cget, site, nkey, pkey, f1, chip, skeleton, store,
// errorBox, leagueSeg, wireLeague, playersCache, playerSort, playerQ, PCOLS, ESPN_API.

let pdView = store.get("props.pview", "tonight"), pdTeam = store.get("props.pteam", "");
let _pdTeams = null, _pdSlate = null, _pdPos = null;

const PD_COLORS = {"ATL":["c8102e","fdb927"],"BOS":["008348","ffffff"],"BKN":["000000","ffffff"],"CHA":["008ca8","1d1060"],"CHI":["ce1141","000000"],"CLE":["860038","bc945c"],"DAL":["0064b1","bbc4ca"],"DEN":["0e2240","fec524"],"DET":["1d428a","c8102e"],"GS":["fdb927","1d428a"],"HOU":["ce0e2d","000000"],"IND":["0c2340","ffd520"],"LAC":["12173f","c8102e"],"LAL":["552583","fdb927"],"MEM":["5d76a9","12173f"],"MIA":["98002e","000000"],"MIL":["00471b","eee1c6"],"MIN":["266092","79bc43"],"NO":["0a2240","b4975a"],"NY":["1d428a","f58426"],"OKC":["007ac1","ef3b24"],"ORL":["0150b5","9ca0a3"],"PHI":["1d428a","e01234"],"PHX":["29127a","e56020"],"POR":["e03a3e","000000"],"SAC":["5a2d81","6a7a82"],"SA":["000000","c4ced4"],"TOR":["d91244","000000"],"UTAH":["4e008e","79a3dc"],"WSH":["e31837","002b5c"]};   // ESPN team colors (ESPN's /teams endpoint can't be read from a browser)
async function pdTeamsInfo() {
  if (_pdTeams) return _pdTeams;
  const g = await cget(`${ESPN_API.nba}/groups`, 86400e3);
  const by = {}, confs = [];
  for (const c of g.groups || []) {
    const conf = { name: c.name.replace(" Conference", ""), divs: [] };
    for (const d of c.children || []) {
      for (const x of d.teams || []) { const [c1, c2] = PD_COLORS[x.abbreviation] || ["555555", "ffffff"]; by[x.abbreviation] = { ab: x.abbreviation, name: x.displayName, short: x.shortDisplayName || x.name, c1, c2 }; }
      conf.divs.push({ name: d.name, teams: (d.teams || []).map((x) => x.abbreviation) });
    }
    confs.push(conf);
  }
  _pdTeams = { by, confs };
  return _pdTeams;
}
async function pdSlate() {
  if (_pdSlate && Date.now() - _pdSlate.at < 5 * 60e3) return _pdSlate;
  const day = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const now = new Date();
  let games = [], label = "Tonight";
  for (const [d, l] of [[now, "Tonight"], [new Date(now.getTime() + 86400e3), "Tomorrow"]]) {
    const sb = await cget(`${ESPN_API.nba}/scoreboard?dates=${day(d)}`, 120e3).catch(() => null);
    const all = (sb?.events || []).map((e) => {
      const c = e.competitions[0], H = c.competitors.find((t) => t.homeAway === "home"), A = c.competitors.find((t) => t.homeAway === "away");
      return { id: e.id, date: e.date, state: c.status?.type?.state, detail: c.status?.type?.shortDetail, A: A.team.abbreviation, H: H.team.abbreviation, as: A.score, hs: H.score };
    });
    if (all.some((g) => g.state !== "post")) { games = all; label = l; break; }
  }
  const opp = {};
  for (const g of games) { opp[g.A] = { vs: g.H, home: false, g }; opp[g.H] = { vs: g.A, home: true, g }; }
  _pdSlate = { at: Date.now(), games, label, opp };
  return _pdSlate;
}
async function pdPositions() {
  if (_pdPos) return _pdPos;
  const sp = await site("nba:players").catch(() => null), out = {};
  for (const [id, p] of Object.entries(sp || {})) if (p && p.n) out[nkey(p.n)] = { pos: p.p, id };
  _pdPos = out;
  return out;
}

// ---------- pieces ----------
const pdPosOf = (r) => { const p = _pdPos?.[nkey(r.name)]?.pos || ""; return /^C/.test(p) ? "C" : /^(G|PG|SG)/.test(p) ? "G" : p ? "F" : ""; };
function pdChip(T, ab, cls = "sm") { const t = T.by[ab]; return chip(ab, t?.c1, t?.c2, cls); }
function pdRow(r, T, slate, showTeam = true) {
  const o = slate?.opp[r.team], pos = pdPosOf(r);
  return `<a class="pdrow" href="#/p/${encodeURIComponent(r.key)}">
    ${showTeam ? pdChip(T, r.team) : ""}
    <span class="pdn"><b>${esc(r.name)}</b><small>${pos ? `${pos} · ` : ""}${f1(r.mpg)} min${o && showTeam ? ` · ${slate.label.toLowerCase()} ${o.home ? "vs" : "@"} ${esc(o.vs)}` : ""}</small></span>
    <span class="pdst"><span><b>${f1(r.ppg)}</b>PTS</span><span><b>${f1(r.rpg)}</b>REB</span><span><b>${f1(r.apg)}</b>AST</span><span class="hide-sm"><b>${f1(r.tpg)}</b>3PM</span></span></a>`;
}
const pdTime = (g) => g.state === "pre" ? new Date(g.date).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : g.state === "in" ? `Live · ${g.detail || ""}` : "Final";

// ---------- views ----------
function pdTonight(rows, T, slate) {
  if (!slate.games.length) return `<div class="empty"><h3>No NBA games today or tomorrow</h3><p>Use Teams to browse rosters.</p></div>`;
  const by = {};
  for (const r of rows) (by[r.team] = by[r.team] || []).push(r);
  const side = (ab) => {
    const ps = (by[ab] || []).sort((a, b) => b.mpg - a.mpg).slice(0, 10);
    return `<h4 class="pdside">${pdChip(T, ab)} ${esc(T.by[ab]?.name || ab)}</h4>` + (ps.map((r, i) => pdRow(r, T, slate, false).replace('class="pdrow"', `class="pdrow${i >= 6 ? " xtra" : ""}"`)).join("") || `<p class="note">No player numbers yet.</p>`);
  };
  return `<p class="blurb">${slate.label}'s ${slate.games.length} games. Each team's rotation, most minutes first.</p>` + slate.games.map((g) => `
    <section class="pdgame card">
      <header><span>${pdChip(T, g.A, "")} <b>${esc(T.by[g.A]?.short || g.A)}</b></span><span class="at">${g.state === "pre" ? "@" : `${g.as ?? ""}–${g.hs ?? ""}`}<small>${esc(pdTime(g))}</small></span><span class="r"><b>${esc(T.by[g.H]?.short || g.H)}</b> ${pdChip(T, g.H, "")}</span></header>
      <div class="pdsides"><div>${side(g.A)}</div><div>${side(g.H)}</div></div>
      <div class="pdfoot"><button class="pdexp" data-x="1">Show full rotation</button><a class="pdmore" href="#/games">Open the matchup on Games</a></div>
    </section>`).join("");
}
function pdTeamsView(rows, T, slate) {
  const count = {};
  for (const r of rows) count[r.team] = (count[r.team] || 0) + 1;
  const tile = (ab) => {
    const t = T.by[ab], o = slate.opp[ab];
    return `<button class="pdteam ${ab === pdTeam ? "on" : ""}" data-t="${ab}" style="--tc:#${t.c1}">${pdChip(T, ab, "")}<span><b>${esc(t.short)}</b><small>${o ? `${slate.label.toLowerCase()} ${o.home ? "vs" : "@"} ${esc(o.vs)}` : `${count[ab] || 0} players`}</small></span></button>`;
  };
  const confs = T.confs.length ? T.confs : [{ name: "NBA", divs: [{ name: "", teams: Object.keys(T.by).sort() }] }];
  let h = `<div class="pdconfs">${confs.map((c) => `<div class="pdconf"><h3>${esc(c.name)}</h3>${c.divs.map((d) => `<div class="pddiv">${d.name ? `<h4>${esc(d.name)}</h4>` : ""}<div class="pdtiles">${d.teams.map(tile).join("")}</div></div>`).join("")}</div>`).join("")}</div>`;
  if (pdTeam && T.by[pdTeam]) {
    const t = T.by[pdTeam], ros = rows.filter((r) => r.team === pdTeam).sort((a, b) => b.mpg - a.mpg), o = slate.opp[pdTeam];
    h = `<section class="pdroster card" id="pdroster" style="--tc:#${t.c1}">
      <header>${pdChip(T, pdTeam, "lg")}<div><h2>${esc(t.name)}</h2><small>${ros.length} players${o ? ` · ${slate.label.toLowerCase()} ${o.home ? "vs" : "@"} ${esc(T.by[o.vs]?.name || o.vs)}, ${esc(pdTime(o.g))}` : ""}</small></div><button class="pdclose" data-t="" aria-label="Close roster">×</button></header>
      <div class="pdrgrid">${ros.map((r) => pdRow(r, T, slate, false)).join("") || `<p class="note">No player numbers yet.</p>`}</div></section>` + h;
  }
  return h;
}
function pdLeaders(rows) {
  rows = rows.slice().sort((a, b) => (b[playerSort] ?? -1) - (a[playerSort] ?? -1)).slice(0, 60);
  return `<div class="controls" style="padding-top:0"><span class="seg" role="group" aria-label="Sort by">${PCOLS.map(([k, l]) => `<button data-s="${k}" aria-pressed="${playerSort === k}">${l}</button>`).join("")}</span></div>
    <table class="pl lead"><thead><tr><th></th><th>Player</th><th class="hide-sm">GP</th>${PCOLS.map(([k, l]) => `<th class="${k === playerSort ? "sort" : ""} ${k === "mpg" ? "hide-sm" : ""}">${l}</th>`).join("")}</tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td class="rk">${i + 1}</td><td><a href="#/p/${encodeURIComponent(r.key)}">${esc(r.name)}</a><span class="tm">${esc(r.team || "")}</span></td><td class="hide-sm">${r.gp}</td>${PCOLS.map(([k]) => `<td class="${k === playerSort ? "sort" : ""} ${k === "mpg" ? "hide-sm" : ""}">${f1(r[k])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
function pdSearch(rows, T, slate, q) {
  const k = pkey(q), up = q.trim().toUpperCase();
  const teams = Object.values(T.by).filter((t) => t.ab === up || pkey(t.name).includes(k) || pkey(t.short).includes(k)).slice(0, 4);
  const ps = rows.filter((r) => r.key.includes(k)).sort((a, b) => b.mpg - a.mpg).slice(0, 30);
  if (!teams.length && !ps.length) return `<div class="empty"><h3>No players or teams match "${esc(q)}"</h3><p>Try a last name or a team like Celtics or BOS.</p></div>`;
  return `${teams.length ? `<div class="pdtiles" style="margin-bottom:14px">${teams.map((t) => `<button class="pdteam" data-t="${t.ab}" data-go="1" style="--tc:#${t.c1}">${pdChip(T, t.ab, "")}<span><b>${esc(t.short)}</b><small>See roster</small></span></button>`).join("")}</div>` : ""}
    <div class="card pdlist">${ps.map((r) => pdRow(r, T, slate)).join("")}</div>`;
}

async function renderPlayersDir() {
  const main = $("#main");
  const tabs = [["tonight", "Tonight"], ["teams", "Teams"], ["leaders", "Leaders"]];
  main.innerHTML = `<div class="controls">${leagueSeg()}<div class="psearch"><input id="pq" type="search" placeholder="Search a player or team" aria-label="Search a player or team" value="${esc(playerQ)}" spellcheck="false" autocomplete="off"></div></div>
    <nav class="pdtabs" aria-label="Browse players">${tabs.map(([k, l]) => `<button data-v="${k}" aria-pressed="${pdView === k}">${l}</button>`).join("")}</nav>
    <div id="plist">${skeleton(6)}</div>`;
  wireLeague(main);
  let T, slate, rows;
  try {
    [playersCache, T, slate] = await Promise.all([playersCache || rest("props_players?select=key,name,team,gp,mpg,ppg,rpg,apg,tpg&limit=2000"), pdTeamsInfo(), pdSlate().catch(() => ({ games: [], opp: {}, label: "Tonight" })), pdPositions().catch(() => null)]);
    rows = playersCache.filter((r) => r.gp >= 3);
  } catch (e) { $("#plist").innerHTML = errorBox(e); return; }
  if (pdView === "tonight" && !slate.games.length && !playerQ) pdView = "teams";
  const draw = () => {
    main.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", String(!playerQ.trim() && b.dataset.v === pdView)));
    const el = $("#plist");
    el.innerHTML = playerQ.trim() ? pdSearch(rows, T, slate, playerQ) : pdView === "teams" ? pdTeamsView(rows, T, slate) : pdView === "leaders" ? pdLeaders(rows) : pdTonight(rows, T, slate);
    el.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => {
      pdTeam = b.dataset.t; store.set("props.pteam", pdTeam);
      if (b.dataset.go) { playerQ = ""; $("#pq").value = ""; pdView = "teams"; store.set("props.pview", "teams"); }
      draw();
      if (pdTeam) $("#pdroster")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    el.querySelectorAll("[data-x]").forEach((b) => b.onclick = () => { const c = b.closest(".pdgame"); c.classList.toggle("open"); b.textContent = c.classList.contains("open") ? "Show top 6" : "Show full rotation"; });
    el.querySelectorAll("[data-s]").forEach((b) => b.onclick = () => { playerSort = b.dataset.s; store.set("props.psort", playerSort); draw(); });
  };
  main.querySelectorAll("[data-v]").forEach((b) => b.onclick = () => { pdView = b.dataset.v; store.set("props.pview", pdView); playerQ = ""; $("#pq").value = ""; draw(); });
  $("#pq").addEventListener("input", (e) => { playerQ = e.target.value; draw(); });
  draw();
}
