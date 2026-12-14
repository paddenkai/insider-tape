// Shared by weather.html, hoops.html, tennis.html: data loading, the department switcher, the tracked-picks list.
const SUPABASE_URL = "https://xthugqvchaibpynitfnb.supabase.co";
const SUPABASE_KEY = "sb_publishable_hLoM-cCCKQMdqcSWo5vOwQ_Q1Wdy4-o";

async function rest(path) {
  const go = () => fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } });
  let res = await go();
  if (res.status >= 500) { await new Promise((r) => setTimeout(r, 900)); res = await go(); }
  if (!res.ok) throw new Error(`Couldn't load data (HTTP ${res.status}).`);
  return res.json();
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => (v == null ? null : Number(v));
const pct = (p) => (p == null ? "—" : `${Math.round(num(p) * 100)}%`);
const cents = (p) => (p == null ? "—" : `${Math.round(num(p) * 100)}¢`);
const ago = (iso) => {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  return s < 90 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};
const localTime = (iso) => (iso ? new Date(iso).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : "");

async function loadDesk(desk) {
  const [state, picks] = await Promise.all([
    rest(`desk_state?desk=eq.${desk}&key=eq.board&select=data,updated_at`).catch((e) => ({ error: e })),
    rest(`desk_picks?desk=eq.${desk}&order=ts.desc&limit=200`).catch(() => []),
  ]);
  if (state && state.error) return { error: state.error, picks: [] };
  return { board: (state[0] || {}).data || null, updated: (state[0] || {}).updated_at, picks: Array.isArray(picks) ? picks : [] };
}

// Department switcher (same on every desk page)
function deskNav(current) {
  const items = [["props.html", "Prop Tape"], ["weather.html", "Weather"], ["hoops.html", "College hoops"], ["tennis.html", "Tennis"]];
  return `<nav class="desknav" aria-label="Departments">${items.map(([href, label]) =>
    `<a href="${href}"${label === current ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
}

// What tracking mode means, plus the record so far
function modeNote(board, picks, noun) {
  const settled = picks.filter((p) => p.result === "yes" || p.result === "no");
  const won = settled.filter((p) => p.result === p.side).length;
  const flat = settled.reduce((s, p) => {
    const a = num(p.ask), f = 0.07 * a * (1 - a);
    return s + (10 / a) * ((p.result === p.side ? 1 : 0) - a - f);
  }, 0);
  const money = board && board.mode === "money";
  const rec = settled.length
    ? `${settled.length} settled, ${won} won. $10 a pick would be ${flat >= 0 ? "+" : "−"}$${Math.abs(flat).toFixed(2)}`
    : "No settled picks yet";
  return `<p class="mode">${money
    ? `Paper money is on for ${noun}.`
    : `Tracking only: picks are logged at $0 until their record shows an edge. In testing, Kalshi's ${noun} prices were as good as our model.`}
    <span class="rec">${rec}</span></p>`;
}

function picksTable(picks, fmtLabel) {
  if (!picks.length) return `<p class="empty">No picks yet. A pick is logged when our model and Kalshi's price disagree by 10+ points for two scans in a row.</p>`;
  const rows = picks.slice(0, 60).map((p) => {
    const res = p.result === "yes" || p.result === "no" ? (p.result === p.side ? "Won" : "Lost") : p.result === "scalar" ? "Void" : "Open";
    return `<tr><td>${esc(fmtLabel ? fmtLabel(p) : p.label)}</td><td>${p.side === "yes" ? "Yes" : "No"}</td><td class="r">${cents(p.ask)}</td>
      <td class="r">${pct(p.model_prob)}</td><td class="res res-${res.toLowerCase()}">${res}</td><td class="r when">${ago(p.ts)}</td></tr>`;
  }).join("");
  return `<div class="tablewrap"><table class="picks"><thead><tr><th>Pick</th><th>Side</th><th class="r">Price</th><th class="r">Model</th><th>Result</th><th class="r">Logged</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function emptyState(err) {
  return err
    ? `<p class="empty">The department data isn't available yet. It appears once the Mac's departments job has run and the website tables are set up. (${esc(err.message)})</p>`
    : `<p class="empty">Waiting for the first scan from the Mac. The departments job updates this page every few minutes.</p>`;
}

// Tiny line chart: Kalshi price vs our model over time. hist = [[unix, price, model], ...] for the first-named side
function probChart(hist, { w = 560, h = 120, priceColor, modelColor, grid, label = "" } = {}) {
  if (!hist || hist.length < 2) return "";
  const t0 = hist[0][0], t1 = hist[hist.length - 1][0] || t0 + 1;
  const x = (t) => 6 + ((t - t0) / Math.max(t1 - t0, 1)) * (w - 12);
  const y = (p) => 6 + (1 - p) * (h - 12);
  const line = (i) => hist.map((r, k) => `${k ? "L" : "M"}${x(r[0]).toFixed(1)},${y(r[i]).toFixed(1)}`).join("");
  return `<svg class="pchart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">
    <line x1="6" x2="${w - 6}" y1="${y(0.5)}" y2="${y(0.5)}" stroke="${grid}" stroke-dasharray="3 4"/>
    <path d="${line(1)}" fill="none" stroke="${priceColor}" stroke-width="2"/>
    <path d="${line(2)}" fill="none" stroke="${modelColor}" stroke-width="2" stroke-dasharray="5 4"/>
  </svg>`;
}
