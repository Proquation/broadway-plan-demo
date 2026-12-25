/* From a massing to its consequences, in the browser: floor area -> units -> people -> jobs -> students ->
 * childcare -> trips -> parking. The same engine as scripts/growth_chain.py (tests/test_growth_chain.py checks they
 * agree); rates come from model/growth_rates.json, written in below by scripts/sync_metrics_js.py.
 *
 * window.DUF_METRICS.fromVolumes(volumes, {typology, lot_m2, limits: {fsr, height_m}, isNew})
 *   volumes: [{area_m2, height_m, use: "residential"|"retail"|"office"|"industrial", z0}]
 * window.DUF_METRICS.fromGfa({residential, retail, office, industrial}, {typology, isNew})
 * An editor calls fromVolumes after every change (move, stretch, add a floor) to update its numbers. */
(function () {
  "use strict";
  const RATES = /*RATES*/{"meta": {"what": "Rates that turn a massing (floor area by use) into units, people, jobs, students, childcare, trips and parking. Read by scripts/growth_chain.py and patch/massing_metrics.js, so the server and the browser agree.", "status": "defaults for exploration; every rate is an assumption with a source, shown with the result", "version": 1}, "storey_height_m": {"residential": 3.0, "retail": 4.5, "office": 4.0, "industrial": 6.0, "source": "the Map Explorer's scenarios.py (F2F: residential 3.0 m; retail, office and industrial from data/typology_presets.json; 4.5 m ground retail as broadway_massing.RETAIL_H)"}, "residential": {"efficiency": 0.85, "gross_m2_per_home": 85.0, "source": "the Map Explorer's planning estimate (scenarios.finalize units_est) and compare_scenarios.py: 85 m2 gross per home at 85% efficiency"}, "jobs": {"office": {"efficiency": 0.82, "m2_per_job": 20.0}, "retail": {"m2_per_job": 45.0}, "industrial": {"m2_per_job": 60.0}, "source": "the Map Explorer's scenarios.finalize jobs_est (office 82% efficiency, 20 m2 per job; retail 45 m2; industrial 60 m2)"}, "persons_per_home": {"new": 1.54, "today": 1.77, "source": "new: the Broadway Plan's own growth estimate, up to 64,000 residents for up to 41,500 homes (PDF p.46, Figure 5.3); today: 2021 census in the plan area, 80,383 people in 45,402 occupied dwellings (dissemination areas)"}, "students_per_home": {"ground_oriented": [0.22, 0.26], "apartment": [0.04, 0.08], "source": "North Vancouver School District (SD44) yield factors, K-12 students per unit: townhouses 0.22-0.26, apartments 0.04-0.08 (sd44.ca catchment reviews); the Vancouver School Board does not publish its yields", "check": "the Broadway Plan anticipates one additional elementary school for 300-550 students over 30 years (PDF p.498)"}, "childcare_spaces_per_new_home": {"value": 0.06, "source": "derived from the Broadway Plan: about 890 new spaces for ages 0-4 meet about 36% of the need from growth (PDF p.484), i.e. about 2,470 spaces for up to 41,500 new homes"}, "trips": {"per_person_per_day": 3.1, "sustainable_share_target": 0.8, "source": "City of Vancouver 2025 Transportation Survey: 3.1 trips per person per day; Broadway Plan target: 80% of trips by walking, rolling, cycling and transit (PDF p.492)"}, "parking": {"car_per_home": [0.0, 1.15], "visitor_per_home": [0.05, 0.1], "bike_class_a_per_home": [1.5, 2.5], "source": "as compare_scenarios.py: Council removed residential parking minimums (2024); built rates from the City's Nov 15 2023 presentation; Parking By-law visitor and bicycle rates"}, "ground_oriented_typologies": ["house", "duplex", "multiplex", "townhouse"]}/*END RATES*/;
  const USES = ["residential", "retail", "office", "industrial"];
  const floors = (h, use) => Math.max(1, Math.floor(+h / RATES.storey_height_m[use] + 1e-6));
  function ringArea(ring) {                     // footprint outline [[x, y], ...] in metres (shoelace)
    let s = 0;
    for (let i = 0; i < (ring || []).length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; s += a[0] * b[1] - b[0] * a[1]; }
    return Math.abs(s) / 2;
  }
  function gfaByUse(volumes) {
    const out = { residential: 0, retail: 0, office: 0, industrial: 0 };
    for (const v of volumes || []) {
      const a = v.area_m2 != null ? +v.area_m2 : ringArea(v.ring_m), h = +v.height_m;
      if (!(a > 0) || !(h > 0) || !(v.use in out)) continue;
      out[v.use] += a * floors(h, v.use);
    }
    return out;
  }
  function fromGfa(g, opt) {
    opt = opt || {};
    const R = RATES, res = R.residential, J = R.jobs, T = R.trips, P = R.parking;
    const units = opt.units_fixed != null ? +opt.units_fixed : Math.round((g.residential || 0) * res.efficiency / res.gross_m2_per_home);
    const jobs = Math.round((g.office || 0) * J.office.efficiency / J.office.m2_per_job + (g.retail || 0) / J.retail.m2_per_job
      + (g.industrial || 0) / J.industrial.m2_per_job);
    const people = Math.round(units * R.persons_per_home[opt.isNew === false ? "today" : "new"]);
    const ground = R.ground_oriented_typologies.includes(opt.typology || "apartment");
    const sy = R.students_per_home[ground ? "ground_oriented" : "apartment"];
    const trips = Math.round(people * T.per_person_per_day);
    return {
      units, people, jobs,
      students: [Math.round(units * sy[0]), Math.round(units * sy[1])],
      childcare_spaces: Math.round(units * R.childcare_spaces_per_new_home.value),
      trips_per_day: trips,
      car_trips_at_plan_target: Math.round(trips * (1 - T.sustainable_share_target)),
      car_parking: [Math.round(units * (P.car_per_home[0] + P.visitor_per_home[0])), Math.round(units * (P.car_per_home[1] + P.visitor_per_home[1]))],
      bike_parking: [Math.round(units * P.bike_class_a_per_home[0]), Math.round(units * P.bike_class_a_per_home[1])],
    };
  }
  function fromVolumes(volumes, opt) {
    opt = opt || {};
    const g = gfaByUse(volumes), total = USES.reduce((s, u) => s + g[u], 0);
    const height = Math.max(0, ...(volumes || []).map((v) => (+v.z0 || 0) + (+v.height_m || 0)));
    const byUse = {};
    USES.forEach((u) => { if (g[u]) byUse[u] = Math.round(g[u]); });
    const lot = +opt.lot_m2 || 0, lim = opt.limits || {}, checks = [];
    if (lot && lim.fsr != null && total > lim.fsr * lot + 1e-6) checks.push(`over the FSR limit: ${(total / lot).toFixed(2)} > ${lim.fsr}`);
    if (lim.height_m != null && height > lim.height_m + 1e-6) checks.push(`over the height limit: ${height.toFixed(1)} m > ${lim.height_m} m`);
    return Object.assign({ gfa_m2: Math.round(total), gfa_by_use: byUse, height_m: Math.round(height * 10) / 10,
      fsr: lot ? Math.round(total / lot * 100) / 100 : null }, fromGfa(g, opt), { checks });
  }
  const api = { rates: RATES, floors, ringArea, gfaByUse, fromGfa, fromVolumes };
  if (typeof window !== "undefined") window.DUF_METRICS = api;
  if (typeof module !== "undefined") module.exports = api;
})();
