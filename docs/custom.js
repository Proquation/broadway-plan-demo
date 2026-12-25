/* Build your own plan: choose the rules for each neighbourhood (Broadway Plan, current zoning or as today) and, for
 * areas under the plan, a building type per card; the map and the numbers follow at once.
 *
 *   Quick: one card per kind of area (towers, mid-rise, low-rise, villages, employment): pick a building type and
 *          each area uses its own plan option up to that type.
 *   Detailed: one card per distinct rule set (policy areas with identical options share a card): pick an option.
 *
 * Data: a "custom" bundle (build_casestudy.py: areas, options, cards) over the lots of its base bundle (the whole-plan
 * comparison). Rates for people, students, childcare and trips: window.DUF_METRICS (massing_metrics.js) when loaded.
 * Opened from the plan panel (Comparisons); window.DUF_CUSTOM.open(id). */
(function () {
  "use strict";
  const PAL = ["#e9ecf1", "#cdd3de", "#f2cd97", "#eba85c", "#e08a2b", "#d4524a", "#c2185b"];   // as the comparisons
  const RANK = { lowrise: 0, midrise: 1, tower: 2 };
  const TYPE = { lowrise: "Low-rise", midrise: "Mid-rise", tower: "Towers where allowed" };
  const M2_PER_JOB = 20 / 0.82;                                  // office, as the Map Explorer
  // floor area per new home (a home = one dwelling unit): 100 m² is the model's default (85 m² at 85% efficiency),
  // conservative; four approved Broadway rental towers average 68 m² (65-73). The planner can switch.
  const M2 = { model: 100, approved: 68 };
  const fmt = (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-CA"));
  const sign = (n) => (n >= 0 ? "+" : "−") + fmt(Math.abs(n));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const mapOf = () => (window.__zl && window.__zl.map) || null;
  const U = { m2: 100, C: null, B: null, lots: [], regs: {}, mode: "quick", choice: { quick: {}, detailed: {} }, idx: 0, open: false, onClose: null };

  async function open(id) {
    const get = async (x) => { const r = await fetch("/api/casestudy/" + encodeURIComponent(x)); if (!r.ok) throw new Error(x); return r.json(); };
    U.C = await get(id);
    U.B = await get(U.C.base);
    const steps = U.B.steps.map((s) => s.scenario), gi = (k) => steps.indexOf(k);
    const [e, c, L] = [gi("existing"), gi("current"), gi("plan_limits")];
    U.lots = U.B.parcels.features.map((f, i) => {
      const p = f.properties;
      return { i, p: p.p || "", reg: p.nb || (p.p ? p.p[0] : null), lot: +p.lot || 0, th: +p.th || 0, res: String(p.res) === "true",
               g0: e >= 0 ? +p["g" + e] || 0 : 0, g1: c >= 0 ? +p["g" + c] || 0 : 0, gL: L >= 0 && p["g" + L] != null ? +p["g" + L] : Infinity, area: U.C.areas[p.p] || null,
               c: p.c || null };
    });
    U.regs = {}; U.C.regions.forEach((r) => (U.regs[r.key] = "plan"));
    U.choice = { quick: {}, detailed: {} }; U.mode = "quick"; U.idx = 0;
    addLayers();
    panel();
    U.open = true;
    update();
  }

  // ---- what each lot becomes
  function bestUpTo(area, cls) {                  // the area's densest homes option up to a building type
    const ok = area.options.filter((o) => o.use === "homes" && RANK[o.typ] <= RANK[cls]);
    return ok.length ? ok.reduce((a, o) => (o.fsr > a.fsr ? o : a)) : null;
  }
  function cardOf(lot) {
    const list = U.C.cards[U.mode];
    return list.find((k) => k.areas.includes(lot.p)) || null;
  }
  function outcome(lot) {                         // {gfa, homes, jobs} for one lot
    const today = { gfa: lot.g0, homes: lot.th, jobs: 0 };
    const current = { gfa: Math.max(lot.g0, lot.g1), homes: lot.th + (lot.res ? Math.max(0, lot.g1 - lot.g0) / U.m2 : 0), jobs: 0 };
    const reg = lot.reg ? U.regs[lot.reg] : "current";
    if (reg === "today") return today;
    if (reg === "current" || !lot.area) return current;
    const card = cardOf(lot), v = card ? U.choice[U.mode][card.id] : undefined;
    if (v === undefined || v === "current") return current;
    if (v === "today") return today;
    const o = U.mode === "quick" ? bestUpTo(lot.area, v) : lot.area.options.find((x) => x.id === v);
    if (!o) return current;
    if (o.use === "jobs") { const gj = Math.max(lot.g0, o.fsr * lot.lot); return { gfa: gj, homes: lot.th, jobs: Math.max(0, gj - lot.g0) / M2_PER_JOB }; }
    // homes: never more than the plan allows on this lot. The comparison's "lots combined" already applies the
    // plan's tower limits (Figure 7.5: two towers per block, one per block face beyond 400 m of a station) and each
    // option's conditions (transit distance for the 8-storey and station-area options, frontage once combined).
    const want = Math.max(lot.g0, o.fsr * lot.lot), gfa = Math.max(lot.g0, Math.min(want, lot.gL));
    if (want > gfa + 1) U.capped = (U.capped || 0) + 1;
    const res = gfa * (lot.area.mixed ? 0.9 : 1);
    return { gfa, homes: lot.th + Math.max(0, res - lot.g0) / U.m2, jobs: lot.area.mixed ? (gfa - res) / 45 : 0 };
  }
  const band = (fsr, th) => { let b = 0; while (b < th.length && fsr >= th[b]) b++; return b; };

  // ---- sample massing: what a choice looks like on a typical site (typology_massing.js, the shared design rules)
  const SITE = { tower: 45.7, midrise: 30.2, lowrise: 30.2 };      // the plan's tower frontage; R4 / consolidated R3 sites
  const DEPTH = 37.0;
  const median = (a) => { const s = a.filter((x) => isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  function repArea(card) {                         // the card's area with the most lots: its sample lives there
    const n = {};
    for (const l of U.lots) if (card.areas.includes(l.p)) n[l.p] = (n[l.p] || 0) + 1;
    return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || card.areas[0];
  }
  function smallType(fsr) {                         // the building type that holds today's or current zoning's FSR
    if (fsr < 0.8) return { typ: "house", storeys: 2 };
    if (fsr < 1.3) return { typ: "multiplex", storeys: 3 };
    if (fsr < 2.5) return { typ: "lowrise", storeys: 6 };
    if (fsr < 3.6) return { typ: "midrise", storeys: 12 };
    return { typ: "tower", storeys: Math.max(12, Math.ceil(fsr * 3.2)) };
  }
  function sampleFor(card, v) {
    const T = window.DUF_TYPOLOGY; if (!T) return null;
    const code = repArea(card), area = U.C.areas[code];
    const lots = U.lots.filter((l) => card.areas.includes(l.p) && l.lot > 0);
    let typ, storeys, fsr, W, caption, jobs = false;
    if (v === undefined || v === "current" || v === "today") {
      fsr = median(lots.map((l) => (v === "today" ? l.g0 : Math.max(l.g0, l.g1)) / l.lot));
      ({ typ, storeys } = smallType(fsr));
      W = SITE[typ] || 15.2;
      jobs = !!(area && area.options.length && area.options.every((o) => o.use === "jobs"));
      caption = v === "today" ? `A typical lot here today (median ${fsr.toFixed(2)} FSR)` : `A typical lot at current zoning (median ${fsr.toFixed(2)} FSR)`;
    } else {
      const o = U.mode === "quick" ? bestUpTo(area, v) : area.options.find((x) => x.id === v);
      if (!o) return null;
      typ = o.typ; storeys = o.storeys || { tower: 20, midrise: 8, lowrise: 6 }[o.typ]; fsr = o.fsr; W = SITE[typ]; jobs = o.use === "jobs";
      caption = `${area.name}: ${o.label}`;
    }
    const small = typ === "house" || typ === "multiplex";   // drawn as the type, not trimmed to an exact FSR
    const m = T.massing(typ, W, DEPTH, storeys, small ? null : fsr, !!(area && area.mixed) && !small);
    if (jobs) m.volumes.forEach((x) => { if (x.use === "residential") x.use = "office"; });
    const M = window.DUF_METRICS;
    const met = M ? M.fromVolumes(m.volumes, { typology: typ, lot_m2: W * DEPTH, units_fixed: m.units_fixed }) : null;
    // floors stacked at the tallest point (retail 4.5 m, other floors 3 m)
    const tall = m.volumes.reduce((a, x) => (!a || x.z0 + x.height_m > a.z0 + a.height_m ? x : a), null);
    const px = tall ? (tall.x0 + tall.x1) / 2 : 0, py = tall ? (tall.y0 + tall.y1) / 2 : 0;
    const floorsAt = m.volumes.filter((x) => x.x0 <= px && px <= x.x1 && x.y0 <= py && py <= x.y1)
      .reduce((a, x) => a + Math.max(1, Math.floor(x.height_m / (x.use === "retail" ? 4.5 : 3) + 1e-6)), 0);
    return { m, typ, W, D: DEPTH, storeys: floorsAt, allowed: storeys, trimmed: !!m.fsr_trimmed && floorsAt < storeys, optFsr: fsr,
             fsr: m.fsr, caption, homes: met ? met.units : null, jobs: met ? met.jobs : null, code, office: jobs };
  }
  const FILL = { residential: ["#f7d046", "#e2b92e", "#c9a01f"], retail: ["#7fa6c9", "#5b8db8", "#4a779e"],
                 office: ["#b9c9d6", "#9db3c4", "#8299ab"], industrial: ["#c8b6a6", "#ae9b8a", "#958270"] };
  function isoSvg(m, W, D, w, h, detail, frame) {   // axonometric, street side toward the viewer; frame {W, H}: a shared scale
    const c = 0.866, s = 0.5, P = (x, y, z) => [(x - y) * c, (x + y) * s - z];
    const items = [];
    const vols = m.volumes.map((v) => ({ ...v, a0: v.x0, a1: v.x1, b0: D - v.y1, b1: D - v.y0 }))
      .sort((p, q) => (p.a0 + p.b0) - (q.a0 + q.b0) || p.z0 - q.z0);
    const ground = [[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]];
    let pts = ground.map((g) => P(...g));
    if (frame) for (const x of [0, frame.W]) for (const y of [0, D]) for (const z of [0, frame.H]) pts.push(P(x, y, z));
    for (const v of vols) {
      const z1 = v.z0 + v.height_m, [top, front, side] = FILL[v.use] || FILL.residential;
      const faces = [[[v.a0, v.b0, z1], [v.a1, v.b0, z1], [v.a1, v.b1, z1], [v.a0, v.b1, z1], top],
                     [[v.a0, v.b1, v.z0], [v.a1, v.b1, v.z0], [v.a1, v.b1, z1], [v.a0, v.b1, z1], front],
                     [[v.a1, v.b0, v.z0], [v.a1, v.b1, v.z0], [v.a1, v.b1, z1], [v.a1, v.b0, z1], side]];
      for (const f of faces) { const q = f.slice(0, 4).map((g) => P(...g)); pts = pts.concat(q); items.push({ poly: q, fill: f[4] }); }
      if (detail) {                                 // storey lines on the street and side faces, drawn over this volume
        const f2f = v.use === "retail" ? 4.5 : 3.0, ls = [];
        for (let z = v.z0 + f2f; z < z1 - 0.1; z += f2f) ls.push([P(v.a0, v.b1, z), P(v.a1, v.b1, z)], [P(v.a1, v.b1, z), P(v.a1, v.b0, z)]);
        items.push({ lines: ls });
      }
    }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = 4, k = Math.min((w - 2 * pad) / (x1 - x0 || 1), (h - 2 * pad) / (y1 - y0 || 1));
    const ox = pad + (w - 2 * pad - (x1 - x0) * k) / 2, oy = pad + (h - 2 * pad - (y1 - y0) * k);
    const X = (p) => ((p[0] - x0) * k + ox).toFixed(1), Y = (p) => ((p[1] - y0) * k + oy).toFixed(1);
    const sw = detail ? 0.7 : 0.5;
    let out = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">` +
      `<polygon points="${ground.map((g) => P(...g)).map((p) => X(p) + "," + Y(p)).join(" ")}" fill="#eef1f4" stroke="#98a2b3" stroke-width="${sw}" stroke-dasharray="3 2"/>`;
    for (const it of items) {
      if (it.lines) { out += it.lines.map(([a, b]) => `<line x1="${X(a)}" y1="${Y(a)}" x2="${X(b)}" y2="${Y(b)}" stroke="#1d2433" stroke-opacity=".28" stroke-width=".5"/>`).join(""); continue; }
      out += `<polygon points="${it.poly.map((p) => X(p) + "," + Y(p)).join(" ")}" fill="${it.fill}" stroke="#1d2433" stroke-width="${sw}" stroke-linejoin="round"/>`;
    }
    return out + "</svg>";
  }

  // the sample on the map: the same volumes, extruded on a representative lot of the card's areas
  function showOnMap(sm) {
    const map = mapOf(); if (!map || !sm) return;
    const feats = U.B.parcels.features, lots = U.lots.filter((l) => l.p === sm.code && feats[l.i].properties.c);
    if (!lots.length) return;
    const cx = lots.reduce((a, l) => a + feats[l.i].properties.c[0], 0) / lots.length, cy = lots.reduce((a, l) => a + feats[l.i].properties.c[1], 0) / lots.length;
    const lot = lots.reduce((a, l) => { const q = feats[l.i].properties.c, d = (q[0] - cx) ** 2 + (q[1] - cy) ** 2; return !a || d < a.d ? { l, d } : a; }, null).l;
    const c = feats[lot.i].properties.c, g = feats[lot.i].geometry;
    const ring = g.type === "Polygon" ? g.coordinates[0] : g.coordinates[0][0];
    const mx = 111320 * Math.cos(c[1] * Math.PI / 180), my = 110540;
    let best = null;                                  // the lot's longest side runs back from the street
    for (let i = 0; i < ring.length - 1; i++) {
      const dx = (ring[i + 1][0] - ring[i][0]) * mx, dy = (ring[i + 1][1] - ring[i][1]) * my, L = Math.hypot(dx, dy);
      if (L > 0 && (!best || L > best.L)) best = { L, d: [dx / L, dy / L] };
    }
    const dv = best ? best.d : [0, 1], fv = [dv[1], -dv[0]];
    const at = (x, y) => { const ex = (x - sm.W / 2) * fv[0] + (y - sm.D / 2) * dv[0], ey = (x - sm.W / 2) * fv[1] + (y - sm.D / 2) * dv[1];
      return [c[0] + ex / mx, c[1] + ey / my]; };
    const data = { type: "FeatureCollection", features: sm.m.volumes.map((v) => ({ type: "Feature",
      properties: { base: v.z0, height: v.z0 + v.height_m, colour: (FILL[v.use] || FILL.residential)[1] },
      geometry: { type: "Polygon", coordinates: [[at(v.x0, v.y0), at(v.x1, v.y0), at(v.x1, v.y1), at(v.x0, v.y1), at(v.x0, v.y0)]] } })) };
    if (map.getSource("cu-sample")) map.getSource("cu-sample").setData(data);
    else {
      map.addSource("cu-sample", { type: "geojson", data });
      map.addLayer({ id: "cu-sample-3d", type: "fill-extrusion", source: "cu-sample", paint: { "fill-extrusion-color": ["get", "colour"],
        "fill-extrusion-height": ["get", "height"], "fill-extrusion-base": ["get", "base"], "fill-extrusion-opacity": 0.95 } });
    }
    if (!U.sampleShown) map.easeTo({ center: c, zoom: 16.6, pitch: 58, bearing: Math.atan2(fv[0], fv[1]) * 180 / Math.PI, duration: 900 });
    U.sampleShown = sm.code;
  }
  function hideSample() {
    const map = mapOf();
    if (map && map.getLayer("cu-sample-3d")) map.removeLayer("cu-sample-3d");
    if (map && map.getSource("cu-sample")) map.removeSource("cu-sample");
    U.sampleShown = null;
  }

  // ---- map
  function addLayers() {
    const map = mapOf(); if (!map) return;
    removeLayers();
    map.addSource("cu-src", { type: "geojson", data: { type: "FeatureCollection",
      features: U.B.parcels.features.map((f, i) => ({ type: "Feature", id: i, geometry: f.geometry, properties: {} })) } });
    const colour = ["match", ["coalesce", ["feature-state", "b"], 0]]; PAL.forEach((c, k) => colour.push(k, c)); colour.push(PAL[0]);
    map.addLayer({ id: "cu-fill", type: "fill", source: "cu-src", paint: { "fill-color": colour, "fill-opacity": 0.85 } });
    map.addLayer({ id: "cu-hl", type: "line", source: "cu-src", paint: { "line-color": "#1d2433",
      "line-width": ["case", ["boolean", ["feature-state", "hl"], false], 0.9, 0], "line-opacity": 0.55 } });
  }
  function removeLayers() {
    const map = mapOf(); if (!map) return;
    for (const id of ["cu-hl", "cu-fill"]) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource("cu-src")) map.removeSource("cu-src");
  }

  // ---- panel
  function panel() {
    let el = document.getElementById("cu-panel");
    if (!el) { el = document.createElement("div"); el.id = "cu-panel"; el.className = "cs-panel cu-panel"; document.body.appendChild(el); }
    el.hidden = false;
    if (window.placeBelowToolbar) window.placeBelowToolbar(el);
    const C = U.C;
    el.innerHTML = `<div class="cs-head"><div><div class="cs-title">${esc(C.title)}</div><div class="dim">${esc(C.subtitle)}</div></div>
        <button type="button" class="cs-x" id="cu-x" aria-label="Close">×</button></div>
      <div id="cu-main">${contextHtml(C.context)}
      <div class="cu-sec">Rules by neighbourhood <a href="#" class="cu-m" data-m="defs">What these mean</a></div>
      <div class="cu-regs">${C.regions.map((r) => `<label>${esc(r.name)}<select data-reg="${esc(r.key)}">
        <option value="plan">Broadway Plan</option><option value="current">Current zoning</option><option value="today">As today</option></select></label>`).join("")}</div>
      <div class="cu-sec">Building types <span class="cu-modes" role="group" aria-label="Card set">
        <button type="button" data-mode="quick">Quick · ${C.cards.quick.length} cards</button>
        <button type="button" data-mode="detailed">Detailed · ${C.cards.detailed.length} cards</button></span></div>
      <div id="cu-card" class="cu-card"></div>
      <div id="cu-results" class="cu-results"></div>
      <a href="#" class="cu-m cu-mfoot" data-m="top">Methods and sources →</a></div>
      <div id="cu-methods" hidden>${methodsHtml()}</div>`;
    el.querySelector("#cu-x").onclick = close;
    el.onclick = (ev) => {                          // "Methods" links swap the panel to the methods page and back
      const a = ev.target.closest(".cu-m, .cu-back"); if (!a) return;
      ev.preventDefault();
      const back = a.classList.contains("cu-back"), main = el.querySelector("#cu-main"), m = el.querySelector("#cu-methods");
      main.hidden = !back; m.hidden = back;
      if (back) { el.scrollTop = U.scroll || 0; return; }
      U.scroll = el.scrollTop;
      const t = a.dataset.m !== "top" && m.querySelector("#cu-m-" + a.dataset.m);
      if (t) t.scrollIntoView({ block: "start" }); else el.scrollTop = 0;
    };
    const exb = el.querySelector("#cu-examples");
    if (exb) exb.onclick = openExamples;
    el.querySelectorAll("[data-reg]").forEach((s) => (s.onchange = () => { U.regs[s.dataset.reg] = s.value; update(); }));
    el.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { U.mode = b.dataset.mode; U.idx = 0; hideSample(); update(); }));
  }
  function contextHtml(X) {
    if (!X) return "";
    const svg = `<ol class="cu-tl">${X.timeline.map((e) => `<li class="${e.now ? "now" : ""}"><b>${e.now ? "Now" : e.year}</b>${e.url
      ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.label)}</a>` : `<span>${esc(e.label)}</span>`}</li>`).join("")}</ol>`;
    return `<details class="cu-ctx" open><summary>Where the plan stands (${esc(X.as_of)})</summary>
      <div class="cu-tiles">${X.tiles.map((k) => `<a class="cu-tile" href="${esc(k.url)}" target="_blank" rel="noopener" title="${esc(k.note + " " + k.source)}">
        <b>${esc(k.value)}</b><span>${esc(k.label)}</span></a>`).join("")}</div>
      <div class="cu-timeline">${svg}</div>
      <button type="button" id="cu-examples" class="cu-linkbtn">Approved projects on the map →</button>
    </details>`;
  }
  function methodsHtml() {
    const C = U.C, X = C.context || {}, R = (window.DUF_METRICS || {}).rates;
    const tidy = (x) => String(x || "").replace(/^as [\w.]+\.py:\s*/i, "").replace(/(?<!\b(?:i\.e|e\.g))\. ([a-z])/g, (m, c) => ". " + c.toUpperCase()).replace(/^[a-z]/, (c) => c.toUpperCase());
    const sec = (id, h, body) => `<h4 id="cu-m-${id}">${h}</h4>${body}`;
    const li = (a) => `<ul>${a.map((x) => `<li>${x}</li>`).join("")}</ul>`;
    return `<a href="#" class="cu-back">← Back to your plan</a><div class="cs-title" style="margin-top:8px">Methods and sources</div>
      ${X.definitions ? sec("defs", "The three rule sets", `<dl class="cu-defs">${X.definitions.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`) : ""}
      ${sec("homes", "Homes and people", li([
        "A home is one dwelling unit: a studio and a three-bedroom each count once. Today's figure is 2021 census private dwellings.",
        "New homes = added floor area ÷ floor area per home. The default 100 m² is conservative: 2244–2280 W 6th, 2233 W 3rd, 2260–2266 W 2nd and 1676 W 11th average 68 m² (Council and referral reports). The switch in the results changes every bar together.",
        `People: today's homes at ${R ? R.persons_per_home.today : 1.77} per home (2021 census), new homes at ${R ? R.persons_per_home.new : 1.54} (the plan's own ratio).`]))}
      ${sec("limits", "Plan limits", li([
        "Each option's FSR is applied lot by lot, then capped at what the plan allows on that lot (the “lots combined” figure): tower limits per block (section 7.5) and the transit-distance and frontage conditions on each option.",
        "So no choice of cards can exceed the upper bound; the results say how many lots were held back."]))}
      ${sec("pace", "Pace", li([
        `Years of approvals = homes added ÷ ${fmt(X.approvals_per_year || 2150)} net-new homes approved a year. ${esc(X.approvals_basis || "")}.`,
        "Building is slower than approving: about 228 homes were at occupancy by mid-2026."]))}
      ${R ? sec("services", "Schools, childcare, trips, parking", li([
        `Students: ${esc(tidy(R.students_per_home.source))}. ${esc(tidy((X.facilities || {}).school_basis || ""))}`,
        `Childcare: ${esc(tidy(R.childcare_spaces_per_new_home.source))}. ${esc(tidy((X.facilities || {}).childcare_basis || ""))}`,
        `Trips: ${esc(tidy(R.trips.source))}`, `Parking: ${esc(tidy(R.parking.source))}`])) : ""}
      ${(C.notes || []).length ? sec("notes", "Other notes", li(C.notes.map(esc))) : ""}
      ${(X.sources || []).length ? sec("sources", "Sources (City of Vancouver unless noted)", li(X.sources.map(([t, u]) =>
        `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)} ↗</a>`))) : ""}
      <a href="#" class="cu-back">← Back to your plan</a>`;
  }
  function openExamples() {                         // Examples (examples.js), loaded on first use; back here when closed
    const go = () => {
      if (!window.DUF_EXAMPLES) return;
      const keep = { regs: { ...U.regs }, choice: JSON.parse(JSON.stringify(U.choice)), mode: U.mode, idx: U.idx }, onClose = U.onClose;
      U.onClose = null; close();
      window.DUF_EXAMPLES.state.onClose = () => { open(U.C.id).then(() => { Object.assign(U, keep); U.onClose = onClose; panel(); syncControls(); update(); }); };
      window.DUF_EXAMPLES.open(U.C.base);
    };
    if (window.DUF_EXAMPLES) return go();
    const s = document.createElement("script"); s.src = "/examples.js"; s.onload = go; document.head.appendChild(s);
  }
  function syncControls() {
    document.querySelectorAll("#cu-panel [data-reg]").forEach((sel) => (sel.value = U.regs[sel.dataset.reg]));
  }
  function renderCard() {
    const list = U.C.cards[U.mode], k = list[U.idx], box = document.getElementById("cu-card");
    document.querySelectorAll("#cu-panel [data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === U.mode)));
    const planned = U.C.regions.filter((r) => U.regs[r.key] === "plan");
    if (!planned.length) { box.innerHTML = `<div class="dim">No neighbourhood is under the Broadway Plan, so there are no building types to choose.</div>`; return; }
    const v = U.choice[U.mode][k.id];
    const opts = U.mode === "quick"
      ? [...k.classes.map((c) => ({ v: c, label: TYPE[c], note: "Each area uses its own densest option up to this type" }))]
      : k.options.map((o) => ({ v: o.id, label: o.label, note: o.note }));
    const all = [{ v: "today", label: "As today", note: "No change" }, { v: "current", label: "Current zoning", note: "What is allowed now, without rezoning" }, ...opts];
    const cur = v === undefined ? "current" : v, sm = sampleFor(k, cur);
    const vals = ["today", "current", ...(U.mode === "quick" ? k.classes : k.options.map((o) => o.id))];
    const samples = {}; vals.forEach((x) => (samples[x] = sampleFor(k, x)));
    const got = Object.values(samples).filter(Boolean);
    const frame = got.length ? { W: Math.max(...got.map((t) => t.W)), H: Math.max(...got.map((t) => Math.max(...t.m.volumes.map((x) => x.z0 + x.height_m)))) } : null;
    const thumb = (val) => { const t = samples[val]; return t ? `<span class="cu-thumb">${isoSvg(t.m, t.W, t.D, 58, 44, false, frame)}</span>` : ""; };
    box.innerHTML = `<div class="cu-count">Card ${U.idx + 1} of ${list.length}</div>
      <div class="cu-ctitle">${esc(k.title)}</div>
      <div class="dim cu-csub">${esc(k.sub || "")}${k.names.length > 1 ? `<details><summary>${k.names.length} areas</summary>${k.names.map(esc).join(" · ")}</details>` : ""}</div>
      ${sm ? `<div class="cu-prev"><div class="cu-prev-svg">${isoSvg(sm.m, sm.W, sm.D, 168, 132, true)}</div>
        <div class="cu-prev-cap"><b>Sample</b><span>${esc(sm.caption)}</span>
          <span>${sm.W} m × ${sm.D} m site · ${sm.storeys} storeys · ${sm.fsr} FSR</span>
          ${sm.trimmed ? `<span class="cu-fine">${sm.optFsr} FSR is reached at ${sm.storeys} of the ${sm.allowed} storeys allowed on a site this size</span>` : ""}
          <span><b>${sm.office ? `about ${fmt(sm.jobs)} jobs` : `about ${fmt(sm.homes)} homes`}</b> on this site</span>
          <button type="button" id="cu-map">${U.sampleShown ? "Hide from the map" : "Show on the map"}</button></div></div>` : ""}
      <div class="cu-choices" role="radiogroup" aria-label="Building type for this card">${all.map((o) =>
        `<label class="cu-choice${cur === o.v ? " on" : ""}"><input type="radio" name="cu-c" value="${esc(o.v)}"${cur === o.v ? " checked" : ""}>
         ${thumb(o.v)}<span>${esc(o.label)}<span class="dim">${esc(o.note || "")}</span></span></label>`).join("")}</div>
      <div class="cu-nav"><button type="button" id="cu-prev"${U.idx ? "" : " disabled"}>← Previous</button>
        <button type="button" id="cu-all">Use this choice on every card</button>
        <button type="button" id="cu-next"${U.idx < list.length - 1 ? "" : " disabled"}>Next →</button></div>`;
    box.querySelectorAll("input[name=cu-c]").forEach((r) => (r.onchange = () => {
      U.choice[U.mode][k.id] = isNaN(+r.value) ? r.value : +r.value; update();
    }));
    box.querySelector("#cu-prev").onclick = () => { U.idx--; hideSample(); update(); };
    box.querySelector("#cu-next").onclick = () => { U.idx++; hideSample(); update(); };
    const mb = box.querySelector("#cu-map");
    if (mb) mb.onclick = () => { if (U.sampleShown) hideSample(); else showOnMap(sm); renderCard(); };
    if (U.sampleShown && sm) showOnMap(sm);          // the map's sample follows the choice
    box.querySelector("#cu-all").onclick = () => {
      const cur = U.choice[U.mode][k.id];
      list.forEach((c) => {
        if (U.mode === "quick") { if (cur === undefined || cur === "today" || cur === "current") U.choice.quick[c.id] = cur;
          else U.choice.quick[c.id] = c.classes.includes(cur) ? cur : c.classes.filter((x) => RANK[x] <= RANK[cur]).pop() || "current"; }
        else if (typeof cur !== "number") U.choice.detailed[c.id] = cur;
        else {                                 // each card's own densest homes option of the same building type
          const typ = k.options.find((o) => o.id === cur).typ;
          const pick = c.options.filter((o) => o.use === "homes" && RANK[o.typ] <= RANK[typ]).reduce((a, o) => (!a || o.fsr > a.fsr ? o : a), null);
          U.choice.detailed[c.id] = c === k ? cur : (pick ? pick.id : "current");
        }
      });
      update();
    };
  }
  function results(tot) {
    const B = U.B, X = U.C.context || {}, T0 = (k) => { const i = B.steps.findIndex((st) => st.scenario === k); return i >= 0 ? B.totals[i].homes : null; };
    const today = T0("existing"), added = tot.homes - today;
    const T = (k) => { const v = T0(k); return v == null || k === "existing" ? v : Math.round(today + (v - today) * M2.model / U.m2); };
    const M = window.DUF_METRICS, R = M && M.rates;
    const pNew = R ? R.persons_per_home.new : 1.54, pOld = R ? R.persons_per_home.today : 1.77;
    const people = (h) => Math.round(today * pOld + Math.max(0, h - today) * pNew);
    const rows = [
      { k: "Today (2021 census)", h: today, c: "#98a2b3" },
      X.approved_homes ? { k: "Today + approved projects, not yet built", h: today + X.approved_homes, c: "#cdd3de", note: "8,400+ approved since 2022" } : null,
      T("current") != null ? { k: "Current zoning maximum", h: T("current"), c: "#f2cd97" } : null,
      { k: "Your plan", h: tot.homes, c: "#c2185b", you: true },
      X.plan_projection_homes ? { k: "The plan's own projection (2052)", h: today + X.plan_projection_homes, c: "#5b8db8", note: "up to +41,500 homes" } : null,
      T("plan_limits") != null ? { k: "Plan, lots combined (upper bound)", h: T("plan_limits"), c: "#eba85c" } : null,
    ].filter(Boolean);
    const max = Math.max(...rows.map((r) => r.h));
    const bars = `<div class="cu-brow cu-bhead"><span></span><span>homes · people</span></div>${rows.map((r) =>
      `<div class="cu-brow${r.you ? " you" : ""}"><span class="cu-blab">${esc(r.k)}${r.note ? `<i>${esc(r.note)}</i>` : ""}</span>
        <span class="cu-bar"><span style="width:${(100 * r.h / max).toFixed(1)}%;background:${r.c}"></span></span>
        <span class="cu-bnum"><b>${fmt(r.h)}</b><i>${fmt(people(r.h))}</i></span></div>`).join("")}`;
    const g = M ? M.fromGfa({ residential: Math.max(0, added) * U.m2 }, { units_fixed: Math.max(0, Math.round(added)) }) : null;
    const F = X.facilities || {}, years = X.approvals_per_year ? added / X.approvals_per_year : null;
    const tile = (big, label, title) => `<div class="cu-ftile" title="${esc(title || "")}"><b>${big}</b><span>${label}</span></div>`;
    document.getElementById("cu-results").innerHTML = `<div class="cu-sec">What your plan adds
        <label class="cu-m2">Floor area per new home <select id="cu-m2">
          <option value="100"${U.m2 === 100 ? " selected" : ""}>100 m² (conservative)</option>
          <option value="68"${U.m2 === 68 ? " selected" : ""}>68 m² (as approved)</option></select> <a href="#" class="cu-m" data-m="homes">?</a></label></div>
      <div class="cu-big">${sign(added)} <span>homes · ${sign(people(tot.homes) - people(today))} people${tot.jobs ? ` · about ${fmt(tot.jobs)} more jobs` : ""}</span></div>
      ${U.capped ? `<div class="cu-fine">Held to the plan's limits on ${fmt(U.capped)} lots. <a href="#" class="cu-m" data-m="limits">Why</a></div>` : ""}
      <div class="cu-bars">${bars}</div>
      ${years != null && added > 0 ? `<div class="cu-pace"><span><b>${years < 1 ? "Under a year" : `About ${fmt(years)} years`}</b> of approvals at today's pace. <a href="#" class="cu-m" data-m="pace">How</a></span></div>` : ""}
      ${g ? `<div class="cu-ftiles">
        ${tile(`+${fmt(g.students[0])}–${fmt(g.students[1])}`, `school students${F.school_students ? ` · ${(g.students[0] / F.school_students).toFixed(1)}–${(g.students[1] / F.school_students).toFixed(1)} elementary schools` : ""}`, `${R.students_per_home.source}. ${F.school_basis || ""}`)}
        ${tile(`+${fmt(g.childcare_spaces)}`, `childcare spaces${F.childcare_spaces ? ` · about ${fmt(g.childcare_spaces / F.childcare_spaces)} centres` : ""}`, `${R.childcare_spaces_per_new_home.source}. ${F.childcare_basis || ""}`)}
        ${tile(`+${fmt(g.trips_per_day)}`, `trips a day · ${fmt(g.car_trips_at_plan_target)} by car at the plan's 80% target`, R.trips.source)}
        ${tile(`${fmt(g.car_parking[0])}–${fmt(g.car_parking[1])}`, "car parking spaces (no minimum since 2024)", R.parking.source)}</div>` : ""}
      <div class="cu-fine">A home is one dwelling unit. <a href="#" class="cu-m" data-m="services">Rates and sources</a></div>`;
  }
  function update() {
    if (!U.C) return;
    const map = mapOf(), th = U.B.metric.thresholds, list = U.C.cards[U.mode], card = list[Math.min(U.idx, list.length - 1)];
    let homes = 0, jobs = 0;
    U.capped = 0;
    for (const lot of U.lots) {
      const o = outcome(lot);
      homes += o.homes; jobs += o.jobs;
      if (map && map.getSource("cu-src")) map.setFeatureState({ source: "cu-src", id: lot.i },
        { b: band(lot.lot ? o.gfa / lot.lot : 0, th), hl: !!(card && lot.area && card.areas.includes(lot.p) && U.regs[lot.reg] === "plan") });
    }
    renderCard();
    results({ homes, jobs });
    const sel = document.getElementById("cu-m2");
    if (sel) sel.onchange = () => { U.m2 = +sel.value; update(); };
    if (card && U.zoomedTo !== U.mode + card.id) { U.zoomedTo = U.mode + card.id; zoomToCard(card); }
    U.last = { homes, jobs };
  }
  function zoomToCard(card) {                       // fit the map to the card's lots, clear of the panel
    const map = mapOf(); if (!map || !map.fitBounds) return;
    const pts = U.lots.filter((l) => l.c && card.areas.includes(l.p)).map((l) => l.c);
    if (!pts.length) return;
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const panelW = (document.getElementById("cu-panel") || {}).offsetWidth || 420;
    try { map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]],
      { padding: { top: 140, bottom: 60, left: 60, right: panelW + 40 }, maxZoom: 16.5, pitch: 45, duration: 900 }); } catch (_) { /* map not ready */ }
  }
  function close() {
    hideSample();
    removeLayers();
    const el = document.getElementById("cu-panel"); if (el) el.hidden = true;
    U.open = false;
    if (typeof U.onClose === "function") { const f = U.onClose; U.onClose = null; f(); }
  }

  window.DUF_CUSTOM = { open, close, update, outcome, sampleFor, isoSvg, state: U };
})();
