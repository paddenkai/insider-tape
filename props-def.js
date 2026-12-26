// ======================================================================== DEFENSE STREAKS (Prop Tape)
// What each defense has given up to each position, game by game: "CHI has allowed a WR 60+ rec yds in 7 straight".
// Data: data/def_streaks.json, rebuilt every morning by .github/workflows/def-streaks.yml.
// Uses globals: $, esc, f1, cget.

let _ds = null;
async function dsLoad() {
  if (_ds && Date.now() - _ds.t < 30 * 60e3) return _ds.p;
  const p = fetch(`data/def_streaks.json?h=${Math.floor(Date.now() / 3600e3)}`).then((r) => { if (!r.ok) throw new Error(`defense file ${r.status}`); return r.json(); });
  _ds = { t: Date.now(), p };
  p.catch(() => { _ds = null; });
  return p;
}
// row layouts (see tools/build_def_streaks.py)
//   nba: [name, min, pts, reb, ast, fg3, stl, blk]
//   nfl: [name, cmp, att, pyds, ptd, car, ryds, rtd, rec, tgt, recyds, rectd]
const DS = {
  nba: { pts: ["Points", 5, (r) => r[2]], reb: ["Rebounds", 2, (r) => r[3]], ast: ["Assists", 2, (r) => r[4]], fg3: ["Threes", 1, (r) => r[5]],
    stl: ["Steals", 1, (r) => r[6]], blk: ["Blocks", 1, (r) => r[7]], pra: ["Pts+Reb+Ast", 5, (r) => r[2] + r[3] + r[4]], pr: ["Pts+Reb", 5, (r) => r[2] + r[3]],
    pa: ["Pts+Ast", 5, (r) => r[2] + r[4]], ra: ["Reb+Ast", 2, (r) => r[3] + r[4]], sb: ["Steals+Blocks", 1, (r) => r[6] + r[7]] },
  nfl: { passingYards: ["Pass yds", 25, (r) => r[3]], passingTouchdowns: ["Pass TDs", 1, (r) => r[4]], completions: ["Completions", 5, (r) => r[1]],
    passingAttempts: ["Pass attempts", 5, (r) => r[2]], rushingYards: ["Rush yds", 10, (r) => r[6]], rushingAttempts: ["Carries", 5, (r) => r[5]],
    receptions: ["Receptions", 1, (r) => r[8]], receivingYards: ["Rec yds", 10, (r) => r[10]], receivingTargets: ["Targets", 1, (r) => r[9]],
    anytd: ["Anytime TD", 1, (r) => r[7] + r[11]], rry: ["Rush+Rec yds", 10, (r) => r[6] + r[10]] },
};
// roles (see tools/build_def_streaks.py) and the stats that make sense for each
const DS_ROLE_STATS = {
  PG: ["pts", "ast", "fg3", "pa", "pra", "reb", "stl"], SG: ["pts", "fg3", "ast", "reb", "pra", "stl"], BG: ["pts", "fg3", "ast", "pra"],
  SF: ["pts", "reb", "ast", "fg3", "pra", "pr", "blk"], BF: ["pts", "reb", "fg3", "pr"], C: ["pts", "reb", "ast", "pra", "pr", "blk"], BC: ["pts", "reb", "pr", "blk"],
  QB1: ["passingYards", "passingTouchdowns", "completions", "rushingYards"], RB1: ["rushingYards", "rushingAttempts", "receptions", "receivingYards", "anytd", "rry"],
  RB2: ["rushingYards", "rushingAttempts", "receptions", "anytd"], WR1: ["receptions", "receivingYards", "receivingTargets", "anytd"],
  WR2: ["receptions", "receivingYards", "receivingTargets", "anytd"], WR3: ["receptions", "receivingYards", "receivingTargets", "anytd"],
  TE1: ["receptions", "receivingYards", "receivingTargets", "anytd"], TE2: ["receptions", "receivingYards", "anytd"],
};
const DS_ROLE = { PG: "starting point guard", SG: "starting shooting guard", SF: "starting forward", C: "starting center", BG: "bench guard", BF: "bench forward", BC: "bench center",
  QB1: "starting QB", RB1: "lead RB (RB1)", RB2: "RB2", WR1: "WR1", WR2: "WR2", WR3: "WR3 (usually the slot)", TE1: "TE1", TE2: "TE2" };
const DS_ROLE_SHORT = { PG: "starting PG", SG: "starting SG", SF: "starting F", C: "starting C", BG: "bench G", BF: "bench F", BC: "bench C",
  QB1: "QB1", RB1: "RB1", RB2: "RB2", WR1: "WR1", WR2: "WR2", WR3: "WR3", TE1: "TE1", TE2: "TE2" };
const DS_CARD_ROLES = { nba: ["PG", "SG", "SF", "C", "BG"], nfl: ["QB1", "RB1", "WR1", "WR2", "WR3", "TE1"] };
// this player's role in his team's most recent game
function dsRole(D, lg, name, team) {
  const p = (name || "").split(" "), sh = p.length > 1 ? `${p[0][0]}. ${p.slice(1).join(" ")}` : name;
  return D?.[lg]?.roles?.[team]?.[sh] || null;
}
// per game: the best line any player at `pos` put up against `team`, and who
function dsSeries(D, lg, team, pos, k) {
  const games = D?.[lg]?.teams?.[team];
  const f = DS[lg][k]?.[2];
  if (!games || !f) return [];
  return games.map((g) => {
    const ps = g.p[pos] || [];
    let top = 0, who = "", tot = 0;
    for (const r of ps) { const v = f(r); tot += v; if (v > top) { top = v; who = r[0]; } }
    return { when: g.d || `Wk ${g.w}`, o: g.o, top, who, tot };
  });
}
function dsStreak(s, L) { let n = 0; for (let i = s.length - 1; i >= 0 && s[i].top >= L; i--) n++; return n; }
// what the average defense allows each role (the opposing player's line), to judge whether a streak is a real weakness
const _dsLA = new Map();
function dsLeagueAvg(D, lg, role, k) {
  const key = `${lg}:${role}:${k}`;
  if (_dsLA.has(key)) return _dsLA.get(key);
  let sum = 0, n = 0;
  for (const t of Object.keys(D?.[lg]?.teams || {})) for (const x of dsSeries(D, lg, t, role, k)) if (x.who) { sum += x.top; n++; }
  const v = n ? sum / n : 0;
  _dsLA.set(key, v);
  return v;
}
// headline streaks for one defense vs one role: the highest line it has allowed in `min`+ straight games, per stat,
// kept only when that line is at least about what the average defense allows the role (so it's a real weakness)
function dsHeadlines(D, lg, team, pos, min = 4) {
  const out = [];
  for (const k of DS_ROLE_STATS[pos] || []) {
    const [label, step] = DS[lg][k], s = dsSeries(D, lg, team, pos, k).filter((x) => x.who);
    if (s.length < 4) continue;
    let best = null;
    for (let L = step; L <= Math.max(...s.map((x) => x.top)); L += step) { const n = dsStreak(s, L); if (n >= min) best = { L, n }; else if (best) break; }
    const la = dsLeagueAvg(D, lg, pos, k);
    if (!best || !la || best.L < 0.9 * la) continue;
    out.push({ k, label, L: best.L, n: best.n, all: best.n === s.length, games: s.length, la, score: (best.L / la) * Math.min(best.n, 12) });
  }
  return out.sort((a, b) => b.score - a.score);
}
function dsChip(h, pos, lg) {
  const short = { pts: "PTS", reb: "REB", ast: "AST", fg3: "3PM", stl: "STL", blk: "BLK", pra: "PRA", pr: "P+R", pa: "P+A", ra: "R+A", sb: "S+B", passingYards: "PASS YDS",
    passingTouchdowns: "PASS TD", completions: "CMP", passingAttempts: "ATT", rushingYards: "RUSH YDS", rushingAttempts: "CARRIES", receptions: "REC", receivingYards: "REC YDS",
    receivingTargets: "TGT", anytd: "TD", rry: "RUSH+REC" }[h.k] || h.label;
  return `<span class="dsc"><b>${h.L}+ ${short}</b> to the ${DS_ROLE_SHORT[pos] || pos} · ${h.all ? `every game (${h.n})` : `${h.n} straight`}</span>`;
}

// ---------- player page block: what tonight's defense allows to his position at this line ----------
function dsBlock(D, lg, opp, pos, k, L, hisStreak) {
  const def = DS[lg][k];
  if (!def || !opp || !pos) return "";
  const s = dsSeries(D, lg, opp, pos, k);
  if (s.length < 3) return "";
  const [label] = def, rate = (a) => a.length ? { h: a.filter((x) => x.top >= L).length, n: a.length } : null;
  const cell = (x) => x ? `<td class="hc" style="--r:${x.h / x.n}"><b>${Math.round(x.h / x.n * 100)}%</b><small>${x.h}/${x.n}</small></td>` : `<td class="hc na">—</td>`;
  const st = dsStreak(s, L), last = s.slice(-12), mx = Math.max(L * 1.25, ...last.map((x) => x.top), 1);
  const avgTop = s.reduce((a, x) => a + x.top, 0) / s.length, avgTot = s.reduce((a, x) => a + x.tot, 0) / s.length;
  const posN = DS_ROLE[pos] || pos;
  const both = hisStreak != null ? `<p class="dsboth"><b>Both sides:</b> he's cleared ${L}+ in <b>${hisStreak}</b> straight; ${esc(opp)} has allowed the opposing ${posN} ${L}+ in <b>${st}</b> straight.</p>` : "";
  return `<div class="dsblock">
    <div class="dshead"><b>${esc(opp)} vs the ${posN}</b><span>${label}, ${L}+ line · the opposing ${posN} each game (his role)</span></div>
    ${both}
    <table class="hgrid dsgrid"><thead><tr><th></th><th>Last 5</th><th>Last 10</th><th>Season</th><th>Streak</th></tr></thead><tbody>
      <tr><th>Allowed ${L}+</th>${cell(rate(s.slice(-5)))}${cell(rate(s.slice(-10)))}${cell(rate(s))}<td class="hc" style="--r:${Math.min(1, st / 8)}"><b>${st}</b><small>straight</small></td></tr></tbody></table>
    <div class="havg ds"><span><b>${f1(avgTop)}</b>allowed a game</span><span><b>${f1(s.slice(-5).reduce((a, x) => a + x.top, 0) / Math.min(5, s.length))}</b>last 5</span><span><b>${f1(s.slice(-10).reduce((a, x) => a + x.top, 0) / Math.min(10, s.length))}</b>last 10</span></div>
    <figure class="hbars ds" aria-label="${label} by the opposing ${posN} against ${esc(opp)}, last ${last.length} games">
      <div class="hplot"><div class="hline" style="bottom:${L / mx * 100}%"><span>${L}+</span></div>
      ${last.map((x) => `<div class="hb" style="width:${100 / last.length}%" title="${esc(x.when)} vs ${esc(x.o)}: ${esc(x.who)} ${x.top}"><i class="${x.top >= L ? "h" : "m"}" style="height:${Math.max(1.5, x.top / mx * 100)}%"><em>${x.top}</em></i></div>`).join("")}</div>
      <div class="hx">${last.map((x) => `<span style="width:${100 / last.length}%">${esc(x.o)}</span>`).join("")}</div>
      <div class="hx who">${last.map((x) => `<span style="width:${100 / last.length}%">${esc((x.who || "").split(" ").slice(-1)[0])}</span>`).join("")}</div>
      <figcaption>${label} by the opposing ${posN} against ${esc(opp)}, last ${last.length} games, with who it was. Green cleared ${L}+.</figcaption></figure></div>`;
}
