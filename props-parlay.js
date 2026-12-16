// ======================================================================== PARLAY BUILDER (Prop Tape, NBA)
// Kai's method, in one place: for each leg, how often the player has cleared that number this season and in his last
// 10, our model's chance tonight (matchup + minutes, the same projection as the game page's "model's read"), and a
// blend that leans on the model when the season sample is small. The slip multiplies the legs into a true chance and
// compares it with the price Kalshi quotes for the combo.
// Uses globals from props.html / props-games.js: $, esc, num, rest, cget, site, nv, nkey, ppLink, injStatus,
// projPlayer, probOver, posOf, chip, ord, store, ESPN_API, ESPN_WEB, skeleton.

const PL_LINES = { pts: [10, 15, 20, 25, 30, 35, 40], reb: [2, 4, 6, 8, 10, 12, 14], ast: [2, 4, 6, 8, 10, 12], fg3: [1, 2, 3, 4, 5], pra: [10, 15, 20, 25, 30, 35, 40, 45, 50] };
const PL_NAME = { pts: "points", reb: "rebounds", ast: "assists", fg3: "threes", pra: "points + rebounds + assists" };
const PL_SHORT = { pts: "PTS", reb: "REB", ast: "AST", fg3: "3PM", pra: "PRA" };
const PL_PRIOR = 6;            // the model counts as 6 games when blending with his record
let PL = { legs: [], cost: "", pay: "", game: null, player: null, stat: "pts", ctx: null };
try { Object.assign(PL, JSON.parse(localStorage.getItem("props.parlay") || "{}"), { game: null, player: null, ctx: null }); } catch (e) { /* private mode */ }
const plSave = () => { try { localStorage.setItem("props.parlay", JSON.stringify({ legs: PL.legs, cost: PL.cost, pay: PL.pay, stat: PL.stat })); } catch (e) { /* ignore */ } };

// ---------- data ----------
async function plTonight() {
  if (PL.ctx && Date.now() - PL.ctx.at < 10 * 60e3) return PL.ctx;
  const day = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const now = new Date();
  let games = [];
  for (const d of [now, new Date(now.getTime() + 86400e3)]) {
    const sb = await cget(`${ESPN_API.nba}/scoreboard?dates=${day(d)}`, 120e3).catch(() => null);
    games = (sb?.events || []).map((e) => {
      const c = e.competitions[0], H = c.competitors.find((t) => t.homeAway === "home"), A = c.competitors.find((t) => t.homeAway === "away");
      return { id: e.id, date: e.date, state: c.status?.type?.state, A, H };
    }).filter((g) => g.state !== "post");
    if (games.length) break;      // late at night: tomorrow's slate
  }
  const [players, dvp, sums] = await Promise.all([site("nba:players"), site("nba:dvp"),
    Promise.all(games.map((g) => cget(`${ESPN_API.nba}/summary?event=${g.id}`, 300e3).catch(() => null)))]);
  games.forEach((g, i) => { g.injuries = sums[i]?.injuries || []; });
  PL.ctx = { at: Date.now(), games, players: players || {}, dvp: dvp || {} };
  return PL.ctx;
}
function plRoster(ctx, g, t, opp) {
  const ab = nv("nba", t.team.abbreviation), oppDef = ctx.dvp.teams?.[nv("nba", opp.team.abbreviation)];
  return Object.entries(ctx.players).filter(([id, p]) => id !== "_at" && p.t === ab && p.gp >= 3 && p.min >= 12)
    .sort((x, y) => y[1].min - x[1].min).slice(0, 10)
    .map(([id, p]) => ({ id, p, g, team: t, opp, oppDef, inj: injStatus(g.injuries, p.n) }));
}
const _plLogs = new Map();
async function plLog(id) {
  if (_plLogs.has(id)) return _plLogs.get(id);
  const now = new Date(), season = now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear();
  const gl = await cget(`${ESPN_WEB.nba}/athletes/${id}/gamelog?season=${season}`, 3600e3).catch(() => null);
  const out = [];
  if (gl && gl.events) {
    const L = gl.labels || [], ix = (k) => L.indexOf(k);
    for (const stp of gl.seasonTypes || []) {
      if (!/regular/i.test(stp.displayName || "")) continue;
      for (const cat of stp.categories || []) for (const e of cat.events || []) {
        const ev = gl.events[e.eventId], s = e.stats || [];
        if (!ev) continue;
        const pts = +s[ix("PTS")], reb = +s[ix("REB")], ast = +s[ix("AST")], fg3 = parseInt(String(s[ix("3PT")] || "0").split("-")[0], 10), min = +s[ix("MIN")];
        if (isNaN(pts) || !(min > 0)) continue;
        out.push({ d: ev.gameDate, opp: ev.opponent?.abbreviation, home: ev.atVs !== "@", min, pts, reb, ast, fg3, pra: pts + reb + ast });
      }
    }
  }
  out.sort((a, b) => (a.d < b.d ? -1 : 1));
  _plLogs.set(id, out);
  return out;
}
function plModel(r, k, line) {
  if (k === "pra" || !r.oppDef) return null;
  const pr = projPlayer(r.p, r.oppDef);
  return { p: probOver(k, pr[k], line), proj: pr[k], rk: pr.f[k]?.rk };
}
function plLeg(r, log, k, line) {
  const hits = log.map((g) => g[k] >= line), n = hits.length, h = hits.filter(Boolean).length;
  const l10 = hits.slice(-10), m = plModel(r, k, line);
  const prior = m ? m.p : 0.5, pri = m ? PL_PRIOR : 2;
  const blend = (h + prior * pri) / (n + pri);
  return { n, h, l10h: l10.filter(Boolean).length, l10n: l10.length, dots: hits, model: m ? m.p : null, proj: m ? m.proj : null, rk: m ? m.rk : null, chance: Math.min(0.97, blend) };
}

// ---------- view ----------
function plDots(dots) {
  return `<span class="pdots" aria-label="${dots.filter(Boolean).length} of ${dots.length} games">${dots.map((x) => `<i class="${x ? "h" : "m"}"></i>`).join("")}</span>`;
}
function plPct(x) { return x == null ? "—" : `${Math.round(x * 100)}%`; }
async function renderParlay() {
  const main = $("#main");
  main.innerHTML = `<h2 class="sec">Parlay builder <span>how often each leg has hit, what the model says tonight, and whether Kalshi's combo price is worth it</span></h2><div id="pl">${skeleton(3)}</div>`;
  let ctx;
  try { ctx = await plTonight(); } catch (e) { $("#pl").innerHTML = `<div class="card note">Couldn't load tonight's games. ${esc(e.message)}</div>`; return; }
  plDraw(ctx);
}
function plDraw(ctx) {
  const el = $("#pl");
  if (!el) return;
  if (!ctx.games.length) { el.innerHTML = `<div class="card note">No NBA games on the schedule today or tomorrow.</div>`; return; }
  const g = ctx.games.find((x) => x.id === PL.game) || null;
  const roster = g ? [...plRoster(ctx, g, g.A, g.H), ...plRoster(ctx, g, g.H, g.A)] : [];
  const r = roster.find((x) => x.id === PL.player) || null;
  el.innerHTML = `<div class="plgrid">
    <div class="card"><div class="plh">Add a leg</div>
      <div class="plgames">${ctx.games.map((x) => `<button class="plg ${x.id === PL.game ? "on" : ""}" data-g="${x.id}">${esc(x.A.team.abbreviation)} @ ${esc(x.H.team.abbreviation)}<small>${new Date(x.date).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small></button>`).join("")}</div>
      ${g ? `<div class="plroster">${roster.map((x) => `<button class="plp ${x.id === PL.player ? "on" : ""}" data-p="${x.id}" ${x.inj && /out|doubtful/i.test(x.inj) ? "disabled" : ""}>${chip(x.team.team.abbreviation, x.team.team.color, x.team.team.alternateColor, "sm")} ${esc(x.p.n)}${x.inj ? ` <span class="pill q">${esc(x.inj)}</span>` : ""}</button>`).join("")}</div>` : `<p class="note">Pick a game.</p>`}
      ${r ? `<div class="plstats">${Object.keys(PL_LINES).map((k) => `<button class="pls ${k === PL.stat ? "on" : ""}" data-s="${k}">${PL_SHORT[k]}</button>`).join("")}</div><div id="plladder">${skeleton(2)}</div>` : ""}
      <button class="plauto" id="plAuto">Build me a safe one</button><div id="plautoOut"></div>
    </div>
    <div class="card" id="plslip"></div></div>
    <p class="note">Season = this regular season. Our chance blends his record with the model (the model counts as ${PL_PRIOR} games), so a 10-for-10 on a thin sample doesn't read as 100%, and no leg goes above 97% (he can get hurt or sit). The combo chance multiplies the legs, which assumes they're independent: legs from the same game tend to win or lose together.</p>`;
  el.querySelectorAll("[data-g]").forEach((b) => b.onclick = () => { PL.game = b.dataset.g; PL.player = null; plDraw(ctx); });
  el.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => { PL.player = b.dataset.p; plDraw(ctx); });
  el.querySelectorAll("[data-s]").forEach((b) => b.onclick = () => { PL.stat = b.dataset.s; plSave(); plDraw(ctx); });
  $("#plAuto").onclick = () => plAuto(ctx);
  plSlip();
  if (r) plLadder(r);
}
async function plLadder(r) {
  const el = $("#plladder");
  const log = await plLog(r.id);
  if (!el) return;
  if (!log.length) { el.innerHTML = `<p class="note">No games logged for him this season.</p>`; return; }
  const k = PL.stat, avg = log.reduce((a, g) => a + g[k], 0) / log.length;
  const rows = PL_LINES[k].filter((L) => L <= Math.max(...log.map((g) => g[k])) + 1).map((L) => {
    const leg = plLeg(r, log, k, L);
    return `<tr><td><b>${L}+</b></td><td>${plDots(leg.dots)}</td><td class="r">${leg.h}/${leg.n}</td><td class="r">${leg.l10h}/${leg.l10n}</td><td class="r">${plPct(leg.model)}</td>
      <td class="r"><b class="${leg.chance >= 0.9 ? "pos" : leg.chance < 0.6 ? "neg" : ""}">${plPct(leg.chance)}</b></td><td><button class="pladd" data-l="${L}">Add</button></td></tr>`;
  }).join("");
  el.innerHTML = `<p class="note" style="margin:8px 0">${esc(r.p.n)} averages ${avg.toFixed(1)} ${PL_NAME[k]} (${log.length} games).${k !== "pra" && r.oppDef ? ` Tonight vs ${esc(r.opp.team.abbreviation)}` : ""}${plModel(r, k, 1)?.proj ? `: projects ${plModel(r, k, 1).proj.toFixed(1)}` : ""}.</p>
    <div style="overflow-x:auto"><table class="ladder"><thead><tr><th>Line</th><th>Every game, oldest → newest (green = hit)</th><th class="r">Season</th><th class="r">Last 10</th><th class="r">Model</th><th class="r">Our chance</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  el.querySelectorAll("[data-l]").forEach((b) => b.onclick = () => {
    const L = +b.dataset.l, leg = plLeg(r, log, k, L);
    PL.legs = PL.legs.filter((x) => !(x.pid === r.id && x.k === k));
    PL.legs.push({ pid: r.id, name: r.p.n, team: r.team.team.abbreviation, game: r.g.id, gname: `${r.g.A.team.abbreviation} @ ${r.g.H.team.abbreviation}`, k, L, ...leg });
    plSave(); plSlip();
  });
}
function plSlip() {
  const el = $("#plslip");
  if (!el) return;
  const legs = PL.legs;
  if (!legs.length) { el.innerHTML = `<div class="plh">Your parlay</div><p class="note">Add legs from the left, or tap "Build me a safe one".</p>`; return; }
  const p = legs.reduce((a, l) => a * l.chance, 1);
  const byGame = {}; legs.forEach((l) => (byGame[l.game] = (byGame[l.game] || 0) + 1));
  const same = Object.values(byGame).some((n) => n > 1);
  el.innerHTML = `<div class="plh">Your parlay <span>${legs.length} leg${legs.length > 1 ? "s" : ""}</span></div>
    <ul class="pllegs">${legs.map((l, i) => `<li><div><b>${esc(l.name)} ${l.L}+ ${PL_NAME[l.k]}</b><small>${esc(l.gname)} · season ${l.h}/${l.n} · last 10 ${l.l10h}/${l.l10n} · model ${plPct(l.model)}${byGame[l.game] > 1 ? ` · <span class="neg">same game</span>` : ""}</small>${plDots(l.dots)}</div>
      <div class="r"><b class="${l.chance >= 0.9 ? "pos" : l.chance < 0.6 ? "neg" : ""}">${plPct(l.chance)}</b><button class="plx" data-x="${i}" aria-label="Remove">×</button></div></li>`).join("")}</ul>
    <div class="plsum"><div><b>${plPct(p)}</b>chance all ${legs.length} hit</div><div><b>${p > 0 ? (1 / p).toFixed(2) : "—"}×</b>fair payout</div><div><b>$${p > 0 ? (10 / p).toFixed(2) : "—"}</b>fair payout on $10</div></div>
    ${same ? `<p class="note neg">Some legs share a game. They tend to hit or miss together (a blowout benches everyone), so the real chance is less certain than this number.</p>` : ""}
    <div class="plk"><label>Kalshi cost $<input inputmode="decimal" id="plCost" value="${esc(PL.cost)}" placeholder="50.00"></label><label>Payout $<input inputmode="decimal" id="plPay" value="${esc(PL.pay)}" placeholder="134.73"></label></div>
    <div id="plverd"></div>
    <button class="plclear" id="plClear">Clear parlay</button>`;
  el.querySelectorAll("[data-x]").forEach((b) => b.onclick = () => { PL.legs.splice(+b.dataset.x, 1); plSave(); plSlip(); });
  const upd = () => { PL.cost = $("#plCost").value; PL.pay = $("#plPay").value; plSave(); plVerdict(p); };
  $("#plCost").oninput = upd; $("#plPay").oninput = upd;
  plVerdict(p);
  $("#plClear").onclick = () => { PL.legs = []; plSave(); plSlip(); };
}
function plVerdict(p) {
  const el = $("#plverd");
  if (!el) return;
  const cost = parseFloat(PL.cost), pay = parseFloat(PL.pay);
  if (!(cost > 0 && pay > cost)) { el.innerHTML = `<p class="note">Enter the combo's cost and payout from Kalshi to see if the price is worth it.</p>`; return; }
  const implied = cost / pay, ev = p * pay - cost, d = p - implied;
  const money = `${ev >= 0 ? "+" : "−"}$${Math.abs(ev).toFixed(2)}`;
  el.innerHTML = d >= 0.05 ? `<div class="plv good">Worth it: we say ${plPct(p)}, Kalshi's price says ${plPct(implied)}. Expected profit ${money} on $${cost.toFixed(2)}.</div>`
    : d >= -0.02 ? `<div class="plv">About fair: we say ${plPct(p)}, Kalshi's price says ${plPct(implied)}. Expected ${money}.</div>`
    : `<div class="plv bad">Kalshi's price is too short: we say ${plPct(p)}, the price needs ${plPct(implied)}. Expected ${money}.</div>`;
}
async function plAuto(ctx) {
  const out = $("#plautoOut");
  out.innerHTML = `<p class="note">Checking every rotation player in tonight's games…</p>`;
  const pool = [];
  for (const g of ctx.games) for (const [t, o] of [[g.A, g.H], [g.H, g.A]]) pool.push(...plRoster(ctx, g, t, o).filter((r) => !(r.inj && /out|doubtful|questionable/i.test(r.inj))).slice(0, 7));
  const logs = [];
  for (let i = 0; i < pool.length; i += 12) {
    logs.push(...await Promise.all(pool.slice(i, i + 12).map((r) => plLog(r.id))));
    out.innerHTML = `<p class="note">Checking tonight's rotation players: ${Math.min(i + 12, pool.length)} of ${pool.length}…</p>`;
  }
  const cands = [];
  pool.forEach((r, i) => {
    const log = logs[i];
    if (log.length < 8) return;
    for (const k of ["pts", "reb", "ast", "fg3", "pra"]) {
      // the highest line he clears nearly every time — a "safe" leg that still pays something
      let best = null;
      for (const L of PL_LINES[k]) {
        const leg = plLeg(r, log, k, L);
        if (leg.chance >= 0.9 && leg.l10h === leg.l10n && (leg.model == null || leg.model >= 0.85)) best = { r, k, L, leg };
      }
      if (best) cands.push(best);
    }
  });
  // one leg per game, the surest first; prefer bigger lines when equally sure
  cands.sort((a, b) => b.leg.chance - a.leg.chance || b.L - a.L);
  const picked = [], used = new Set();
  for (const c of cands) { if (used.has(c.r.g.id)) continue; picked.push(c); used.add(c.r.g.id); if (picked.length >= 6) break; }
  if (!picked.length) { out.innerHTML = `<p class="note">Nothing tonight clears the bar (90%+ blended, 10 for 10 lately, model 85%+).</p>`; return; }
  PL.legs = picked.map((c) => ({ pid: c.r.id, name: c.r.p.n, team: c.r.team.team.abbreviation, game: c.r.g.id, gname: `${c.r.g.A.team.abbreviation} @ ${c.r.g.H.team.abbreviation}`, k: c.k, L: c.L, ...c.leg }));
  plSave();
  out.innerHTML = `<p class="note">Picked the surest leg from each of ${picked.length} games: 90%+ blended chance, hit in each of his last 10, model 85%+. Remove any you don't like.</p>`;
  plSlip();
}
