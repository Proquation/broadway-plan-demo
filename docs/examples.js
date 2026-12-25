/* Examples: real approved Broadway Plan projects, with the City's build parameters beside our model's result on the
 * same lots, and sliders that show how each choice moves homes and population.
 *
 *   As approved: site, parcels, frontage, FSR, floor area, storeys, homes, unit mix, below-market homes (City report)
 *   Our model:   the same lots at the plan's maximum FSR, at 100 m² per home (the model's default) and at your setting
 *   Adjust:      FSR (developers build to the maximum the plan allows; lower it for a constrained site), floor area
 *                per home, people per home; homes, people, students, childcare, trips and parking follow
 *
 * Data: the projects in a scenario bundle (build_casestudy.py: official figures, lot_ids, lnglat). Drawing:
 * DUF_TYPOLOGY (typology_massing.js) and DUF_CUSTOM.isoSvg (custom.js); rates: DUF_METRICS (massing_metrics.js).
 * Opened from the plan panel (Comparisons → Examples): window.DUF_EXAMPLES.open(bundleId). */
(function () {
  "use strict";
  const PPH = { studio: 1.0, one: 1.3, two: 2.1, three: 3.0 };      // people per home by type: an assumption (see notes)
  const MODEL_M2 = 100;                                                 // the model's floor area per home (85 m² at 85%)
  const fmt = (n, d = 0) => (n == null || !isFinite(n) ? "–" : Number(n).toLocaleString("en-CA", { maximumFractionDigits: d, minimumFractionDigits: d }));
  const pct = (a, b) => (b ? `${a >= b ? "+" : "−"}${fmt(Math.abs(100 * (a - b) / b))}%` : "");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const mapOf = () => (window.__zl && window.__zl.map) || null;
  const E = { B: null, list: [], idx: 0, set: {}, popup: null, onClose: null, open: false };

  async function open(bundleId) {
    const r = await fetch("/api/casestudy/" + encodeURIComponent(bundleId || "broadway-plan"));
    if (!r.ok) throw new Error("bundle");
    E.B = await r.json();
    E.list = (E.B.projects || []).filter((p) => p.official);
    E.idx = 0; E.set = {};
    panel(); E.open = true; fly(); show();
  }
  function fly() {                                 // choosing a project takes the map to it, with its massing
    const p = E.list[E.idx]; if (!p) return;
    E.err = null;
    try { showMap(p); } catch (e) { E.err = (e && e.message) || String(e); console.error("Examples: show on the map failed", e); }
  }

  function base(p) {                                // starting values: as approved
    const o = p.official, mix = o.mix || {};
    const n = (mix.studio || 0) + (mix.one || 0) + (mix.two || 0) + (mix.three || 0);
    const pph = n ? ((mix.studio || 0) * PPH.studio + (mix.one || 0) * PPH.one + (mix.two || 0) * PPH.two + (mix.three || 0) * PPH.three) / n : 1.54;
    return { fsr: o.fsr, m2: Math.round(o.floor_area_m2 / o.homes * 10) / 10, pph: Math.round(pph * 100) / 100 };
  }
  function results(p, v) {
    const o = p.official, site = o.site_m2, gfa = v.fsr * site, homes = Math.round(gfa / v.m2);
    const M = window.DUF_METRICS, R = M && M.rates;
    const st = R ? R.students_per_home.apartment : [0.04, 0.08];
    return { gfa, homes, people: Math.round(homes * v.pph), students: [Math.round(homes * st[0]), Math.round(homes * st[1])],
             childcare: R ? Math.round(homes * R.childcare_spaces_per_new_home.value) : null,
             trips: R ? Math.round(homes * v.pph * R.trips.per_person_per_day) : null,
             bike: R ? [Math.round(homes * R.parking.bike_class_a_per_home[0]), Math.round(homes * R.parking.bike_class_a_per_home[1])] : null };
  }
  function massingOf(p, fsr) {
    // A podium tower that holds this FSR on the project's site: a 4-storey podium (up to 22.9 m deep), then a tower
    // set back 3.7 m front, 9.1 m rear and up to 12.2 m each side, narrowed to keep a 15 m wide tower where the
    // frontage is short (as the City allowed at 2233 W 3rd, 38.1 m), floor plate at most 669 m² (City-wide Design
    // and Development Guidelines). Tower floors are added until the floor area is reached.
    const o = p.official, W = o.frontage_m || Math.sqrt(o.site_m2 * 1.2), D = o.site_m2 / W, F = 3.0;
    const r2 = (x) => Math.round(x * 100) / 100, target = fsr * o.site_m2;
    const box = (x0, y0, x1, y1, z0, h) => ({ x0: r2(x0), y0: r2(y0), x1: r2(x1), y1: r2(y1), z0: r2(z0), height_m: r2(h), use: "residential", area_m2: r2((x1 - x0) * (y1 - y0)) });
    const podD = Math.min(22.9, D - 3.0), podA = W * podD, podN = Math.max(1, Math.min(4, Math.ceil(target / podA)));
    const vols = [box(0, 0, W, podD, 0, podN * F)];
    let left = target - podA * podN, notes = [];
    const side = Math.min(12.2, Math.max(0, (W - 15) / 2));
    if (side < 12.2) notes.push(`side setbacks narrowed to ${side.toFixed(1)} m to keep a 15 m tower on ${W.toFixed(1)} m of frontage`);
    let tw = Math.min(29, W - 2 * side), td = Math.min(29, D - 3.7 - 9.1);
    if (tw * td > 669) td = 669 / tw;
    if (left > 1 && tw > 0 && td > 0) {
      const n = Math.ceil(left / (tw * td));
      vols.push(box((W - tw) / 2, 3.7, (W + tw) / 2, 3.7 + td, podN * F, n * F));
    }
    const gfa = vols.reduce((a, u) => a + u.area_m2 * Math.round(u.height_m / F), 0);
    return { m: { volumes: vols, gfa_m2: Math.round(gfa), fsr: r2(gfa / o.site_m2), notes }, W, D,
             storeys: Math.round(Math.max(...vols.map((u) => u.z0 + u.height_m)) / F) };
  }
  function drawing(p, fsr) {
    const C = window.DUF_CUSTOM, x = massingOf(p, fsr);
    return x && C && C.isoSvg ? C.isoSvg(x.m, x.W, x.D, 190, 150, true) : "";
  }

  function panel() {
    let el = document.getElementById("ex-panel");
    if (!el) { el = document.createElement("div"); el.id = "ex-panel"; el.className = "cs-panel cu-panel ex-panel"; document.body.appendChild(el); }
    el.hidden = false;
    if (window.placeBelowToolbar) window.placeBelowToolbar(el);
  }
  function show() {
    const el = document.getElementById("ex-panel"), p = E.list[E.idx];
    if (!p) { el.innerHTML = `<div class="cs-head"><div class="cs-title">Examples</div><button class="cs-x" id="ex-x">×</button></div>
      <div class="dim">No approved projects matched lots in this run.</div>`; el.querySelector("#ex-x").onclick = close; return; }
    const o = p.official, b = base(p), v = E.set[p.name] || (E.set[p.name] = { ...b });
    const res = results(p, v), mix = o.mix || {}, n = (mix.studio || 0) + (mix.one || 0) + (mix.two || 0) + (mix.three || 0);
    const modelFsr = p.model_fsr, modelHomes100 = Math.round(modelFsr * o.site_m2 / MODEL_M2), modelHomesB = Math.round(modelFsr * o.site_m2 / b.m2);
    const bar = n ? ["studio", "one", "two", "three"].map((k, i) => `<span style="flex:${mix[k] || 0};background:${["#cdd3de", "#f2cd97", "#e08a2b", "#c2185b"][i]}" title="${["Studio", "1 bedroom", "2 bedrooms", "3 bedrooms"][i]}: ${mix[k] || 0}"></span>`).join("") : "";
    const row = (k, val, note) => `<tr><td>${k}</td><td>${val}</td>${note !== undefined ? `<td class="dim">${note}</td>` : ""}</tr>`;
    el.innerHTML = `<div class="cs-head"><div><div class="cs-title">Examples: approved projects</div>
        <div class="dim">Real Broadway Plan rezonings, the City's figures beside our model</div></div>
        <button type="button" class="cs-x" id="ex-x" aria-label="Close">×</button></div>
      <div class="ex-tabs">${E.list.map((q, i) => `<button type="button" data-i="${i}" aria-pressed="${i === E.idx}">${esc(q.name)}</button>`).join("")}</div>
      <div class="ex-card">
        <div class="cu-ctitle">${esc(p.name)}</div>
        <div class="dim">${esc(o.policy_area || "")}${o.current_zoning ? ` · zoned ${esc(o.current_zoning)}` : ""} · ${esc(p.tenure || "")} · ${esc(p.status || "")}</div>
        <div class="cu-prev"><div class="cu-prev-svg">${drawing(p, v.fsr)}</div>
          <div class="cu-prev-cap"><b>As approved</b>
            <span>${fmt(o.site_m2, 1)} m² site, ${o.parcels} lots combined${o.frontage_m ? `, ${fmt(o.frontage_m, 1)} m frontage` : ""}</span>
            <span>${o.fsr} FSR · ${fmt(o.floor_area_m2)} m² · ${o.storeys} storeys${o.height_m ? ` (${o.height_m} m)` : ""}</span>
            <span><b>${fmt(o.homes)} homes</b>, ${fmt(o.below_market_homes)} below-market</span>
            ${n ? `<span class="ex-mix">${bar}</span><span class="cu-fine">${mix.studio} studio · ${mix.one} one-bed · ${mix.two} two-bed · ${mix.three} three-bed</span>` : ""}
            ${(() => { const x = massingOf(p, v.fsr); return x ? `<span class="cu-fine">Drawn: ${x.storeys} storeys at ${v.fsr.toFixed(1)} FSR${x.m.notes.length ? "; " + esc(x.m.notes[0]) : ""}</span>` : ""; })()}
            <a href="${esc(o.report)}" target="_blank" rel="noopener">${esc(o.report_label || "City report")} ↗</a>
            <button type="button" id="ex-map">Show on the map</button></div></div>
        <table class="cs-mini ex-check"><tr><th>Check</th><th>City</th><th>Our model</th><th></th></tr>
          ${row("Site (our matched lots)", `${fmt(o.site_m2)} m²`, `${fmt(p.site_m2)} m²`, pct(p.site_m2, o.site_m2))}
          ${row("FSR", o.fsr, modelFsr, pct(modelFsr, o.fsr))}
          ${row("Homes at 100 m² per home (model default)", fmt(o.homes), fmt(modelHomes100), pct(modelHomes100, o.homes))}
          ${row(`Homes at ${fmt(b.m2, 1)} m² per home (this project)`, fmt(o.homes), fmt(modelHomesB), pct(modelHomesB, o.homes))}</table>
        <div class="cu-sec">Adjust</div>
        ${slider("fsr", "FSR", v.fsr, 1, Math.max(8, o.fsr + 1), 0.1, `Developers build to the maximum the plan allows (${o.fsr} here, as in every approval checked); lower it for a site with constraints such as a protected view or heritage`)}
        ${slider("m2", "Floor area per home (m²)", v.m2, 50, 110, 1, `This project ${fmt(b.m2, 1)}; four approvals 65–73; the model's default 100`)}
        ${slider("pph", "People per home", v.pph, 1.0, 2.6, 0.01, `From this unit mix ${b.pph} (assumption: 1.0 / 1.3 / 2.1 / 3.0 by type); Broadway Plan 1.54; 2021 census in the plan area 1.77`)}
        <div class="cu-big">${fmt(res.homes)} <span>homes · ${fmt(res.people)} people</span></div>
        <table class="cs-mini">
          ${row("Floor area", `${fmt(res.gfa)} m²`)}
          ${row("Homes", `${fmt(res.homes)} <span class="dim">(${pct(res.homes, o.homes)} vs approved)</span>`)}
          ${row("People", fmt(res.people))}
          ${row("School students (K–12)", `${fmt(res.students[0])}–${fmt(res.students[1])}`)}
          ${res.childcare != null ? row("Childcare spaces needed", fmt(res.childcare)) : ""}
          ${res.trips != null ? row("Trips a day", fmt(res.trips)) : ""}
          ${res.bike ? row("Bike parking", `${fmt(res.bike[0])}–${fmt(res.bike[1])}`) : ""}</table>
        <div class="cu-nav"><button type="button" id="ex-reset">Back to as approved</button></div>
      </div>
      <details class="cu-notes"><summary>Sources and assumptions</summary><ul>
        <li>As approved: the City's report for each project (linked above).</li>
        <li>Our model: the plan's maximum FSR on the lots matched to the project's address, at 100 m² of floor area per home (85 m² at 85% efficiency).</li>
        <li>People per home by type (1.0 / 1.3 / 2.1 / 3.0) is an assumption to check against the 2021 census.</li>
        <li>Students, childcare and trips use the shared rates (model/growth_rates.json): SD44 apartment yields, the Broadway Plan's childcare need, the City's 2025 Transportation Survey.</li></ul></details>`;
    el.querySelector("#ex-x").onclick = close;
    el.querySelectorAll(".ex-tabs button").forEach((t) => (t.onclick = () => { E.idx = +t.dataset.i; hideMap(); fly(); show(); }));
    el.querySelectorAll("input[data-k]").forEach((s) => (s.oninput = () => {
      v[s.dataset.k] = +s.value; show(); restore(s.dataset.k); if (E.shown === p.name) showMap(p, true);
    }));
    el.querySelector("#ex-reset").onclick = () => { E.set[p.name] = { ...b }; show(); if (E.shown === p.name) showMap(p, true); };
    const mb = el.querySelector("#ex-map");
    mb.textContent = E.shown === p.name ? "Hide from the map" : "Show on the map";
    mb.onclick = () => {
      E.err = null;
      try { if (E.shown === p.name) hideMap(); else showMap(p); }
      catch (e) { E.err = (e && e.message) || String(e); console.error("Examples: show on the map failed", e); }
      show();
    };
    if (E.err) { const d = document.createElement("div"); d.className = "cu-fine"; d.style.color = "#b42318";
      d.textContent = "Could not show it on the map: " + E.err; mb.after(d); }
  }
  function slider(k, label, val, min, max, step, note) {
    return `<label class="ex-sl"><span>${label} <b>${k === "pph" ? val.toFixed(2) : k === "fsr" ? val.toFixed(1) : fmt(val)}</b></span>
      <input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${val}" aria-label="${esc(label)}"><span class="cu-fine">${esc(note)}</span></label>`;
  }
  function restore(k) {                            // keep the slider focused while the card redraws
    const s = document.querySelector(`#ex-panel input[data-k="${k}"]`); if (s) s.focus();
  }
  const COL = { residential: "#f2c94c", retail: "#5b8db8", office: "#9db3c4", industrial: "#ae9b8a" };
  function siteFrame(p) {                          // centre and axes of the project's lots: d runs back from the street
    const feats = (E.B.parcels || {}).features || [];
    const lots = (p.lot_ids || []).map((i) => feats[i]).filter(Boolean);
    const rings = lots.map((f) => (f.geometry.type === "Polygon" ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0]));
    const pts = rings.flat();
    const c = pts.length ? [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length] : p.lnglat;
    const mx = 111320 * Math.cos(c[1] * Math.PI / 180), my = 110540;
    let best = null;                                 // a lot's longest side is its depth, away from the street
    for (const ring of rings) for (let i = 0; i < ring.length - 1; i++) {
      const dx = (ring[i + 1][0] - ring[i][0]) * mx, dy = (ring[i + 1][1] - ring[i][1]) * my, L = Math.hypot(dx, dy);
      if (L > 0 && (!best || L > best.L)) best = { L, d: [dx / L, dy / L] };
    }
    const d = best ? best.d : [0, 1];
    return { c, mx, my, d, f: [d[1], -d[0]], lots };
  }
  function showMap(p, quiet) {
    const map = mapOf(); if (!map) throw new Error("the map was not found (window.__zl.map)");
    const v = E.set[p.name] || base(p), x = massingOf(p, v.fsr), F = siteFrame(p);
    if (!quiet) map.easeTo({ center: F.c, zoom: 17.2, pitch: 60, bearing: Math.atan2(F.f[0], F.f[1]) * 180 / Math.PI - 30, duration: 900 });
    if (!quiet || E.shown !== p.name) hideMap();
    const lotsData = { type: "FeatureCollection", features: F.lots.map((f) => ({ type: "Feature", geometry: f.geometry, properties: {} })) };
    const at = (a, b) => { const ex = (a - x.W / 2) * F.f[0] + (b - x.D / 2) * F.d[0], ey = (a - x.W / 2) * F.f[1] + (b - x.D / 2) * F.d[1];
      return [F.c[0] + ex / F.mx, F.c[1] + ey / F.my]; };
    const vol = { type: "FeatureCollection", features: x ? x.m.volumes.map((u) => ({ type: "Feature",
      properties: { base: u.z0, height: u.z0 + u.height_m, colour: COL[u.use] || COL.residential },
      geometry: { type: "Polygon", coordinates: [[at(u.x0, u.y0), at(u.x1, u.y0), at(u.x1, u.y1), at(u.x0, u.y1), at(u.x0, u.y0)]] } })) : [] };
    if (map.getSource("ex-lots")) { map.getSource("ex-lots").setData(lotsData); map.getSource("ex-mass").setData(vol); }
    else {
      map.addSource("ex-lots", { type: "geojson", data: lotsData });
      map.addSource("ex-mass", { type: "geojson", data: vol });
      map.addLayer({ id: "ex-lots-fill", type: "fill", source: "ex-lots", paint: { "fill-color": "#c2185b", "fill-opacity": 0.18 } });
      map.addLayer({ id: "ex-lots-line", type: "line", source: "ex-lots", paint: { "line-color": "#c2185b", "line-width": 2 } });
      map.addLayer({ id: "ex-mass-3d", type: "fill-extrusion", source: "ex-mass", paint: { "fill-extrusion-color": ["get", "colour"],
        "fill-extrusion-height": ["get", "height"], "fill-extrusion-base": ["get", "base"], "fill-extrusion-opacity": 0.92 } });
    }
    E.shown = p.name;
    if (quiet) { if (E.popup) E.popup.setHTML(popupHtml(p)); return; }
    try { for (const id of ["ex-lots-fill", "ex-lots-line", "ex-mass-3d"]) map.moveLayer(id); } catch (_) { /* older map */ }
    const ML = window.maplibregl || (window.__zl && window.__zl.maplibregl);
    if (ML && ML.Popup) E.popup = new ML.Popup({ closeButton: true, closeOnClick: false, offset: 12, maxWidth: "260px" })
      .setLngLat(F.c).setHTML(popupHtml(p)).addTo(map);
  }
  function popupHtml(p) {
    const o = p.official, v = E.set[p.name] || base(p), r = results(p, v), x = massingOf(p, v.fsr);
    const top = x ? Math.max(...x.m.volumes.map((u) => u.z0 + u.height_m)) : 0;
    return `<div style="font-size:12.5px;line-height:1.4"><b>${esc(p.name)}</b><br>${o.parcels} lots, ${fmt(o.site_m2)} m² · ${v.fsr.toFixed(1)} FSR · ${fmt(top, 1)} m tall<br>
      ${fmt(r.gfa)} m² · <b>${fmt(r.homes)} homes</b> · ${fmt(r.people)} people<br><span style="color:#667085">Approved: ${fmt(o.homes)} homes, ${o.storeys} storeys (${o.height_m} m)</span></div>`;
  }
  function hideMap() {
    const map = mapOf();
    if (E.popup) { E.popup.remove(); E.popup = null; }
    E.shown = null;
    if (!map) return;
    for (const id of ["ex-mass-3d", "ex-lots-line", "ex-lots-fill"]) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of ["ex-mass", "ex-lots"]) if (map.getSource(id)) map.removeSource(id);
  }
  function close() {
    hideMap();
    const el = document.getElementById("ex-panel"); if (el) el.hidden = true;
    E.open = false;
    if (typeof E.onClose === "function") { const f = E.onClose; E.onClose = null; f(); }
  }
  window.DUF_EXAMPLES = { open, close, results, base, state: E };
})();
