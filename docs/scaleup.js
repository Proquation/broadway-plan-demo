/* Scale it up: from one edited building to the whole Broadway Plan area.
 *
 * While the building editor is open on a lot inside the Broadway Plan area, a card offers to apply the design's
 * density (FSR) to every lot with the same rules: the same Broadway policy area, or the same zoning district today.
 * Each lot gets max(today, min(FSR x lot area, the plan's own limit for that lot)) — the same cap as Build your own
 * plan — and the card reports homes, people and how far that is from the plan's own maximum. "Show on the map"
 * extrudes those lots at the design's height (lower where the plan's limit holds a lot back).
 *
 * The design is read from the editor's "duf:massing-changed" event when the editor sends one, otherwise from the
 * figures the editor shows (FSR x / y, Height n m, Floor area n m²). Lots come from the Broadway Plan bundle
 * (/api/casestudy/broadway-plan) and area names from /api/casestudy/broadway-custom.
 */
(function () {
  "use strict";
  const Z = () => window.__zl || {};
  const fmt = (n) => (n == null || !isFinite(n) ? "–" : Math.round(n).toLocaleString("en-CA"));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const U = { lots: null, names: {}, loading: null, design: null, ev: null, lot: null, scope: "area", cap: true, m2: 100, open: false, shown: false };
  const PPL = () => { try { return window.DUF_METRICS.rates.persons_per_home.new || 1.54; } catch (_) { return 1.54; } };

  // ------------------------------------------------------------------ data (loaded the first time a Broadway lot is edited)
  function load() {
    if (U.loading) return U.loading;
    const get = async (x) => { const r = await fetch("/api/casestudy/" + x); if (!r.ok) throw new Error(x); return r.json(); };
    U.loading = (async () => {
      const B = await get("broadway-plan");
      let C = null; try { C = await get("broadway-custom"); } catch (_) { C = null; }
      const steps = B.steps.map((s) => s.scenario), gi = (k) => steps.indexOf(k);
      const [e, L] = [gi("existing"), gi("plan_limits")];
      U.lots = B.parcels.features.map((f) => {
        const p = f.properties;
        return { geom: f.geometry, a: p.a || "", d: p.d || "", p: p.p || "", lot: +p.lot || 0, th: +p.th || 0, res: String(p.res) === "true",
                 g0: e >= 0 ? +p["g" + e] || 0 : 0, gL: L >= 0 && p["g" + L] != null ? +p["g" + L] : Infinity, c: p.c || null };
      });
      if (C) for (const [k, v] of Object.entries(C.areas || {})) U.names[k] = v.name;
      return U.lots;
    })().catch((err) => { console.warn("scale-up:", err); U.loading = null; return null; });
    return U.loading;
  }
  function lotAt(click) {
    if (!U.lots || !click) return null;
    const kx = 111320 * Math.cos((click.lat * Math.PI) / 180), ky = 110540;
    let best = null, bd = 35;                                   // within 35 m of the lot's centre
    for (const l of U.lots) {
      if (!l.c) continue;
      const d = Math.hypot((l.c[0] - click.lng) * kx, (l.c[1] - click.lat) * ky);
      if (d < bd) { bd = d; best = l; }
    }
    return best;
  }

  // ------------------------------------------------------------------ the design being edited
  document.addEventListener("duf:massing-changed", (e) => {
    const d = e.detail || {};
    let gfa = d.gfa_m2, h = d.height_m;
    if (gfa == null && Array.isArray(d.volumes)) {
      gfa = 0; h = 0;
      for (const v of d.volumes) {
        const fl = Math.max(1, Math.round((v.height_m || 0) / 3.1));
        gfa += (v.area_m2 || 0) * fl; h = Math.max(h, (v.z0 || 0) + (v.height_m || 0));
      }
    }
    const fsr = d.fsr != null ? d.fsr : (d.lot_m2 ? gfa / d.lot_m2 : null);
    if (fsr != null) U.ev = { t: Date.now(), fsr, height: h || null, gfa: gfa || null };
  });
  function editorText() {
    const x = document.evaluate("//*[contains(translate(text(),'BUILDINGEDITOR','buildingeditor'),'building editor')]", document.body, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    if (!x) return null;
    let el = x;
    for (let i = 0; i < 8 && el && !/Floor area/.test(el.innerText || ""); i++) el = el.parentElement;
    return el && /Floor area/.test(el.innerText || "") ? el.innerText : null;
  }
  function readDesign() {
    const t = editorText();
    if (!t) return null;                                         // editor closed
    if (U.ev && Date.now() - U.ev.t < 3000) return U.ev;
    const num = (re) => { const m = t.match(re); return m ? parseFloat(m[1].replace(/,/g, "")) : null; };
    const fsr = num(/FSR\s*([\d.]+)\s*\//), height = num(/Height\s*([\d.]+)\s*m/), gfa = num(/Floor area\s*([\d,]+)\s*m/);
    return fsr != null ? { fsr, height, gfa } : null;
  }

  // ------------------------------------------------------------------ scaling
  function targets() {
    const l = U.lot;
    if (!l) return [];
    return U.lots.filter((x) => x.res && (U.scope === "area" ? l.p && x.p === l.p : l.d && x.d === l.d));
  }
  function scale() {
    const T = targets(), f = U.design.fsr;
    let today = 0, added = 0, plan = 0, capped = 0, grows = 0;
    for (const x of T) {
      const want = f * x.lot, top = U.cap ? Math.min(want, x.gL) : want, g = Math.max(x.g0, top);
      if (U.cap && want > x.gL + 1) capped++;
      if (g > x.g0 + 1) grows++;
      x._g = g;
      today += x.th; added += Math.max(0, g - x.g0) / U.m2;
      if (isFinite(x.gL)) plan += Math.max(0, x.gL - x.g0) / U.m2;
    }
    return { n: T.length, today, added, plan, capped, grows, people: added * PPL() };
  }

  // ------------------------------------------------------------------ card
  function card() {
    let el = document.getElementById("duf-scale");
    if (!el) { el = document.createElement("div"); el.id = "duf-scale"; el.className = "duf-scale"; document.body.appendChild(el); }
    return el;
  }
  function render() {
    const el = card(), l = U.lot, D = U.design;
    if (!U.open) {
      el.innerHTML = `<button type="button" class="duf-scale-pill">Scale this design across Broadway ▸</button>`;
      el.querySelector("button").onclick = () => { U.open = true; render(); };
      el.hidden = false; return;
    }
    const R = scale(), area = U.names[l.p] || l.p, own = (D.fsr * l.lot - l.g0) / U.m2;
    el.innerHTML = `<div class="duf-scale-h"><b>Scale it up</b><button type="button" class="duf-x" title="Fold">▾</button></div>
      <div class="duf-scale-d">Your design: <b>FSR ${D.fsr}</b>${D.height ? ` · ${D.height} m` : ""} · about ${fmt(Math.max(0, own))} homes added on this lot</div>
      <div class="duf-scale-o">Apply it to every lot with the same rules:
        <label><input type="radio" name="duf-sc" value="area"${U.scope === "area" ? " checked" : ""}${l.p ? "" : " disabled"}> Broadway policy area: ${esc(area || "–")}</label>
        <label><input type="radio" name="duf-sc" value="district"${U.scope === "district" ? " checked" : ""}${l.d ? "" : " disabled"}> Zoning today: ${esc(l.d || "–")}, inside the plan area</label>
        <label class="duf-cap"><input type="checkbox" id="duf-cap"${U.cap ? " checked" : ""}> Hold each lot to the plan's limits (tower limits, frontage)</label></div>
      <div class="duf-scale-r">
        <div><span>Lots</span><b>${fmt(R.n)}</b><em>${fmt(R.grows)} would grow${R.capped ? `, ${fmt(R.capped)} held to the plan's limit` : ""}</em></div>
        <div><span>Homes</span><b>${fmt(R.today)} → ${fmt(R.today + R.added)}</b><em>+${fmt(R.added)} at ${U.m2} m² a home</em></div>
        <div><span>People</span><b>+${fmt(R.people)}</b><em>${PPL()} a new home (the plan's ratio)</em></div>
        <div><span>Plan's maximum</span><b>+${fmt(R.plan)}</b><em>homes for these lots, all combined to the plan's limits</em></div></div>
      <div class="duf-scale-a"><button type="button" id="duf-show">${U.shown ? "Update the map" : "Show on the map"}</button>${U.shown ? `<button type="button" id="duf-clear" class="ghost">Clear</button>` : ""}</div>
      <div class="duf-scale-n">${U.shown ? "Drawn on the map: close or confirm the editor to see it. " : ""}Lot-level blocks at your design's height, lower where the plan's limit holds a lot back; homes only, not the building's exact shape.</div>`;
    el.querySelector(".duf-x").onclick = () => { U.open = false; render(); };
    el.querySelectorAll("input[name=duf-sc]").forEach((r) => (r.onchange = () => { U.scope = r.value; render(); if (U.shown) draw(); }));
    el.querySelector("#duf-cap").onchange = (e) => { U.cap = e.target.checked; render(); if (U.shown) draw(); };
    el.querySelector("#duf-show").onclick = () => { U.shown = true; draw(); render(); };
    const c = el.querySelector("#duf-clear"); if (c) c.onclick = () => { clear(); render(); };
    el.hidden = false;
  }

  // ------------------------------------------------------------------ map
  function draw() {
    const map = Z().map; if (!map) return;
    scale();
    const H = U.design.height || U.design.fsr * 3.4, f = U.design.fsr;
    const fc = { type: "FeatureCollection", features: targets().map((x) => ({ type: "Feature", geometry: x.geom,
      properties: { h: Math.max(3, (H * x._g) / Math.max(1, f * x.lot)), grows: x._g > x.g0 + 1 } })) };
    try {
      if (map.getSource("duf-scale")) map.getSource("duf-scale").setData(fc);
      else {
        map.addSource("duf-scale", { type: "geojson", data: fc });
        map.addLayer({ id: "duf-scale-3d", type: "fill-extrusion", source: "duf-scale", paint: {
          "fill-extrusion-color": ["case", ["get", "grows"], "#c2185b", "#98a2b3"], "fill-extrusion-height": ["get", "h"], "fill-extrusion-opacity": 0.8 } });
      }
      map.setLayoutProperty("duf-scale-3d", "visibility", "visible");
      if (map.moveLayer) map.moveLayer("duf-scale-3d");
    } catch (err) { console.warn("scale-up map:", err); }
  }
  function clear() {
    U.shown = false;
    const map = Z().map;
    try { if (map && map.getLayer("duf-scale-3d")) map.setLayoutProperty("duf-scale-3d", "visibility", "none"); } catch (_) { /* style mid-change */ }
  }

  // ------------------------------------------------------------------ watch the editor
  let busy = false;
  async function tick() {
    if (busy) return; busy = true;
    try {
      const el = document.getElementById("duf-scale"), S = Z().S || {}, D = readDesign();
      if (!D || !S.site || !S.site.click) { if (el) el.hidden = !U.shown; if (el && U.shown) renderShownOnly(); return; }
      await load();
      const l = lotAt(S.site.click);
      if (!l) { if (el) el.hidden = true; return; }
      const changed = !U.design || l !== U.lot || D.fsr !== U.design.fsr || D.height !== U.design.height;
      U.lot = l; U.design = D;
      if (!l.p && U.scope === "area") U.scope = "district";
      if (changed || (el && el.hidden)) { render(); if (U.shown) draw(); }
    } finally { busy = false; }
  }
  function renderShownOnly() {          // editor closed, result still on the map: keep a small way to clear it
    const el = card();
    el.innerHTML = `<div class="duf-scale-h"><b>Your design across Broadway</b><button type="button" class="duf-x" title="Clear">✕</button></div>`;
    el.querySelector(".duf-x").onclick = () => { clear(); el.hidden = true; };
    el.hidden = false;
  }
  setInterval(tick, 700);
  window.DUF_SCALEUP = { state: U, scale, targets };
})();
