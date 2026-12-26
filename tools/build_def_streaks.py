"""Build data/def_streaks.json: for every NBA and NFL team, each game this season and the opposing players who faced
that defense, tagged by ROLE, with their stat lines. The site turns this into "allowed 25+ points to a starting point
guard in 8 straight games" streaks, hit rates and charts. Runs daily on GitHub Actions (.github/workflows/def-streaks.yml).

Roles
  NBA: PG = the starting guard with the most assists per game on the season (runs the offense), SG = other starting
       guards, SF = starting forwards, C = starting centers, BG / BF / BC = guards / forwards / centers off the bench.
  NFL: QB1; RB1, RB2; WR1, WR2, WR3; TE1, TE2 — ranked by season carries (RB) / targets (WR, TE) / attempts (QB)
       among the team's players who played THAT game, so a backup who starts counts as that day's RB1.
       (Slot alignment isn't in free data; WR3 is the usual slot receiver but not always.)
Sources: sportsdataverse NBA player box scores (ESPN), nflverse weekly player stats."""
import csv, io, json, sys, urllib.request, datetime as dt
from collections import defaultdict

def get(url):
    with urllib.request.urlopen(url, timeout=180) as r:
        return r.read().decode("utf-8")

def num(x):
    try: return float(x)
    except (TypeError, ValueError): return 0.0

def short(name):
    p = name.split()
    return (p[0][0] + ". " + " ".join(p[1:])) if len(p) > 1 else name

def truthy(x): return str(x).strip().lower() in ("true", "1", "t")

def build_nba(season):
    rows = [r for r in csv.DictReader(io.StringIO(get(f"https://github.com/sportsdataverse/sportsdataverse-data/releases/download/espn_nba_player_boxscores/player_box_{season}.csv")))
            if r.get("season_type") == "2" and not truthy(r.get("did_not_play")) and num(r.get("minutes")) > 0]
    # season assists per game, to tell the point guard from the other starting guard
    ast, gp = defaultdict(float), defaultdict(int)
    for r in rows: ast[r["athlete_id"]] += num(r["assists"]); gp[r["athlete_id"]] += 1
    apg = {k: ast[k] / gp[k] for k in gp}
    by_team_game = defaultdict(list)
    for r in rows: by_team_game[(r["game_id"], r["team_abbreviation"])].append(r)
    games = defaultdict(lambda: defaultdict(list)); meta = {}; roles = defaultdict(dict); last_date = {}
    for (gid, off), ps in by_team_game.items():
        start_g = sorted([r for r in ps if truthy(r.get("starter")) and (r.get("athlete_position_abbreviation") or "")[:1] == "G"], key=lambda r: -apg.get(r["athlete_id"], 0))
        pg_id = start_g[0]["athlete_id"] if start_g else None
        for r in ps:
            pos = (r.get("athlete_position_abbreviation") or "")[:1]
            if pos not in ("G", "F", "C"): continue
            st = truthy(r.get("starter"))
            role = ("PG" if r["athlete_id"] == pg_id else "SG") if (st and pos == "G") else ("SF" if pos == "F" else "C") if st else "B" + pos
            mins = num(r["minutes"])
            d, de = r["game_date"], r["opponent_team_abbreviation"]
            if mins >= 8:
                games[(de, gid)][role].append([short(r["athlete_display_name"]), int(round(mins))] + [int(num(r[k])) for k in ("points", "rebounds", "assists", "three_point_field_goals_made", "steals", "blocks")])
            meta[(de, gid)] = (d, off)
            # each player's role in his team's most recent game (the player page uses this)
            if d >= last_date.get((off, r["athlete_id"]), ""):
                last_date[(off, r["athlete_id"])] = d
                roles[off][short(r["athlete_display_name"])] = role
    teams = defaultdict(list)
    for (de, gid), by in games.items():
        d, off = meta[(de, gid)]
        teams[de].append({"d": d, "o": off, "p": by})
    for t in teams.values(): t.sort(key=lambda g: g["d"])
    return {"keys": ["min", "pts", "reb", "ast", "fg3", "stl", "blk"], "teams": teams, "roles": roles}

NFL_TEAM = {"LA": "LAR", "WAS": "WSH"}
NFL_K = ("completions", "attempts", "passing_yards", "passing_tds", "carries", "rushing_yards", "rushing_tds", "receptions", "targets", "receiving_yards", "receiving_tds")
def build_nfl(season):
    rows = [r for r in csv.DictReader(io.StringIO(get(f"https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_{season}.csv")))
            if r.get("season_type") == "REG" and r.get("position") in ("QB", "RB", "WR", "TE")]
    usage = defaultdict(float)   # season usage that ranks the depth chart
    for r in rows:
        u = {"QB": "attempts", "RB": "carries", "WR": "targets", "TE": "targets"}[r["position"]]
        usage[r["player_id"]] += num(r[u]) + (num(r["targets"]) * 0.5 if r["position"] == "RB" else 0)
    by_team_game = defaultdict(list)
    for r in rows: by_team_game[(r["game_id"], r["team"])].append(r)
    games = defaultdict(lambda: defaultdict(list)); meta = {}; roles = defaultdict(dict); last_wk = {}
    for (gid, off_raw), ps in by_team_game.items():
        off = NFL_TEAM.get(off_raw, off_raw)
        for pos, depth in (("QB", 1), ("RB", 2), ("WR", 3), ("TE", 2)):
            ranked = sorted([r for r in ps if r["position"] == pos], key=lambda r: -usage[r["player_id"]])
            for i, r in enumerate(ranked[:depth]):
                role = f"{pos}{i + 1}"
                st = [int(num(r.get(k))) for k in NFL_K]
                de = NFL_TEAM.get(r["opponent_team"], r["opponent_team"]); wk = int(r["week"])
                games[(de, gid)][role].append([short(r["player_display_name"])] + st)
                meta[(de, gid)] = (wk, off)
                if wk >= last_wk.get((off, r["player_id"]), 0):
                    last_wk[(off, r["player_id"])] = wk
                    roles[off][short(r["player_display_name"])] = role
    teams = defaultdict(list)
    for (de, gid), by in games.items():
        wk, off = meta[(de, gid)]
        teams[de].append({"w": wk, "o": off, "p": by})
    for t in teams.values(): t.sort(key=lambda g: g["w"])
    return {"keys": ["completions", "passingAttempts", "passingYards", "passingTouchdowns", "rushingAttempts", "rushingYards", "rushingTouchdowns",
                     "receptions", "receivingTargets", "receivingYards", "receivingTouchdowns"], "teams": teams, "roles": roles}

def main(out):
    today = dt.date.today()
    data = {"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    for lg, fn, s in (("nba", build_nba, today.year + 1 if today.month >= 8 else today.year), ("nfl", build_nfl, today.year if today.month >= 3 else today.year - 1)):
        try:
            data[lg] = fn(s)
            print(lg, s, "teams", len(data[lg]["teams"]), "games", sum(len(v) for v in data[lg]["teams"].values()))
        except Exception as e:
            print(lg, "failed:", e, file=sys.stderr)
    with open(out, "w") as f: json.dump(data, f, separators=(",", ":"))

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "data/def_streaks.json")
