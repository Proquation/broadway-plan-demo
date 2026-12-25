/* Simple typology massings on a rectangular site, in the browser: the same library as scripts/typology_massing.py
 * (tests/test_growth_chain.py checks they agree). x runs along the street (0..W), y back from it (0..D).
 * window.DUF_TYPOLOGY.massing(typ, W, D, storeys, fsrCap, retail) -> {volumes, gfa_m2, fsr, notes, units_fixed, ...} */
(function () {
  "use strict";
  const PODIUM_MAX_DEPTH = 22.9, TOWER_FRONT = 3.7, TOWER_SIDE = 12.2, TOWER_REAR = 9.1;
  const PLATE_MAX_M2 = 669.0, PLATE_MAX_DIM = 29.0, MIN_TOWER_DIM = 15.0, MIDRISE_CAP_M = 47.0, LOWRISE_CAP_M = 23.0;
  const RETAIL_H = 4.5, RES_H = 3.0, FRONT_YARD = 3.7, REAR_YARD = 3.0, SIDE_YARD = 1.2;
  const TYPOLOGIES = ["house", "multiplex", "townhouse", "lowrise", "midrise", "tower"];
  const r2 = (x) => Math.round(x * 100) / 100;
  const vol = (x0, y0, x1, y1, h, use = "residential", z0 = 0) =>
    ({ x0: r2(x0), y0: r2(y0), x1: r2(x1), y1: r2(y1), z0: r2(z0), height_m: r2(h), use, area_m2: r2(Math.max(0, x1 - x0) * Math.max(0, y1 - y0)) });
  const stack = (x0, y0, x1, y1, s, retail) => retail && s >= 2
    ? [vol(x0, y0, x1, y1, RETAIL_H, "retail"), vol(x0, y0, x1, y1, (s - 1) * RES_H, "residential", RETAIL_H)]
    : [vol(x0, y0, x1, y1, s * RES_H)];
  function layout(typ, W, D, storeys, retail) {
    const notes = [];
    if (typ === "house") {
      const s = Math.min(storeys, 3), depth = Math.min(D * 0.45, D - 6.1 - 10.7);
      return { volumes: [vol(SIDE_YARD, 6.1, W - SIDE_YARD, 6.1 + depth, s * RES_H)], notes, units_fixed: 2, units_note: "a house with a secondary suite" };
    }
    if (typ === "multiplex") {
      const s = Math.min(storeys, 3), depth = Math.min(D * 0.55, D - 6.1 - 7.6), n = W >= 15.1 ? 6 : W >= 10 ? 4 : 3;
      return { volumes: [vol(SIDE_YARD, 6.1, W - SIDE_YARD, 6.1 + depth, s * RES_H)], notes, units_fixed: n,
        units_note: `R1-1 multiplex: up to ${n} units on a ${Math.round(W)} m wide lot` };
    }
    if (typ === "townhouse") {
      const s = Math.min(storeys, 3), row = 10.0, vols = [vol(SIDE_YARD, FRONT_YARD, W - SIDE_YARD, FRONT_YARD + row, s * RES_H)];
      if (D - FRONT_YARD - REAR_YARD >= 2 * row + 6.0) vols.push(vol(SIDE_YARD, D - REAR_YARD - row, W - SIDE_YARD, D - REAR_YARD, s * RES_H));
      const bays = Math.max(1, Math.floor((W - 2 * SIDE_YARD) / 5.0)) * vols.length;
      return { volumes: vols, notes, units_fixed: bays, units_note: `${bays} townhouses (5 m bays)` };
    }
    if (typ === "lowrise" || typ === "midrise") {
      const cap = typ === "lowrise" ? LOWRISE_CAP_M : MIDRISE_CAP_M;
      let s = storeys;
      if (s * RES_H > cap) { s = Math.floor(cap / RES_H); notes.push(`${typ === "lowrise" ? "low" : "mid"}-rise cap ${cap.toFixed(0)} m: ${s} storeys`); }
      const depth = Math.min(typ === "lowrise" ? 14.0 : 20.0, D - FRONT_YARD - REAR_YARD);
      return { volumes: stack(SIDE_YARD, FRONT_YARD, W - SIDE_YARD, FRONT_YARD + depth, s, retail), notes };
    }
    if (typ === "tower") {
      let tw = W - 2 * TOWER_SIDE, td = D - TOWER_FRONT - TOWER_REAR;
      if (tw < MIN_TOWER_DIM || td < MIN_TOWER_DIM) {
        notes.push(`no room for a tower: setbacks leave ${Math.max(tw, 0).toFixed(1)} m x ${Math.max(td, 0).toFixed(1)} m (needs ${MIN_TOWER_DIM.toFixed(0)} m each way)`);
        const m = layout("midrise", W, D, Math.min(storeys, 12), retail);
        return Object.assign(m, { notes: notes.concat(["mid-rise instead"]) });
      }
      tw = Math.min(tw, PLATE_MAX_DIM); td = Math.min(td, PLATE_MAX_DIM);
      if (tw * td > PLATE_MAX_M2) td = PLATE_MAX_M2 / tw;
      const x0 = (W - tw) / 2, podS = Math.min(4, storeys), podDepth = Math.min(PODIUM_MAX_DEPTH, D - REAR_YARD);
      const vols = stack(0, 0, W, podDepth, podS, retail), towerS = storeys - podS;
      if (towerS > 0) { const z = vols[vols.length - 1].z0 + vols[vols.length - 1].height_m; vols.push(vol(x0, TOWER_FRONT, x0 + tw, TOWER_FRONT + td, towerS * RES_H, "residential", z)); }
      return { volumes: vols, notes, plate_m2: Math.round(tw * td) };
    }
    throw new Error("unknown typology " + typ);
  }
  const gfa = (vols) => vols.reduce((s, v) => s + v.area_m2 * Math.max(1, Math.floor(v.height_m / (v.use === "retail" ? RETAIL_H : RES_H) + 1e-6)), 0);
  function massing(typ, W, D, storeys, fsrCap, retail) {
    const m = layout(typ, W, D, storeys, !!retail), vols = m.volumes.map((v) => Object.assign({}, v));
    const cap = fsrCap ? fsrCap * W * D : null;
    let trimmed = false;
    while (cap != null && gfa(vols) > cap + 1e-6) {
      const tall = vols.reduce((a, v) => (v.z0 + v.height_m > a.z0 + a.height_m ? v : a));
      const f2f = tall.use === "retail" ? RETAIL_H : RES_H, n = Math.floor(tall.height_m / f2f + 1e-6);
      if (n <= 1) { vols.splice(vols.indexOf(tall), 1); if (!vols.length) break; } else tall.height_m = r2((n - 1) * f2f);
      trimmed = true;
    }
    const g = gfa(vols);
    return Object.assign({}, m, { volumes: vols, gfa_m2: Math.round(g), fsr: Math.round(g / (W * D) * 100) / 100, fsr_trimmed: trimmed, site_m2: Math.round(W * D) });
  }
  const api = { TYPOLOGIES, layout, massing };
  if (typeof window !== "undefined") window.DUF_TYPOLOGY = api;
  if (typeof module !== "undefined") module.exports = api;
})();
