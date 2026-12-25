/* Massing numbers: what a massing means for units, people, jobs, students, childcare, trips and parking.
 *
 * Two ways in, both using window.DUF_METRICS (massing_metrics.js, the same engine as the server):
 *  1. The selected scenario: wraps the app's renderSelected() and shows the chain for the scenario card the
 *     user picked, from the units and jobs the app already computes (scenarios.finalize). No editor change needed.
 *  2. Live edits: the massing editor fires
 *       document.dispatchEvent(new CustomEvent("duf:massing-changed", { detail: {
 *         volumes: [{ ring_m: [[x, y], ...] or area_m2, height_m, use, z0 }], lot_m2, limits: { fsr, height_m },
 *         typology, label } }))
 *     after every move, stretch or floor change, and the card updates at once (no server call).
 * The server has the same calculation at POST /api/massing/metrics. */
(function () {
  "use strict";
  const M = () => window.DUF_METRICS;
  const fmt = (n) => (n == null ? "–" : Number(n).toLocaleString("en-CA"));
  const rng = (a) => (a[0] === a[1] ? fmt(a[0]) : `${fmt(a[0])}–${fmt(a[1])}`);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function card() {
    let el = document.getElementById("duf-massing-card");
    if (!el) {
      el = document.createElement("div");
      el.id = "duf-massing-card";
      el.className = "duf-mcard";
      const host = document.getElementById("resultSec") || document.getElementById("panel");
      if (host) host.appendChild(el); else { el.classList.add("floating"); document.body.appendChild(el); }
    }
    return el;
  }

  function render(m, label, how) {
    if (!M()) return;
    const R = M().rates;
    const row = (k, v, src) => `<tr title="${esc(src || "")}"><td>${k}</td><td>${v}</td></tr>`;
    const el = card();
    el.hidden = false;
    el.innerHTML = `<div class="duf-mh"><b>What this massing means</b><span class="duf-how">${esc(how)}</span></div>` +
      (label ? `<div class="duf-ml">${esc(label)}</div>` : "") +
      `<table class="duf-mt">` +
      (m.gfa_m2 != null ? row("Floor area", `${fmt(m.gfa_m2)} m²${m.fsr != null ? ` · FSR ${m.fsr}` : ""}${m.height_m ? ` · ${m.height_m} m` : ""}`) : "") +
      row("Homes", fmt(m.units), m.units_note || R.residential.source) +
      row("People", fmt(m.people), R.persons_per_home.source) +
      row("Jobs", fmt(m.jobs), R.jobs.source) +
      row("School students (K–12)", rng(m.students), R.students_per_home.source) +
      row("Childcare spaces needed", fmt(m.childcare_spaces), R.childcare_spaces_per_new_home.source) +
      row("Trips per day", `${fmt(m.trips_per_day)} <span class="duf-dim">(${fmt(m.car_trips_at_plan_target)} by car at the plan's 80% target)</span>`, R.trips.source) +
      row("Car parking", rng(m.car_parking), R.parking.source) +
      row("Bike parking", rng(m.bike_parking), R.parking.source) +
      `</table>` +
      ((m.checks || []).length ? `<div class="duf-warn">⚠ ${m.checks.map(esc).join("<br>⚠ ")}</div>` : "") +
      `<div class="duf-dim duf-foot">Estimates from planning rates; hover a row for its source.</div>`;
  }

  // small building types count homes, not floor area: a large house is not several homes
  const FIXED = { single: () => 2, house: () => 2, duplex: () => 4, multiplex: (u) => Math.min(6, Math.max(3, u || 0)) };
  const FIXED_NOTE = { single: "a house with a secondary suite: 2 homes", house: "a house with a secondary suite: 2 homes",
    duplex: "a duplex with secondary suites: 4 homes", multiplex: "an R1-1 multiplex: up to 6 homes" };
  // 1. the selected scenario card: the app's units and jobs, carried down the chain
  function fromStats(st, typ) {
    const R = M().rates, res = R.residential;
    const fixed = FIXED[typ] ? FIXED[typ](st.units_est) : null;
    const m = M().fromGfa({ residential: (st.units_est || 0) * res.gross_m2_per_home / res.efficiency },
      { typology: typ === "single" ? "house" : typ, units_fixed: fixed });
    if (fixed != null) m.units_note = FIXED_NOTE[typ];
    m.jobs = st.jobs_est || 0;
    return Object.assign(m, { gfa_m2: st.gfa_m2, fsr: st.fsr_achieved, height_m: st.height_m, checks: st.fsr_infeasible ? ["the FSR target is not reached within the limits"] : [] });
  }
  function onSelected() {
    try {
      const S = (window.__zl || {}).S, sc = S && S.scenarios && S.scenarios.scenarios && S.scenarios.scenarios[S.selected];
      if (sc && sc.stats && M()) render(fromStats(sc.stats, sc.typology || sc.id), sc.label, "selected scenario");
      else { const el = document.getElementById("duf-massing-card"); if (el) el.hidden = true; }
    } catch (_) { /* never break the app's panel */ }
  }
  function wrap() {
    if (typeof window.renderSelected !== "function" || window.renderSelected.__duf) return false;
    const orig = window.renderSelected;
    window.renderSelected = function () { const r = orig.apply(this, arguments); onSelected(); return r; };
    window.renderSelected.__duf = true;
    return true;
  }
  if (!wrap()) { const iv = setInterval(() => { if (wrap()) clearInterval(iv); }, 300); setTimeout(() => clearInterval(iv), 20000); }

  // 2. live edits from the massing editor
  document.addEventListener("duf:massing-changed", (e) => {
    const d = (e && e.detail) || {};
    if (!M() || !Array.isArray(d.volumes)) return;
    render(M().fromVolumes(d.volumes, { typology: d.typology, lot_m2: d.lot_m2, limits: d.limits }), d.label, "live, as you edit");
  });

  window.DUF_MASSING_PANEL = { render, fromStats, onSelected };
})();
